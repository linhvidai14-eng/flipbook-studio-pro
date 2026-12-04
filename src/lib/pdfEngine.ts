import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, degrees } from 'pdf-lib';
import mammoth from 'mammoth';
import { marked } from 'marked';
import type {
  AnnotationItem,
  BookDocument,
  BookOutlineItem,
  BookPage,
  CompressionOptions,
  CompressionResult,
  PageNumberConfig,
  PageTextBlock,
  WatermarkConfig,
} from '../types';
import {
  drawFittedTextInBox,
  renderCircularMosaicStroke,
} from './canvasEffects';

// Configure Mozilla PDF.js worker via Vite static URL
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 2)} ${sizes[i]}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array> {
  const res = await fetch(dataUrl);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

// Render a PDF File or Uint8Array into a BookDocument (pages + extracted text + outline)
export async function loadPdfToBook(
  input: File | { bytes: Uint8Array; name: string },
  onProgress?: (percent: number, label: string) => void,
  renderScale = 1.65
): Promise<BookDocument> {
  const isFile = input instanceof File;
  const fileName = isFile ? input.name : input.name;
  const rawBytes = isFile ? new Uint8Array(await input.arrayBuffer()) : input.bytes;
  // Keep an independent copy because PDF.js may detach the buffer transferred to its worker
  const savedPdfBytes = new Uint8Array(rawBytes);

  onProgress?.(5, 'Đang mở tài liệu PDF...');
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(rawBytes) });
  const pdf = await loadingTask.promise;

  let title = fileName.replace(/\.pdf$/i, '');
  let author = 'FlipBook Studio Pro';

  try {
    const meta = await pdf.getMetadata();
    const info = meta.info as Record<string, unknown> | undefined;
    if (info?.Title && typeof info.Title === 'string' && info.Title.trim()) {
      title = info.Title.trim();
    }
    if (info?.Author && typeof info.Author === 'string' && info.Author.trim()) {
      author = info.Author.trim();
    }
  } catch {
    // Metadata optional
  }

  // Extract PDF outline if present
  const outline: BookOutlineItem[] = [];
  try {
    const rawOutline = await pdf.getOutline();
    if (rawOutline && rawOutline.length > 0) {
      for (const item of rawOutline.slice(0, 30)) {
        let pageNumber = 1;
        try {
          if (typeof item.dest === 'string') {
            const dest = await pdf.getDestination(item.dest);
            if (dest && dest[0]) {
              const idx = await pdf.getPageIndex(dest[0]);
              pageNumber = idx + 1;
            }
          } else if (Array.isArray(item.dest) && item.dest[0]) {
            const idx = await pdf.getPageIndex(item.dest[0]);
            pageNumber = idx + 1;
          }
        } catch {
          pageNumber = 1;
        }
        outline.push({
          title: item.title || `Mục ${outline.length + 1}`,
          pageNumber,
          level: 0,
        });
      }
    }
  } catch {
    // Outline optional
  }

  const pages: BookPage[] = [];
  const total = pdf.numPages;

  for (let i = 1; i <= total; i++) {
    onProgress?.(
      10 + Math.round((i / total) * 88),
      `Đang kết xuất trang ${i} / ${total}...`
    );
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const imageUrl = canvas.toDataURL('image/jpeg', 0.9);

    // Extract text layer + normalized bounding boxes for search, summarization, PDF text editing, and translation
    let pageText = '';
    const textBlocks: PageTextBlock[] = [];
    try {
      const textContent = await page.getTextContent();
      interface RawItem {
        str: string;
        x: number;
        y: number;
        w: number;
        h: number;
        fontSize: number;
      }
      const rawItems: RawItem[] = [];

      for (const item of textContent.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.max(8, Math.hypot(tx[2], tx[3]));
        const itemW = Math.max(6, (item.width || 0) * viewport.scale);
        const itemX = tx[4];
        const itemY = tx[5] - fontHeight * 0.85;
        rawItems.push({
          str: item.str,
          x: itemX,
          y: itemY,
          w: itemW,
          h: fontHeight * 1.15,
          fontSize: fontHeight,
        });
      }

      // Group items on the same horizontal baseline into clean editable lines
      rawItems.sort((a, b) => (Math.abs(a.y - b.y) > 8 ? a.y - b.y : a.x - b.x));
      const groupedLines: RawItem[][] = [];
      for (const it of rawItems) {
        const lastGroup = groupedLines[groupedLines.length - 1];
        if (lastGroup) {
          const ref = lastGroup[lastGroup.length - 1];
          const sameLine = Math.abs(it.y - ref.y) <= Math.max(8, ref.fontSize * 0.55);
          const closeHoriz = it.x - (ref.x + ref.w) <= Math.max(42, ref.fontSize * 2.8);
          if (sameLine && closeHoriz) {
            lastGroup.push(it);
            continue;
          }
        }
        groupedLines.push([it]);
      }

      const linesText: string[] = [];
      for (const grp of groupedLines) {
        grp.sort((a, b) => a.x - b.x);
        // Smart spacing: join tightly-tracked individual characters without bogus spaces (fixes "T H Ư Ơ N G  H I Ệ U")
        let lineStr = '';
        for (let k = 0; k < grp.length; k++) {
          const cur = grp[k];
          if (k === 0) {
            lineStr = cur.str;
          } else {
            const prev = grp[k - 1];
            const gap = cur.x - (prev.x + prev.w);
            const avgFont = (prev.fontSize + cur.fontSize) * 0.5;
            const bothSingleChar = prev.str.trim().length === 1 && cur.str.trim().length === 1;
            const tightKerning = gap <= avgFont * (bothSingleChar ? 0.45 : 0.18);
            lineStr += (tightKerning ? '' : ' ') + cur.str;
          }
        }
        lineStr = lineStr.replace(/\s+/g, ' ').trim();
        if (!lineStr) continue;
        linesText.push(lineStr);

        const minX = Math.max(0, Math.min(...grp.map((g) => g.x)));
        const minY = Math.max(0, Math.min(...grp.map((g) => g.y)));
        const maxX = Math.min(canvas.width, Math.max(...grp.map((g) => g.x + g.w)));
        const maxY = Math.min(canvas.height, Math.max(...grp.map((g) => g.y + g.h)));
        const avgFont =
          grp.reduce((s, g) => s + g.fontSize, 0) / Math.max(1, grp.length);

        textBlocks.push({
          id: uid('tb'),
          text: lineStr,
          x: minX / canvas.width,
          y: minY / canvas.height,
          w: Math.max(0.02, (maxX - minX) / canvas.width),
          h: Math.max(0.014, (maxY - minY) / canvas.height),
          fontSize: Math.round((avgFont / canvas.height) * 1000),
        });
      }
      pageText = linesText.join('\n');
    } catch {
      pageText = '';
    }

    pages.push({
      id: uid('page'),
      pageNumber: i,
      imageUrl,
      width: canvas.width,
      height: canvas.height,
      text: pageText,
      textBlocks,
      rotation: 0,
    });
  }

  onProgress?.(100, 'Hoàn tất!');

  return {
    id: uid('doc'),
    title,
    author,
    sourceType: 'pdf',
    fileName,
    fileSize: savedPdfBytes.byteLength,
    pdfBytes: savedPdfBytes,
    pages,
    outline,
    createdAt: Date.now(),
  };
}

// Load multiple image files into a Flipbook BookDocument (and auto-generate PDF bytes so all modules work!)
export async function loadImagesToBook(
  files: File[],
  onProgress?: (percent: number, label: string) => void
): Promise<BookDocument> {
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );

  const pages: BookPage[] = [];
  let totalSize = 0;

  for (let i = 0; i < sorted.length; i++) {
    const file = sorted[i];
    totalSize += file.size;
    onProgress?.(
      Math.round(((i + 0.5) / sorted.length) * 80),
      `Đang xử lý ảnh ${i + 1} / ${sorted.length}...`
    );

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    const img = await loadImageElement(dataUrl);
    // Normalize overly huge images to max 1800px edge for crisp & fast flipbook
    const maxEdge = 1800;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (Math.max(w, h) > maxEdge) {
      const ratio = maxEdge / Math.max(w, h);
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    pages.push({
      id: uid('imgpage'),
      pageNumber: i + 1,
      imageUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: w,
      height: h,
      text: `Trang ảnh ${i + 1}: ${file.name}`,
      rotation: 0,
    });
  }

  onProgress?.(90, 'Đang tạo bộ đệm PDF tích hợp...');
  const pdfBytes = await buildPdfFromPages(pages);
  onProgress?.(100, 'Hoàn tất!');

  const baseTitle =
    sorted.length === 1
      ? sorted[0].name.replace(/\.[^.]+$/, '')
      : `Album Sách Ảnh (${sorted.length} trang)`;

  return {
    id: uid('doc'),
    title: baseTitle,
    author: 'FlipBook Studio Pro',
    sourceType: 'images',
    fileName: `${baseTitle}.pdf`,
    fileSize: totalSize,
    pdfBytes,
    pages,
    outline: [],
    createdAt: Date.now(),
  };
}

// Render rich plain text / markdown / DOCX paragraphs into book-styled Canvas pages
export async function renderTextToBookPages(
  title: string,
  blocks: Array<{ type: 'h1' | 'h2' | 'p'; text: string }>,
  onProgress?: (percent: number, label: string) => void
): Promise<BookPage[]> {
  const W = 900;
  const H = 1270;
  const padX = 76;
  const padTop = 92;
  const padBottom = 86;
  const maxWidth = W - padX * 2;

  const pages: BookPage[] = [];

  const createPageCanvas = (pageNum: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    // Warm book paper background
    ctx.fillStyle = '#fdfbf7';
    ctx.fillRect(0, 0, W, H);
    // Subtle header rule
    ctx.strokeStyle = '#e5e0d5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, 58);
    ctx.lineTo(W - padX, 58);
    ctx.stroke();

    ctx.fillStyle = '#8b8378';
    ctx.font = '500 16px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(title.slice(0, 56), padX, 46);
    ctx.textAlign = 'right';
    ctx.fillText(`Trang ${pageNum}`, W - padX, H - 40);
    ctx.textAlign = 'left';
    return { canvas, ctx };
  };

  let pageNum = 1;
  let { canvas, ctx } = createPageCanvas(pageNum);
  let y = padTop;
  let currentPageText: string[] = [];

  const flushPage = () => {
    pages.push({
      id: uid('txtpage'),
      pageNumber: pageNum,
      imageUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: W,
      height: H,
      text: currentPageText.join('\n'),
      rotation: 0,
    });
    pageNum++;
    const next = createPageCanvas(pageNum);
    canvas = next.canvas;
    ctx = next.ctx;
    y = padTop;
    currentPageText = [];
  };

  const wrapLines = (text: string, font: string): string[] => {
    ctx.font = font;
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    if (!block.text.trim()) continue;
    onProgress?.(
      Math.round(((bIdx + 1) / blocks.length) * 85),
      `Đang dàn trang nội dung (${pageNum} trang)...`
    );

    const font =
      block.type === 'h1'
        ? '700 32px "Playfair Display", Georgia, serif'
        : block.type === 'h2'
          ? '700 23px "Be Vietnam Pro", sans-serif'
          : '400 19px "Be Vietnam Pro", sans-serif';
    const lineHeight = block.type === 'h1' ? 44 : block.type === 'h2' ? 34 : 31;
    const color =
      block.type === 'h1' ? '#1e293b' : block.type === 'h2' ? '#92400e' : '#334155';
    const extraSpacing = block.type === 'h1' ? 22 : block.type === 'h2' ? 14 : 12;

    const lines = wrapLines(block.text.trim(), font);
    for (const line of lines) {
      if (y + lineHeight > H - padBottom) {
        flushPage();
      }
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(line, padX, y);
      y += lineHeight;
    }
    currentPageText.push(block.text.trim());
    y += extraSpacing;
  }

  if (currentPageText.length > 0 || pages.length === 0) {
    pages.push({
      id: uid('txtpage'),
      pageNumber: pageNum,
      imageUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: W,
      height: H,
      text: currentPageText.join('\n'),
      rotation: 0,
    });
  }

  return pages;
}

// Load DOCX, Markdown, or TXT directly into a BookDocument
export async function loadTextDocumentToBook(
  file: File,
  onProgress?: (percent: number, label: string) => void
): Promise<BookDocument> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const title = file.name.replace(/\.[^.]+$/, '');
  const blocks: Array<{ type: 'h1' | 'h2' | 'p'; text: string }> = [
    { type: 'h1', text: title },
  ];

  onProgress?.(10, `Đang đọc tệp .${ext}...`);

  if (ext === 'docx') {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    const paras = result.value
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const p of paras) {
      blocks.push({
        type: p.length < 75 && !/[.!?]$/.test(p) ? 'h2' : 'p',
        text: p,
      });
    }
  } else if (ext === 'md' || ext === 'markdown') {
    const raw = await file.text();
    const tokens = marked.lexer(raw);
    for (const token of tokens) {
      if (token.type === 'heading') {
        blocks.push({
          type: token.depth <= 1 ? 'h1' : 'h2',
          text: token.text,
        });
      } else if ('text' in token && typeof token.text === 'string') {
        blocks.push({ type: 'p', text: token.text.replace(/[*_`#]/g, '') });
      }
    }
  } else {
    const raw = await file.text();
    const paras = raw
      .split(/\n{2,}|\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const p of paras) {
      blocks.push({ type: 'p', text: p });
    }
  }

  const pages = await renderTextToBookPages(title, blocks, onProgress);
  onProgress?.(92, 'Đang đóng gói PDF...');
  const pdfBytes = await buildPdfFromPages(pages);
  onProgress?.(100, 'Hoàn tất!');

  return {
    id: uid('doc'),
    title,
    author: 'FlipBook Studio Pro',
    sourceType: ext === 'docx' ? 'docx' : 'markdown',
    fileName: file.name,
    fileSize: file.size,
    pdfBytes,
    pages,
    outline: [],
    createdAt: Date.now(),
  };
}

// Build a clean PDF from BookPage[] (honoring rotation)
export async function buildPdfFromPages(pages: BookPage[]): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('FlipBook Studio Pro');
  pdfDoc.setProducer('FlipBook Studio Pro (pdf-lib)');

  for (const page of pages) {
    const isPng = page.imageUrl.startsWith('data:image/png');
    const bytes = await dataUrlToBytes(page.imageUrl);
    const embedded = isPng
      ? await pdfDoc.embedPng(bytes)
      : await pdfDoc.embedJpg(bytes);

    // Scale to reasonable PDF points (~595pt width for A4 feel while keeping exact aspect ratio)
    const targetW = 595.28;
    const scale = targetW / embedded.width;
    const targetH = embedded.height * scale;

    const pdfPage = pdfDoc.addPage([targetW, targetH]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: targetW,
      height: targetH,
    });
    if (page.rotation % 360 !== 0) {
      pdfPage.setRotation(degrees(page.rotation % 360));
    }
  }

  return pdfDoc.save();
}

// Compress PDF with real visual re-encoding via PDF.js + pdf-lib
export async function compressPdf(
  pdfBytes: Uint8Array,
  options: CompressionOptions,
  onProgress?: (percent: number, label: string) => void
): Promise<CompressionResult> {
  const originalSize = pdfBytes.byteLength;
  onProgress?.(5, 'Đang phân tích cấu trúc PDF...');

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes) });
  const srcPdf = await loadingTask.promise;
  const totalPages = srcPdf.numPages;

  const outPdf = await PDFDocument.create();
  if (!options.stripMetadata) {
    outPdf.setProducer('FlipBook Studio Pro Compressor');
  }

  // Standard PDF is 72 DPI; render scale = targetDpi / 72
  const scale = Math.max(0.75, Math.min(3.5, options.dpi / 72));
  let previewOriginalUrl: string | undefined;
  let previewCompressedUrl: string | undefined;

  for (let i = 1; i <= totalPages; i++) {
    onProgress?.(
      10 + Math.round((i / totalPages) * 82),
      `Đang nén tối ưu trang ${i} / ${totalPages}...`
    );

    const page = await srcPdf.getPage(i);
    const origViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;

    if (i === 1) {
      previewOriginalUrl = canvas.toDataURL('image/jpeg', 0.94);
    }

    if (options.grayscale) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let p = 0; p < d.length; p += 4) {
        const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
        d[p] = lum;
        d[p + 1] = lum;
        d[p + 2] = lum;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const compressedDataUrl = canvas.toDataURL('image/jpeg', options.quality);
    if (i === 1) {
      previewCompressedUrl = compressedDataUrl;
    }

    const jpgBytes = await dataUrlToBytes(compressedDataUrl);
    const jpgImg = await outPdf.embedJpg(jpgBytes);

    const newPage = outPdf.addPage([origViewport.width, origViewport.height]);
    newPage.drawImage(jpgImg, {
      x: 0,
      y: 0,
      width: origViewport.width,
      height: origViewport.height,
    });
  }

  onProgress?.(96, 'Đang lưu luồng đối tượng nén (Object Streams)...');
  const compressedBytes = await outPdf.save({ useObjectStreams: true });
  const compressedSize = compressedBytes.byteLength;
  const savingsPercent =
    originalSize > 0
      ? Math.round(((originalSize - compressedSize) / originalSize) * 1000) / 10
      : 0;

  onProgress?.(100, 'Nén hoàn tất!');

  return {
    bytes: compressedBytes,
    originalSize,
    compressedSize,
    savingsPercent,
    pageCount: totalPages,
    previewOriginalUrl,
    previewCompressedUrl,
  };
}

// Render page + annotations + watermark + page number onto high-DPI canvas (supports full Vietnamese Unicode!)
export async function compositePageWithEdits(
  page: BookPage,
  pageIndex: number,
  totalPages: number,
  annotations: AnnotationItem[],
  watermark: WatermarkConfig,
  pageNumbers: PageNumberConfig
): Promise<string> {
  const img = await loadImageElement(page.imageUrl);
  const rot = ((page.rotation % 360) + 360) % 360;
  const isRotated90 = rot === 90 || rot === 270;

  const w = isRotated90 ? img.naturalHeight : img.naturalWidth;
  const h = isRotated90 ? img.naturalWidth : img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Draw base page with rotation
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();

  // Capture base image pixels once for Circular Mosaic pixelation strokes
  const baseImageData = ctx.getImageData(0, 0, w, h);

  // Draw annotations (Mosaic -> Patches/Shapes -> Strokes -> Text)
  for (const ann of annotations) {
    ctx.save();
    ctx.globalAlpha = ann.opacity ?? 1;

    if (ann.type === 'mosaic') {
      renderCircularMosaicStroke(ctx, baseImageData, w, h, ann);
    } else if ((ann.type === 'pen' || ann.type === 'highlight') && ann.points && ann.points.length > 1) {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = (ann.strokeWidth / 1000) * h;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (ann.type === 'highlight') {
        ctx.globalCompositeOperation = 'multiply';
      }
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x * w, ann.points[0].y * h);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x * w, ann.points[i].y * h);
      }
      ctx.stroke();
    } else if (ann.type === 'rect' && ann.x !== undefined && ann.y !== undefined) {
      const rx = ann.x * w;
      const ry = ann.y * h;
      const rw = (ann.w || 0.1) * w;
      const rh = (ann.h || 0.08) * h;
      if (ann.filled) {
        ctx.fillStyle = ann.color;
        ctx.fillRect(rx, ry, rw, rh);
      } else {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = Math.max(2, (ann.strokeWidth / 1000) * h);
        ctx.strokeRect(rx, ry, rw, rh);
      }
    } else if (ann.type === 'text-replace' && ann.x !== undefined && ann.y !== undefined) {
      // Paint clean background patch over original PDF text location
      const px = (ann.patchX ?? ann.x) * w;
      const py = (ann.patchY ?? ann.y) * h;
      const pw = (ann.patchW ?? ann.w ?? 0.25) * w;
      const ph = (ann.patchH ?? ann.h ?? 0.05) * h;
      ctx.globalAlpha = 1;
      ctx.fillStyle = ann.bgColor || '#ffffff';
      ctx.fillRect(px - 3, py - 2, pw + 6, ph + 4);

      if (ann.text) {
        drawFittedTextInBox(
          ctx,
          ann.text,
          {
            x: ann.x * w,
            y: ann.y * h,
            w: (ann.w || 0.25) * w,
            h: (ann.h || 0.06) * h,
          },
          {
            color: ann.color,
            preferredFontSizePx: Math.max(12, ((ann.fontSize || 22) / 1000) * h),
            bold: ann.bold,
            italic: ann.italic,
            opacity: ann.opacity ?? 1,
          }
        );
      }
    } else if (ann.type === 'text' && ann.text && ann.x !== undefined && ann.y !== undefined) {
      const boxX = ann.x * w;
      const boxY = ann.y * h;
      const boxW = (ann.w || 0.34) * w;
      const boxH = (ann.h || 0.08) * h;

      if (ann.bgColor && (ann.bgOpacity ?? 0) > 0) {
        ctx.save();
        ctx.globalAlpha = ann.bgOpacity ?? 0.85;
        ctx.fillStyle = ann.bgColor;
        ctx.beginPath();
        ctx.roundRect(boxX - 6, boxY - 4, boxW + 12, boxH + 8, 6);
        ctx.fill();
        ctx.restore();
      }

      drawFittedTextInBox(
        ctx,
        ann.text,
        { x: boxX, y: boxY, w: boxW, h: boxH },
        {
          color: ann.color,
          preferredFontSizePx: Math.max(12, ((ann.fontSize || 24) / 1000) * h),
          bold: ann.bold ?? true,
          italic: ann.italic,
          opacity: ann.opacity ?? 1,
        }
      );
    }
    ctx.restore();
  }

  // Draw batch watermark
  if (watermark.enabled && watermark.text.trim()) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((watermark.angle * Math.PI) / 180);
    ctx.globalAlpha = watermark.opacity;
    const fontPx = Math.max(24, (watermark.fontSize / 1000) * Math.min(w, h));
    ctx.font = `700 ${fontPx}px "Be Vietnam Pro", sans-serif`;
    ctx.fillStyle = watermark.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(watermark.text, 0, 0);
    ctx.restore();
  }

  // Draw batch page numbers
  if (pageNumbers.enabled) {
    ctx.save();
    const num = pageIndex + 1;
    const label =
      pageNumbers.format === 'simple'
        ? `${num}`
        : pageNumbers.format === 'ofTotal'
          ? `${num} / ${totalPages}`
          : `Trang ${num} / ${totalPages}`;
    const px = Math.max(14, (pageNumbers.fontSize / 1000) * h);
    ctx.font = `500 ${px}px "Be Vietnam Pro", sans-serif`;
    ctx.fillStyle = '#334155';
    const margin = h * 0.032;

    if (pageNumbers.position === 'bottom-center') {
      ctx.textAlign = 'center';
      ctx.fillText(label, w / 2, h - margin);
    } else if (pageNumbers.position === 'bottom-right') {
      ctx.textAlign = 'right';
      ctx.fillText(label, w - w * 0.05, h - margin);
    } else {
      ctx.textAlign = 'right';
      ctx.fillText(label, w - w * 0.05, margin + px);
    }
    ctx.restore();
  }

  return canvas.toDataURL('image/jpeg', 0.92);
}

// Export edited BookPages with all annotations, watermarks & page numbers baked into a clean PDF + updated pages
export async function exportEditedBook(
  pages: BookPage[],
  annotationsByPageId: Record<string, AnnotationItem[]>,
  watermark: WatermarkConfig,
  pageNumbers: PageNumberConfig,
  onProgress?: (percent: number, label: string) => void
): Promise<{ pdfBytes: Uint8Array; updatedPages: BookPage[] }> {
  const updatedPages: BookPage[] = [];

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / pages.length) * 80),
      `Đang tổng hợp chỉnh sửa trang ${i + 1} / ${pages.length}...`
    );
    const p = pages[i];
    const anns = annotationsByPageId[p.id] || [];
    const needsComposite =
      anns.length > 0 || watermark.enabled || pageNumbers.enabled || p.rotation % 360 !== 0;

    if (needsComposite) {
      const compositedUrl = await compositePageWithEdits(
        p,
        i,
        pages.length,
        anns,
        watermark,
        pageNumbers
      );
      const img = await loadImageElement(compositedUrl);
      updatedPages.push({
        ...p,
        pageNumber: i + 1,
        imageUrl: compositedUrl,
        width: img.naturalWidth,
        height: img.naturalHeight,
        rotation: 0,
      });
    } else {
      updatedPages.push({ ...p, pageNumber: i + 1 });
    }
  }

  onProgress?.(90, 'Đang xuất tệp PDF mới...');
  const pdfBytes = await buildPdfFromPages(updatedPages);
  onProgress?.(100, 'Hoàn tất!');

  return { pdfBytes, updatedPages };
}

// Generate a stunning 8-page illustrated sample magazine/book so users can immediately test every feature
export async function generateSampleBook(): Promise<BookDocument> {
  const W = 840;
  const H = 1188;

  const samplePagesData: Array<{
    type: 'cover' | 'content' | 'back';
    badge: string;
    title: string;
    subtitle?: string;
    accent: string;
    bg: string;
    paragraphs: string[];
    bullets?: string[];
  }> = [
    {
      type: 'cover',
      badge: 'ẤN PHẨM MẪU • 2026',
      title: 'Nghệ Thuật Xuất Bản Số & Sách Lật Trang',
      subtitle: 'Khám phá sức mạnh của StPageFlip, PDF.js & pdf-lib trong FlipBook Studio Pro',
      accent: '#f59e0b',
      bg: '#0f172a',
      paragraphs: [
        'FlipBook Studio Pro biến mọi tài liệu PDF, bộ ảnh, văn bản Word và Markdown thành ấn phẩm lật trang 3D chân thực ngay trên máy của bạn.',
      ],
    },
    {
      type: 'content',
      badge: 'CHƯƠNG 1 • GIỚI THIỆU',
      title: '1. Trải Nghiệm Đọc Sách Như Bản In Thật',
      accent: '#d97706',
      bg: '#fdfbf7',
      paragraphs: [
        'Sách điện tử truyền thống thường khiến người đọc mệt mỏi vì thao tác cuộn dọc đơn điệu. Với công nghệ mô phỏng vật lý lật trang từ mã nguồn mở StPageFlip trên GitHub, từng mép giấy uốn cong mượt mà theo chuyển động chuột hoặc ngón tay.',
        'Mục tiêu cốt lõi của FlipBook Studio Pro là kết hợp tính thẩm mỹ của sách giấy cổ điển với sức mạnh xử lý tài liệu hiện đại: nén dung lượng, chỉnh sửa trực quan, tóm tắt nội dung thông minh và chuyển đổi định dạng đa năng.',
      ],
      bullets: [
        'Hiệu ứng uốn cong mép trang và đổ bóng gáy sách chân thực.',
        'Âm thanh lật giấy tổng hợp tinh tế bằng Web Audio API.',
        'Xuất ra 1 file HTML độc lập chạy ngoại tuyến trên mọi thiết bị.',
      ],
    },
    {
      type: 'content',
      badge: 'CHƯƠNG 2 • NỀN TẢNG MÃ NGUỒN MỞ',
      title: '2. Các Kho Lưu Trữ GitHub Hàng Đầu',
      accent: '#2563eb',
      bg: '#fdfbf7',
      paragraphs: [
        'Phần mềm được kiến trúc dựa trên hệ sinh thái các kho mã nguồn mở được đánh giá cao nhất trên GitHub, đảm bảo độ ổn định, bảo mật tuyệt đối và xử lý 100% cục bộ không cần tải tài liệu nhạy cảm lên máy chủ bên thứ ba.',
        'Đặc biệt, sự kết hợp giữa Mozilla PDF.js (hơn 54.000 sao) và Hopding pdf-lib (hơn 8.700 sao) giúp kết xuất sắc nét từng trang tài liệu, đồng thời cho phép can thiệp sâu vào cấu trúc PDF.',
      ],
      bullets: [
        'Nodlik/StPageFlip — Động cơ vật lý lật trang chuẩn mực.',
        'mozilla/pdf.js — Trình phân tích & kết xuất PDF hàng đầu.',
        'Hopding/pdf-lib — Tạo mới, ghép, tách và nén tối ưu tệp PDF.',
        'dolanmiu/docx & mammoth.js — Chuyển đổi hai chiều với Microsoft Word.',
      ],
    },
    {
      type: 'content',
      badge: 'CHƯƠNG 3 • TỐI ƯU DUNG LƯỢNG',
      title: '3. Giảm Dung Lượng PDF Thông Minh',
      accent: '#059669',
      bg: '#fdfbf7',
      paragraphs: [
        'Các tệp PDF thiết kế hoặc tài liệu scan thường có dung lượng hàng chục đến hàng trăm megabyte, gây khó khăn khi gửi email hoặc chia sẻ trực tuyến. Công cụ Giảm Dung Lượng tích hợp cho phép kiểm soát chính xác mật độ điểm ảnh (DPI) và tỷ lệ nén hình ảnh.',
        'Người dùng có thể lựa chọn nhanh 3 chế độ cài sẵn (Nén tối đa, Cân bằng, Chất lượng cao) hoặc bật chế độ Đen Trắng (Grayscale) để cắt giảm tới 60–80% dung lượng mà văn bản vẫn sắc nét.',
      ],
      bullets: [
        'So sánh trực tiếp dung lượng trước và sau khi nén.',
        'Xem trước chất lượng hình ảnh trực quan ngay trong giao diện.',
        'Xóa siêu dữ liệu thừa (Strip Metadata) để bảo vệ quyền riêng tư.',
      ],
    },
    {
      type: 'content',
      badge: 'CHƯƠNG 4 • CHỈNH SỬA & CHÚ THÍCH',
      title: '4. Biên Tập & Đóng Dấu Tài Liệu PDF',
      accent: '#7c3aed',
      bg: '#fdfbf7',
      paragraphs: [
        'Không cần cài đặt phần mềm đắt tiền, bạn có thể sắp xếp lại thứ tự trang, xoay trang bị ngược, nhân bản, xóa trang thừa, hoặc ghép thêm các tệp PDF và hình ảnh mới ngay trong không gian làm việc.',
        'Trình chú thích trực quan hỗ trợ đầy đủ tiếng Việt có dấu, bút vẽ tự do để ký tên điện tử, bút đánh dấu (highlighter), che thông tin mật (redact), đóng dấu bản quyền (watermark) và đánh số trang tự động hàng loạt.',
      ],
      bullets: [
        'Hỗ trợ 100% phông chữ tiếng Việt Unicode không lỗi dấu.',
        'Tách nhanh bất kỳ dải trang nào (ví dụ: 1-3, 5, 7-8).',
        'Đồng bộ tức thì bản PDF vừa sửa sang sách lật trang.',
      ],
    },
    {
      type: 'content',
      badge: 'CHƯƠNG 5 • TÓM TẮT THÔNG MINH',
      title: '5. Phân Tích & Tóm Tắt Nội Dung Tự Động',
      accent: '#e11d48',
      bg: '#fdfbf7',
      paragraphs: [
        'Khi đối mặt với báo cáo dài hàng trăm trang, tính năng Tóm Tắt Nội Dung trích xuất toàn bộ lớp văn bản và áp dụng thuật toán xếp hạng câu TF-IDF kết hợp từ khóa trọng tâm tiếng Việt và tiếng Anh ngay ngoại tuyến.',
        'Kết quả trả về gồm đoạn tóm tắt điều hành ngắn gọn, các luận điểm chính kèm trích dẫn số trang chính xác, đám mây từ khóa nổi bật và ước tính thời gian đọc. Ngoài ra bạn có thể kết nối Gemini API Key để hỏi đáp sâu trực tiếp với tài liệu.',
      ],
      bullets: [
        'Hoạt động tức thì 100% ngoại tuyến không cần đăng nhập.',
        'Trích dẫn rõ ràng từng ý chính nằm ở trang nào.',
        'Hỗ trợ mở rộng AI Gemini để hỏi đáp và dịch thuật.',
      ],
    },
    {
      type: 'content',
      badge: 'CHƯƠNG 6 • CHUYỂN ĐỔI ĐA ĐỊNH DẠNG',
      title: '6. Hệ Sinh Thái Chuyển Đổi Linh Hoạt',
      accent: '#0891b2',
      bg: '#fdfbf7',
      paragraphs: [
        'Mọi định dạng văn phòng phổ biến đều được kết nối liền mạch trong một trung tâm duy nhất. Bạn có thể chuyển PDF thành chuỗi ảnh PNG, JPG, WebP đóng gói sẵn thành file ZIP, hoặc gom nhiều ảnh thiết kế thành sách PDF khổ A4 chuẩn mực.',
        'Kết luận: Với khả năng chuyển đổi PDF sang Word (.docx), Markdown (.md), Văn bản (.txt) và xuất Sách Lật Trang HTML độc lập, FlipBook Studio Pro là giải pháp toàn diện cho xuất bản, giáo dục và doanh nghiệp.',
      ],
      bullets: [
        'PDF ↔ Ảnh (PNG, JPG, WebP) có tùy chọn độ phân giải.',
        'PDF → Word (.docx) giữ cấu trúc đoạn và ngắt trang.',
        'Word / Markdown / TXT → PDF & Sách Lật Trang.',
      ],
    },
    {
      type: 'back',
      badge: 'BÌA SAU • FLIPBOOK STUDIO PRO',
      title: 'Sẵn Sàng Tạo Ấn Phẩm Của Riêng Bạn',
      subtitle: 'Kéo thả tệp PDF, hình ảnh, Word hoặc Markdown vào bất kỳ đâu để bắt đầu ngay.',
      accent: '#f59e0b',
      bg: '#0f172a',
      paragraphs: [
        'Được xây dựng hoàn toàn từ mã nguồn mở hiện đại. Toàn bộ tài liệu của bạn được xử lý cục bộ an toàn trên máy tính.',
      ],
    },
  ];

  const pages: BookPage[] = [];

  for (let idx = 0; idx < samplePagesData.length; idx++) {
    const p = samplePagesData[idx];
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    if (p.type === 'cover' || p.type === 'back') {
      // Rich editorial dark cover with geometric gold accents
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.55, '#1e293b');
      grad.addColorStop(1, '#020617');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Decorative subtle rings
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(W * 0.78, H * 0.24, 210, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(W * 0.78, H * 0.24, 145, 0, Math.PI * 2);
      ctx.stroke();

      // Gold left spine bar
      ctx.fillStyle = p.accent;
      ctx.fillRect(0, 0, 22, H);

      // Frame border
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(56, 56, W - 112, H - 112);

      // Badge
      ctx.fillStyle = p.accent;
      ctx.font = '700 18px "Be Vietnam Pro", sans-serif';
      ctx.fillText(p.badge, 94, 150);

      // Title wrapped
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 54px "Playfair Display", Georgia, serif';
      const titleLines = wrapCanvasText(ctx, p.title, W - 188);
      let y = 260;
      for (const line of titleLines) {
        ctx.fillText(line, 94, y);
        y += 68;
      }

      // Accent divider
      ctx.fillStyle = p.accent;
      ctx.fillRect(94, y + 18, 110, 5);

      if (p.subtitle) {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '400 24px "Be Vietnam Pro", sans-serif';
        const subLines = wrapCanvasText(ctx, p.subtitle, W - 188);
        let sy = y + 72;
        for (const line of subLines) {
          ctx.fillText(line, 94, sy);
          sy += 36;
        }
      }

      // Footer note
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 18px "Be Vietnam Pro", sans-serif';
      const footLines = wrapCanvasText(ctx, p.paragraphs[0], W - 188);
      let fy = H - 210;
      for (const line of footLines) {
        ctx.fillText(line, 94, fy);
        fy += 28;
      }

      ctx.fillStyle = '#f59e0b';
      ctx.font = '600 17px "Be Vietnam Pro", sans-serif';
      ctx.fillText('FLIPBOOK STUDIO PRO • OPEN-SOURCE EDITION', 94, H - 96);
    } else {
      // Crisp editorial book page
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle paper border & top accent bar
      ctx.fillStyle = p.accent;
      ctx.fillRect(72, 74, 56, 5);

      ctx.fillStyle = p.accent;
      ctx.font = '700 14px "Be Vietnam Pro", sans-serif';
      ctx.fillText(p.badge, 72, 108);

      // Heading
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 34px "Playfair Display", Georgia, serif';
      const headingLines = wrapCanvasText(ctx, p.title, W - 144);
      let y = 162;
      for (const line of headingLines) {
        ctx.fillText(line, 72, y);
        y += 44;
      }

      y += 18;
      // Decorative soft card visual block
      ctx.fillStyle = 'rgba(15, 23, 42, 0.035)';
      ctx.fillRect(72, y, W - 144, 10);
      y += 42;

      // Body paragraphs
      ctx.fillStyle = '#334155';
      ctx.font = '400 20px "Be Vietnam Pro", sans-serif';
      for (const para of p.paragraphs) {
        const lines = wrapCanvasText(ctx, para, W - 144);
        for (const line of lines) {
          ctx.fillText(line, 72, y);
          y += 33;
        }
        y += 20;
      }

      // Callout box for bullets
      if (p.bullets && p.bullets.length > 0) {
        const boxY = y + 12;
        const boxH = 58 + p.bullets.length * 52;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(72, boxY, W - 144, boxH);
        ctx.fillStyle = p.accent;
        ctx.fillRect(72, boxY, 6, boxH);

        ctx.fillStyle = '#0f172a';
        ctx.font = '700 16px "Be Vietnam Pro", sans-serif';
        ctx.fillText('ĐIỂM NỔI BẬT CHÍNH', 102, boxY + 38);

        ctx.font = '500 18px "Be Vietnam Pro", sans-serif';
        ctx.fillStyle = '#1e293b';
        let by = boxY + 78;
        for (const bullet of p.bullets) {
          ctx.fillStyle = p.accent;
          ctx.beginPath();
          ctx.arc(108, by - 6, 4.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#1e293b';
          const bLines = wrapCanvasText(ctx, bullet, W - 208);
          for (const bl of bLines) {
            ctx.fillText(bl, 126, by);
            by += 26;
          }
          by += 22;
        }
      }

      // Page footer
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(72, H - 78);
      ctx.lineTo(W - 72, H - 78);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '500 14px "Be Vietnam Pro", sans-serif';
      ctx.fillText('FlipBook Studio Pro — Ấn phẩm mẫu tương tác', 72, H - 48);
      ctx.textAlign = 'right';
      ctx.fillText(`${idx + 1} / ${samplePagesData.length}`, W - 72, H - 48);
      ctx.textAlign = 'left';
    }

    const fullText = [
      p.title,
      p.subtitle || '',
      ...p.paragraphs,
      ...(p.bullets || []),
    ]
      .filter(Boolean)
      .join('\n');

    const sampleBlocks: PageTextBlock[] = [];
    if (p.type === 'cover' || p.type === 'back') {
      sampleBlocks.push(
        { id: uid('stb'), text: p.badge, x: 94 / W, y: 126 / H, w: 420 / W, h: 32 / H, fontSize: 16 },
        { id: uid('stb'), text: p.title, x: 94 / W, y: 210 / H, w: (W - 188) / W, h: 150 / H, fontSize: 44 }
      );
      if (p.subtitle) {
        sampleBlocks.push({
          id: uid('stb'),
          text: p.subtitle,
          x: 94 / W,
          y: 440 / H,
          w: (W - 188) / W,
          h: 96 / H,
          fontSize: 21,
        });
      }
    } else {
      sampleBlocks.push(
        { id: uid('stb'), text: p.badge, x: 72 / W, y: 90 / H, w: 420 / W, h: 26 / H, fontSize: 14 },
        { id: uid('stb'), text: p.title, x: 72 / W, y: 126 / H, w: (W - 144) / W, h: 86 / H, fontSize: 28 },
        { id: uid('stb'), text: p.paragraphs[0] || '', x: 72 / W, y: 268 / H, w: (W - 144) / W, h: 136 / H, fontSize: 18 }
      );
      if (p.paragraphs[1]) {
        sampleBlocks.push({
          id: uid('stb'),
          text: p.paragraphs[1],
          x: 72 / W,
          y: 426 / H,
          w: (W - 144) / W,
          h: 136 / H,
          fontSize: 18,
        });
      }
    }

    pages.push({
      id: uid('sample'),
      pageNumber: idx + 1,
      imageUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: W,
      height: H,
      text: fullText,
      textBlocks: sampleBlocks,
      rotation: 0,
    });
  }

  const pdfBytes = await buildPdfFromPages(pages);

  return {
    id: uid('sample_doc'),
    title: 'Nghệ Thuật Xuất Bản Số & Sách Lật Trang',
    author: 'FlipBook Studio Pro',
    sourceType: 'sample',
    fileName: 'Nghe-Thuat-Xuat-Ban-So.pdf',
    fileSize: pdfBytes.byteLength,
    pdfBytes,
    pages,
    outline: [
      { title: 'Trang Bìa', pageNumber: 1, level: 0 },
      { title: '1. Trải Nghiệm Đọc Sách Như Bản In Thật', pageNumber: 2, level: 0 },
      { title: '2. Các Kho Lưu Trữ GitHub Hàng Đầu', pageNumber: 3, level: 0 },
      { title: '3. Giảm Dung Lượng PDF Thông Minh', pageNumber: 4, level: 0 },
      { title: '4. Biên Tập & Đóng Dấu Tài Liệu PDF', pageNumber: 5, level: 0 },
      { title: '5. Phân Tích & Tóm Tắt Nội Dung Tự Động', pageNumber: 6, level: 0 },
      { title: '6. Hệ Sinh Thái Chuyển Đổi Linh Hoạt', pageNumber: 7, level: 0 },
    ],
    createdAt: Date.now(),
  };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}
