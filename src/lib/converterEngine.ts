import JSZip from 'jszip';
import { Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from 'docx';
import { PDFDocument } from 'pdf-lib';
import type { BookDocument, BookPage } from '../types';
import { dataUrlToBytes, downloadBlob, loadImageElement } from './pdfEngine';

// Convert BookPages to PNG / JPG / WebP (returns ZIP if multiple pages, or single image blob if 1 page)
export async function exportPagesToImages(
  pages: BookPage[],
  options: {
    format: 'image/png' | 'image/jpeg' | 'image/webp';
    quality: number;
    scale: number; // 0.5..1.5
    baseName: string;
  },
  onProgress?: (percent: number, label: string) => void
): Promise<void> {
  const ext =
    options.format === 'image/png'
      ? 'png'
      : options.format === 'image/webp'
        ? 'webp'
        : 'jpg';

  const convertOne = async (page: BookPage): Promise<Blob> => {
    const img = await loadImageElement(page.imageUrl);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * options.scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * options.scale));
    const ctx = canvas.getContext('2d')!;
    if (options.format !== 'image/png') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Không thể chuyển ảnh'))),
        options.format,
        options.quality
      );
    });
  };

  if (pages.length === 1) {
    onProgress?.(50, 'Đang xuất ảnh...');
    const blob = await convertOne(pages[0]);
    onProgress?.(100, 'Hoàn tất!');
    downloadBlob(blob, `${options.baseName}-trang-1.${ext}`);
    return;
  }

  const zip = new JSZip();
  const folder = zip.folder(options.baseName) || zip;

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / pages.length) * 85),
      `Đang chuyển trang ${i + 1} / ${pages.length} sang .${ext.toUpperCase()}...`
    );
    const blob = await convertOne(pages[i]);
    const padded = String(i + 1).padStart(3, '0');
    folder.file(`trang-${padded}.${ext}`, blob);
  }

  onProgress?.(92, 'Đang nén gói tệp ZIP...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  onProgress?.(100, 'Hoàn tất!');
  downloadBlob(zipBlob, `${options.baseName}-${ext}-images.zip`);
}

// Convert multiple uploaded image files into a cleanly formatted PDF
export async function convertImagesToPdf(
  files: File[],
  options: {
    pageSize: 'auto' | 'a4' | 'letter';
    orientation: 'portrait' | 'landscape';
    marginPt: number;
  },
  onProgress?: (percent: number, label: string) => void
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('FlipBook Studio Pro');

  for (let i = 0; i < files.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / files.length) * 90),
      `Đang nhúng ảnh ${i + 1} / ${files.length} vào PDF...`
    );
    const file = files[i];
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(file);
    });

    const img = await loadImageElement(dataUrl);
    // Normalize through canvas to guarantee clean JPEG/PNG compatibility (handles WebP, BMP, AVIF too!)
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    const jpgDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const jpgBytes = await dataUrlToBytes(jpgDataUrl);
    const embedded = await pdfDoc.embedJpg(jpgBytes);

    let pageW: number;
    let pageH: number;

    if (options.pageSize === 'auto') {
      const targetW = 595.28;
      pageW = targetW;
      pageH = (embedded.height / embedded.width) * targetW;
    } else {
      const baseW = options.pageSize === 'a4' ? 595.28 : 612;
      const baseH = options.pageSize === 'a4' ? 841.89 : 792;
      pageW = options.orientation === 'portrait' ? baseW : baseH;
      pageH = options.orientation === 'portrait' ? baseH : baseW;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const availW = Math.max(10, pageW - options.marginPt * 2);
    const availH = Math.max(10, pageH - options.marginPt * 2);
    const ratio = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * ratio;
    const drawH = embedded.height * ratio;

    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  onProgress?.(100, 'Hoàn tất!');
  return pdfDoc.save();
}

// Export BookDocument to an editable Microsoft Word (.docx) file using dolanmiu/docx
export async function exportBookToDocx(
  doc: BookDocument,
  onProgress?: (percent: number, label: string) => void
): Promise<void> {
  onProgress?.(20, 'Đang tạo cấu trúc văn bản Word (.docx)...');
  const children: Paragraph[] = [
    new Paragraph({
      text: doc.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 280 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Xuất từ FlipBook Studio Pro • Tổng số trang: ${doc.pages.length}`,
          italics: true,
          color: '64748B',
          size: 20,
        }),
      ],
      spacing: { after: 360 },
    }),
  ];

  doc.pages.forEach((page, idx) => {
    children.push(
      new Paragraph({
        text: `Trang ${page.pageNumber}`,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 140 },
      })
    );

    const lines = page.text
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: '[Trang hình ảnh — không có lớp văn bản trích xuất]',
              italics: true,
              color: '94A3B8',
            }),
          ],
          spacing: { after: 180 },
        })
      );
    } else {
      for (const line of lines) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: line, size: 23 })],
            spacing: { after: 140 },
          })
        );
      }
    }

    if (idx < doc.pages.length - 1) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
  });

  onProgress?.(75, 'Đang đóng gói tệp .docx...');
  const wordDoc = new Document({
    creator: 'FlipBook Studio Pro',
    title: doc.title,
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(wordDoc);
  onProgress?.(100, 'Hoàn tất!');
  const safeName = doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'document';
  downloadBlob(blob, `${safeName}.docx`);
}

// Export BookDocument to Markdown (.md)
export function exportBookToMarkdown(doc: BookDocument): void {
  const parts: string[] = [
    `# ${doc.title}`,
    '',
    `> Tác giả: ${doc.author} | Số trang: ${doc.pages.length} | Xuất từ FlipBook Studio Pro`,
    '',
    '---',
    '',
  ];

  for (const page of doc.pages) {
    parts.push(`## Trang ${page.pageNumber}`, '');
    parts.push(page.text.trim() || '*(Trang hình ảnh)*', '', '---', '');
  }

  const blob = new Blob([parts.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const safeName = doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'document';
  downloadBlob(blob, `${safeName}.md`);
}

// Export BookDocument to Plain Text (.txt)
export function exportBookToTxt(doc: BookDocument): void {
  const parts: string[] = [
    doc.title.toUpperCase(),
    `Số trang: ${doc.pages.length}`,
    '='.repeat(50),
    '',
  ];
  for (const page of doc.pages) {
    parts.push(`--- TRANG ${page.pageNumber} ---`);
    parts.push(page.text.trim() || '[Trang hình ảnh]');
    parts.push('');
  }
  const blob = new Blob([parts.join('\n')], { type: 'text/plain;charset=utf-8' });
  const safeName = doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'document';
  downloadBlob(blob, `${safeName}.txt`);
}

// Export BookDocument structured JSON
export function exportBookToJson(doc: BookDocument): void {
  const payload = {
    title: doc.title,
    author: doc.author,
    sourceType: doc.sourceType,
    pageCount: doc.pages.length,
    exportedAt: new Date().toISOString(),
    pages: doc.pages.map((p) => ({
      pageNumber: p.pageNumber,
      width: p.width,
      height: p.height,
      text: p.text,
    })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const safeName = doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'document';
  downloadBlob(blob, `${safeName}.json`);
}
