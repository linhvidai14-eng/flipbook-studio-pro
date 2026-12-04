import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  BookOpen,
  CheckCircle2,
  Copy,
  Crosshair,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  Grid2x2,
  GripVertical,
  Hand,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  Map as MapIcon,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Plus,
  RotateCw,
  Scan,
  ScanText,
  Scissors,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AnnotationItem,
  AnnotationTool,
  BookDocument,
  BookPage,
  PageNumberConfig,
  PageTextBlock,
  WatermarkConfig,
} from '../types';
import {
  buildPdfFromPages,
  downloadBlob,
  exportEditedBook,
  loadImageElement,
  loadImagesToBook,
  loadPdfToBook,
  uid,
} from '../lib/pdfEngine';
import {
  renderCircularMosaicStroke,
  sampleBoxColors,
} from '../lib/canvasEffects';
import { detectTextBlocksWithOcr } from '../lib/translatorEngine';
import type { QuotaFeatureKey } from '../lib/authStore';

interface PdfEditorProps {
  doc: BookDocument | null;
  onApplyEditedDoc: (updatedPages: BookPage[], pdfBytes: Uint8Array) => void;
  onCheckQuota?: (feature: QuotaFeatureKey) => boolean;
}

function parsePageRange(input: string, maxPages: number): number[] {
  const result = new Set<number>();
  const parts = input.split(/[,;]+/);
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Math.max(1, parseInt(rangeMatch[1], 10));
      const end = Math.min(maxPages, parseInt(rangeMatch[2], 10));
      for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
        result.add(i - 1);
      }
    } else if (/^\d+$/.test(trimmed)) {
      const n = parseInt(trimmed, 10);
      if (n >= 1 && n <= maxPages) result.add(n - 1);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

export const PdfEditor: React.FC<PdfEditorProps> = ({
  doc,
  onApplyEditedDoc,
  onCheckQuota,
}) => {
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const insertTargetIndexRef = useRef<number | null>(null);
  const viewportScrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseImageDataRef = useRef<{
    pageId: string;
    rotation: number;
    w: number;
    h: number;
    img: HTMLImageElement;
    imageData: ImageData;
  } | null>(null);

  const [subTab, setSubTab] = useState<'annotate' | 'organize'>('annotate');
  const [pages, setPages] = useState<BookPage[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Collapsible side panels + Minimap visibility
  const [showLeftRail, setShowLeftRail] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);

  // Drag-and-drop page reordering + multi-select batch delete
  const [draggedPageIdx, setDraggedPageIdx] = useState<number | null>(null);
  const [dragOverPageIdx, setDragOverPageIdx] = useState<number | null>(null);
  const [checkedPageIds, setCheckedPageIds] = useState<Set<string>>(new Set());

  // Infinite Free-Pan Canvas & Zoom state
  const [editorZoom, setEditorZoom] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanDragging, setIsPanDragging] = useState(false);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: 760,
    h: 580,
  });
  const [spacePanning, setSpacePanning] = useState(false);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const minimapDraggingRef = useRef(false);

  // Annotation state per page ID
  const [annotationsByPage, setAnnotationsByPage] = useState<
    Record<string, AnnotationItem[]>
  >({});
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [inlineEditingId, setInlineEditingId] = useState<string | null>(null);

  // Active tool & brush settings
  const [activeTool, setActiveTool] = useState<AnnotationTool>('text');
  const [strokeColor, setStrokeColor] = useState('#ef4444');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [rectFilled, setRectFilled] = useState(false);
  const [rectOpacity, setRectOpacity] = useState(0.85);
  const [textDraft, setTextDraft] = useState('Nhấp đúp để sửa chữ');
  const [fontSize, setFontSize] = useState(28);
  const [textOpacity, setTextOpacity] = useState(1);
  const [textBgColor, setTextBgColor] = useState('#ffffff');
  const [textBgOpacity, setTextBgOpacity] = useState(0);

  // Circular Mosaic Pixelation Brush settings
  const [mosaicBrushRadius, setMosaicBrushRadius] = useState(48); // relative to 1000px
  const [mosaicTileSize, setMosaicTileSize] = useState(12); // relative to 1000px
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  // Drawing in-progress state
  const [draftItem, setDraftItem] = useState<AnnotationItem | null>(null);
  const isDrawingRef = useRef(false);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  // Drag / Resize state for interactive Text Boxes
  const dragBoxRef = useRef<{
    mode: 'move' | 'resize';
    annId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origFontSize: number;
  } | null>(null);

  // Batch Watermark & Page Numbers
  const [watermark, setWatermark] = useState<WatermarkConfig>({
    enabled: false,
    text: 'BẢN NHÁP • FLIPBOOK STUDIO',
    color: '#dc2626',
    opacity: 0.2,
    fontSize: 64,
    angle: -35,
  });
  const [pageNumbers, setPageNumbers] = useState<PageNumberConfig>({
    enabled: false,
    format: 'vietnamese',
    position: 'bottom-center',
    fontSize: 18,
  });

  // Split range input
  const [splitRange, setSplitRange] = useState('1-3');
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(
    null
  );
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (doc) {
      setPages(doc.pages.map((p) => ({ ...p })));
      setSelectedIndex(0);
      setAnnotationsByPage({});
      setSelectedAnnId(null);
      setSplitRange(doc.pages.length >= 3 ? '1-3' : `1-${doc.pages.length}`);
    }
  }, [doc?.id]);

  const currentPage =
    pages.length > 0 ? pages[Math.min(selectedIndex, pages.length - 1)] : null;
  const currentAnnotations = currentPage
    ? annotationsByPage[currentPage.id] || []
    : [];
  const selectedAnnotation =
    currentAnnotations.find((a) => a.id === selectedAnnId) || null;

  // Render live base page + Circular Mosaic + Strokes/Shapes onto the HTML5 <canvas>
  useEffect(() => {
    if (!currentPage || subTab !== 'annotate') return;
    let cancelled = false;

    const drawLiveCanvas = async () => {
      const canvas = liveCanvasRef.current;
      if (!canvas) return;

      let cached = baseImageDataRef.current;
      if (
        !cached ||
        cached.pageId !== currentPage.id ||
        cached.rotation !== currentPage.rotation
      ) {
        const img = await loadImageElement(currentPage.imageUrl);
        if (cancelled) return;
        const rot = ((currentPage.rotation % 360) + 360) % 360;
        const isRot90 = rot === 90 || rot === 270;
        const w = isRot90 ? img.naturalHeight : img.naturalWidth;
        const h = isRot90 ? img.naturalWidth : img.naturalHeight;

        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const octx = off.getContext('2d')!;
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, w, h);
        octx.save();
        octx.translate(w / 2, h / 2);
        octx.rotate((rot * Math.PI) / 180);
        octx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
        octx.restore();

        cached = {
          pageId: currentPage.id,
          rotation: currentPage.rotation,
          w,
          h,
          img,
          imageData: octx.getImageData(0, 0, w, h),
        };
        baseImageDataRef.current = cached;
      }

      const { w, h, imageData } = cached;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d')!;
      ctx.putImageData(imageData, 0, 0);

      const allItems = draftItem
        ? [...currentAnnotations, draftItem]
        : currentAnnotations;

      for (const ann of allItems) {
        ctx.save();
        ctx.globalAlpha = ann.opacity ?? 1;

        if (ann.type === 'mosaic') {
          renderCircularMosaicStroke(ctx, imageData, w, h, ann);
        } else if (
          (ann.type === 'pen' || ann.type === 'highlight') &&
          ann.points &&
          ann.points.length > 1
        ) {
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
        } else if (ann.type === 'text-replace') {
          // Paint clean background patch over original PDF text location
          const px = (ann.patchX ?? ann.x ?? 0) * w;
          const py = (ann.patchY ?? ann.y ?? 0) * h;
          const pw = (ann.patchW ?? ann.w ?? 0.2) * w;
          const ph = (ann.patchH ?? ann.h ?? 0.05) * h;
          ctx.globalAlpha = 1;
          ctx.fillStyle = ann.bgColor || '#ffffff';
          ctx.fillRect(px - 3, py - 2, pw + 6, ph + 4);
        }
        ctx.restore();
      }
    };

    drawLiveCanvas();
    return () => {
      cancelled = true;
    };
  }, [currentPage?.id, currentPage?.rotation, currentPage?.imageUrl, currentAnnotations, draftItem, subTab]);

  // Window-level drag & resize handlers for interactive Text Boxes
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragBoxRef.current;
      const stage = stageRef.current;
      if (!drag || !stage || !currentPage) return;
      const rect = stage.getBoundingClientRect();
      const dx = (e.clientX - drag.startClientX) / rect.width;
      const dy = (e.clientY - drag.startClientY) / rect.height;

      setAnnotationsByPage((prev) => {
        const list = prev[currentPage.id] || [];
        return {
          ...prev,
          [currentPage.id]: list.map((item) => {
            if (item.id !== drag.annId) return item;
            if (drag.mode === 'move') {
              return {
                ...item,
                x: Math.max(0, Math.min(0.95, drag.origX + dx)),
                y: Math.max(0, Math.min(0.95, drag.origY + dy)),
              };
            }
            // Resize width, height AND scale font proportionally with vertical drag!
            const nextW = Math.max(0.08, Math.min(0.98 - drag.origX, drag.origW + dx));
            const nextH = Math.max(0.03, Math.min(0.98 - drag.origY, drag.origH + dy));
            const scaleRatio = nextH / Math.max(0.03, drag.origH);
            const nextFont = Math.max(
              10,
              Math.min(110, Math.round(drag.origFontSize * (0.45 + 0.55 * scaleRatio)))
            );
            return {
              ...item,
              w: nextW,
              h: nextH,
              fontSize: nextFont,
            };
          }),
        };
      });
    };

    const onUp = () => {
      dragBoxRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [currentPage?.id]);

  // Spacebar temporary Hand-Pan shortcut + Viewport ResizeObserver for dynamic Fit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        setSpacePanning(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePanning(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const el = viewportScrollRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setViewportSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [subTab, showLeftRail, showRightPanel, doc?.id]);

  if (!doc || !currentPage) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-8">
          <PenTool className="mx-auto h-10 w-10 text-violet-400" />
          <h2 className="mt-3 text-lg font-bold text-white">
            Chưa có tài liệu để chỉnh sửa
          </h2>
          <p className="mt-1.5 text-xs text-slate-400">
            Hãy tải lên tệp PDF, PowerPoint, hình ảnh hoặc mở Sách Mẫu để bắt đầu sửa chữ
            gốc PDF, chèn chữ co kéo, che mờ mosaic tròn hoặc ghép/tách trang.
          </p>
        </div>
      </div>
    );
  }

  const updateSelectedAnnotation = (patch: Partial<AnnotationItem>) => {
    if (!selectedAnnId) return;
    setAnnotationsByPage((prev) => ({
      ...prev,
      [currentPage.id]: (prev[currentPage.id] || []).map((a) =>
        a.id === selectedAnnId ? { ...a, ...patch } : a
      ),
    }));
  };

  const deleteSelectedAnnotation = () => {
    if (!selectedAnnId) return;
    setAnnotationsByPage((prev) => ({
      ...prev,
      [currentPage.id]: (prev[currentPage.id] || []).filter(
        (a) => a.id !== selectedAnnId
      ),
    }));
    setSelectedAnnId(null);
    setInlineEditingId(null);
  };

  // Click an existing PDF text block (PdfZero-style in-place edit!)
  const handleStartEditPdfTextBlock = (block: PageTextBlock) => {
    let sampledBg = '#ffffff';
    let sampledFg = '#0f172a';
    const cached = baseImageDataRef.current;
    if (cached && cached.pageId === currentPage.id) {
      const colors = sampleBoxColors(
        cached.imageData,
        block.x * cached.w,
        block.y * cached.h,
        block.w * cached.w,
        block.h * cached.h
      );
      sampledBg = colors.bgHex;
      sampledFg = colors.fgHex;
    }

    const newAnn: AnnotationItem = {
      id: uid('pdf_edit'),
      type: 'text-replace',
      color: sampledFg,
      bgColor: sampledBg,
      bgOpacity: 1,
      strokeWidth: 2,
      opacity: 1,
      x: block.x,
      y: block.y,
      w: Math.max(0.14, block.w + 0.02),
      h: Math.max(0.035, block.h + 0.01),
      patchX: block.x,
      patchY: block.y,
      patchW: block.w,
      patchH: block.h,
      text: block.text,
      fontSize: Math.max(12, Math.min(72, block.fontSize || 20)),
      bold: (block.fontSize || 20) >= 26,
    };

    setAnnotationsByPage((prev) => ({
      ...prev,
      [currentPage.id]: [...(prev[currentPage.id] || []), newAnn],
    }));
    setSelectedAnnId(newAnn.id);
    setInlineEditingId(newAnn.id);
    setActiveTool('select');
    setToast('Đã chọn khối chữ gốc trên PDF — bạn có thể sửa chữ, đổi màu hoặc co kéo ngay!');
  };

  // Run Tesseract.js OCR on image-only/scanned PDF pages to enable "Sửa chữ gốc PDF" on scanned docs too!
  const handleRunOcrOnCurrentPage = async () => {
    setProgress({ percent: 8, label: 'Đang quét OCR nhận diện chữ trên trang bằng Tesseract.js...' });
    try {
      const detected = await detectTextBlocksWithOcr(
        currentPage.imageUrl,
        'vie+eng',
        (percent, label) => setProgress({ percent, label })
      );
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === selectedIndex ? { ...p, textBlocks: detected } : p
        )
      );
      setActiveTool('edit-pdf-text');
      setToast(
        detected.length > 0
          ? `Đã quét nhận diện ${detected.length} vùng chữ trên trang! Nhấp vào bất kỳ ô chữ nào để chỉnh sửa.`
          : 'Không phát hiện thấy vùng chữ rõ nét trên trang này.'
      );
    } catch (err) {
      setToast(`Lỗi OCR: ${err instanceof Error ? err.message : 'Không xác định'}`);
    } finally {
      setProgress(null);
    }
  };

  // Page Organizer actions (supports Drag & Drop reorder, insert at ANY position, and batch delete!)
  const reorderPage = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= pages.length ||
      toIndex >= pages.length
    ) {
      return;
    }
    const activeId = pages[selectedIndex]?.id;
    const next = [...pages];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const renumbered = next.map((p, i) => ({ ...p, pageNumber: i + 1 }));
    setPages(renumbered);
    const newActiveIdx = renumbered.findIndex((p) => p.id === activeId);
    setSelectedIndex(newActiveIdx >= 0 ? newActiveIdx : toIndex);
    setToast(`Đã chuyển Trang ${fromIndex + 1} sang vị trí Trang ${toIndex + 1}.`);
  };

  const movePage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) return;
    reorderPage(index, target);
  };

  const rotatePage = (index: number) => {
    setPages((prev) =>
      prev.map((p, i) =>
        i === index ? { ...p, rotation: (p.rotation + 90) % 360 } : p
      )
    );
  };

  const duplicatePage = (index: number) => {
    const source = pages[index];
    const clone: BookPage = { ...source, id: uid('dup') };
    const next = [...pages];
    next.splice(index + 1, 0, clone);
    setPages(next.map((p, i) => ({ ...p, pageNumber: i + 1 })));
    setSelectedIndex(index + 1);
    setToast(`Đã nhân bản trang ${index + 1} vào vị trí trang ${index + 2}.`);
  };

  const deletePage = (index: number) => {
    if (pages.length <= 1) {
      setToast('Tài liệu cần giữ lại tối thiểu 1 trang.');
      return;
    }
    const removedId = pages[index]?.id;
    const next = pages.filter((_, i) => i !== index);
    setPages(next.map((p, i) => ({ ...p, pageNumber: i + 1 })));
    if (removedId) {
      setCheckedPageIds((prev) => {
        const copy = new Set(prev);
        copy.delete(removedId);
        return copy;
      });
    }
    setSelectedIndex(Math.max(0, Math.min(index, next.length - 1)));
    setToast(`Đã xóa trang ${index + 1} (còn ${next.length} trang).`);
  };

  const deleteCheckedPages = () => {
    if (checkedPageIds.size === 0) return;
    if (checkedPageIds.size >= pages.length) {
      setToast('Không thể xóa hết tất cả trang — cần giữ lại ít nhất 1 trang.');
      return;
    }
    const removedCount = checkedPageIds.size;
    const next = pages.filter((p) => !checkedPageIds.has(p.id));
    setPages(next.map((p, i) => ({ ...p, pageNumber: i + 1 })));
    setCheckedPageIds(new Set());
    setSelectedIndex(0);
    setToast(`Đã xóa ${removedCount} trang đã chọn (còn ${next.length} trang).`);
  };

  const insertBlankPageAt = (insertIndex: number) => {
    const refPage = pages[Math.max(0, Math.min(insertIndex - 1, pages.length - 1))];
    const bw = refPage?.width || 840;
    const bh = refPage?.height || 1188;
    const canvas = document.createElement('canvas');
    canvas.width = bw;
    canvas.height = bh;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, bw, bh);
    const blank: BookPage = {
      id: uid('blank'),
      pageNumber: insertIndex + 1,
      imageUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: bw,
      height: bh,
      text: '',
      textBlocks: [],
      rotation: 0,
    };
    const clampedIdx = Math.max(0, Math.min(pages.length, insertIndex));
    const next = [...pages];
    next.splice(clampedIdx, 0, blank);
    setPages(next.map((p, i) => ({ ...p, pageNumber: i + 1 })));
    setSelectedIndex(clampedIdx);
    setToast(`Đã chèn trang trắng vào vị trí Trang ${clampedIdx + 1}.`);
  };

  const triggerInsertFilesAt = (insertIndex: number | null) => {
    insertTargetIndexRef.current = insertIndex;
    mergeInputRef.current?.click();
  };

  const handleMergeFiles = async (files: FileList) => {
    const targetIdx =
      insertTargetIndexRef.current !== null
        ? Math.max(0, Math.min(pages.length, insertTargetIndexRef.current))
        : pages.length;
    insertTargetIndexRef.current = null;

    setProgress({
      percent: 10,
      label: `Đang chèn thêm trang vào vị trí Trang ${targetIdx + 1}...`,
    });
    try {
      const fileArr = Array.from(files);
      const addedPages: BookPage[] = [];
      const pdfFiles = fileArr.filter((f) => f.name.toLowerCase().endsWith('.pdf'));
      const imgFiles = fileArr.filter((f) => f.type.startsWith('image/'));

      for (const pdfFile of pdfFiles) {
        const subDoc = await loadPdfToBook(pdfFile, (p, l) =>
          setProgress({ percent: p, label: l })
        );
        addedPages.push(...subDoc.pages);
      }
      if (imgFiles.length > 0) {
        const imgDoc = await loadImagesToBook(imgFiles, (p, l) =>
          setProgress({ percent: p, label: l })
        );
        addedPages.push(...imgDoc.pages);
      }

      if (addedPages.length > 0) {
        setPages((prev) => {
          const next = [...prev];
          next.splice(targetIdx, 0, ...addedPages);
          return next.map((p, i) => ({ ...p, pageNumber: i + 1 }));
        });
        setSelectedIndex(targetIdx);
        setToast(
          `Đã chèn ${addedPages.length} trang mới vào vị trí Trang ${targetIdx + 1}!`
        );
      }
    } catch (err) {
      setToast(
        `Lỗi chèn tệp: ${err instanceof Error ? err.message : 'Không xác định'}`
      );
    } finally {
      setProgress(null);
    }
  };

  const handleSplitExport = async () => {
    if (onCheckQuota && !onCheckQuota('pdf_edit')) return;
    const indices = parsePageRange(splitRange, pages.length);
    if (indices.length === 0) {
      setToast('Dải trang không hợp lệ. Ví dụ đúng: 1-3, 5');
      return;
    }
    setProgress({ percent: 30, label: `Đang tách ${indices.length} trang ra PDF mới...` });
    try {
      const selectedPages = indices.map((i) => pages[i]);
      const bytes = await buildPdfFromPages(selectedPages);
      const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
      downloadBlob(
        blob,
        `${doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-')}-tach-trang-${splitRange.replace(/\s+/g, '')}.pdf`
      );
      setToast(`Đã tách thành công ${indices.length} trang thành tệp PDF riêng!`);
    } finally {
      setProgress(null);
    }
  };

  // Interactive Stage Pointer Handlers
  const getNormalizedPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const isHandActive = activeTool === 'hand' || spacePanning;

  // Dynamic Fit dimensions so portrait AND wide landscape PDFs always fit 100% cleanly at zoom 1
  const rotNorm = ((currentPage.rotation % 360) + 360) % 360;
  const pageNatW =
    rotNorm === 90 || rotNorm === 270
      ? currentPage.height || 1188
      : currentPage.width || 840;
  const pageNatH =
    rotNorm === 90 || rotNorm === 270
      ? currentPage.width || 840
      : currentPage.height || 1188;
  const availW = Math.max(220, viewportSize.w - 48);
  const availH = Math.max(220, viewportSize.h - 48);
  const fitFactor = Math.min(availW / Math.max(1, pageNatW), availH / Math.max(1, pageNatH));
  const stageDisplayW = Math.max(120, Math.round(pageNatW * fitFactor * editorZoom));
  const stageDisplayH = Math.max(120, Math.round(pageNatH * fitFactor * editorZoom));

  const centerAndFitView = (resetZoom = true) => {
    if (resetZoom) setEditorZoom(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const isMiddleBtn = e.button === 1;
    if (!isHandActive && !isMiddleBtn) return;
    const scroller = viewportScrollRef.current;
    if (!scroller) return;
    e.preventDefault();
    scroller.setPointerCapture(e.pointerId);
    setIsPanDragging(true);
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panOffset.x,
      origPanY: panOffset.y,
    };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panDragRef.current;
    if (!pan) return;
    setPanOffset({
      x: pan.origPanX + (e.clientX - pan.startX),
      y: pan.origPanY + (e.clientY - pan.startY),
    });
  };

  const handleViewportPointerUp = () => {
    panDragRef.current = null;
    setIsPanDragging(false);
  };

  const handleMinimapJump = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setPanOffset({
      x: Math.round((0.5 - nx) * stageDisplayW),
      y: Math.round((0.5 - ny) * stageDisplayH),
    });
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isHandActive) return;
    if (activeTool === 'select' || activeTool === 'edit-pdf-text') {
      setSelectedAnnId(null);
      setInlineEditingId(null);
      return;
    }

    const pt = getNormalizedPoint(e);

    if (activeTool === 'text') {
      const newAnn: AnnotationItem = {
        id: uid('txt'),
        type: 'text',
        color: strokeColor,
        strokeWidth: 2,
        opacity: textOpacity,
        bgColor: textBgColor,
        bgOpacity: textBgOpacity,
        x: Math.max(0.02, Math.min(0.65, pt.x)),
        y: Math.max(0.02, Math.min(0.88, pt.y)),
        w: 0.34,
        h: 0.08,
        text: textDraft.trim() || 'Văn bản mới',
        fontSize,
        bold: true,
        italic: false,
      };
      setAnnotationsByPage((prev) => ({
        ...prev,
        [currentPage.id]: [...(prev[currentPage.id] || []), newAnn],
      }));
      setSelectedAnnId(newAnn.id);
      setActiveTool('select');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    startPointRef.current = pt;

    if (activeTool === 'mosaic') {
      setDraftItem({
        id: uid('mosaic'),
        type: 'mosaic',
        color: '#000000',
        strokeWidth: mosaicBrushRadius,
        brushRadius: mosaicBrushRadius,
        mosaicSize: mosaicTileSize,
        opacity: 1,
        points: [pt],
      });
    } else if (activeTool === 'pen' || activeTool === 'highlight') {
      setDraftItem({
        id: uid('ann'),
        type: activeTool,
        color: activeTool === 'highlight' ? '#facc15' : strokeColor,
        strokeWidth: activeTool === 'highlight' ? 22 : strokeWidth,
        opacity: activeTool === 'highlight' ? 0.42 : 1,
        points: [pt],
      });
    } else if (activeTool === 'rect') {
      setDraftItem({
        id: uid('rect'),
        type: 'rect',
        color: strokeColor,
        strokeWidth,
        filled: rectFilled,
        opacity: rectOpacity,
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
      });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isHandActive) return;
    const pt = getNormalizedPoint(e);
    if (activeTool === 'mosaic') {
      setHoverPos(pt);
    } else if (hoverPos) {
      setHoverPos(null);
    }

    if (!isDrawingRef.current || !draftItem) return;

    if (
      draftItem.type === 'mosaic' ||
      draftItem.type === 'pen' ||
      draftItem.type === 'highlight'
    ) {
      setDraftItem((prev) =>
        prev ? { ...prev, points: [...(prev.points || []), pt] } : null
      );
    } else if (draftItem.type === 'rect' && startPointRef.current) {
      const s = startPointRef.current;
      setDraftItem((prev) =>
        prev
          ? {
              ...prev,
              x: Math.min(s.x, pt.x),
              y: Math.min(s.y, pt.y),
              w: Math.abs(pt.x - s.x),
              h: Math.abs(pt.y - s.y),
            }
          : null
      );
    }
  };

  const handleStagePointerUp = () => {
    if (!isDrawingRef.current || !draftItem) return;
    isDrawingRef.current = false;
    startPointRef.current = null;
    const finalized = draftItem;
    setDraftItem(null);

    setAnnotationsByPage((prev) => ({
      ...prev,
      [currentPage.id]: [...(prev[currentPage.id] || []), finalized],
    }));
  };

  const undoLastAnnotation = () => {
    setAnnotationsByPage((prev) => {
      const list = prev[currentPage.id] || [];
      if (list.length === 0) return prev;
      return { ...prev, [currentPage.id]: list.slice(0, -1) };
    });
    setSelectedAnnId(null);
  };

  const clearPageAnnotations = () => {
    setAnnotationsByPage((prev) => ({ ...prev, [currentPage.id]: [] }));
    setSelectedAnnId(null);
  };

  const handleSaveAndExport = async (syncToFlipbook: boolean) => {
    if (onCheckQuota && !onCheckQuota('pdf_edit')) return;
    setToast(null);
    setProgress({ percent: 5, label: 'Đang lưu mọi chỉnh sửa vào PDF...' });
    try {
      const { pdfBytes, updatedPages } = await exportEditedBook(
        pages,
        annotationsByPage,
        watermark,
        pageNumbers,
        (percent, label) => setProgress({ percent, label })
      );

      if (syncToFlipbook) {
        onApplyEditedDoc(updatedPages, pdfBytes);
        setAnnotationsByPage({});
        setSelectedAnnId(null);
        setWatermark((w) => ({ ...w, enabled: false }));
        setPageNumbers((pn) => ({ ...pn, enabled: false }));
        setToast('Đã cập nhật bản chỉnh sửa vào Sách Lật Trang!');
      } else {
        const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
        downloadBlob(
          blob,
          `${doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-')}-da-chinh-sua.pdf`
        );
        setToast('Đã xuất và tải xuống tệp PDF sau chỉnh sửa!');
      }
    } catch (err) {
      setToast(
        `Lỗi lưu PDF: ${err instanceof Error ? err.message : 'Không xác định'}`
      );
    } finally {
      setProgress(null);
    }
  };

  const interactiveTextBoxes = currentAnnotations.filter(
    (a) => a.type === 'text' || a.type === 'text-replace'
  );
  const detectedBlocks = currentPage.textBlocks || [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Shared Hidden File Input for inserting PDF/Images at ANY page position */}
      <input
        ref={mergeInputRef}
        type="file"
        multiple
        accept=".pdf,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleMergeFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSubTab('annotate')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              subTab === 'annotate'
                ? 'bg-violet-500 text-white shadow'
                : 'bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            Sửa Chữ Gốc, Chèn Chữ & Che Mờ Mosaic
          </button>
          <button
            onClick={() => setSubTab('organize')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              subTab === 'organize'
                ? 'bg-violet-500 text-white shadow'
                : 'bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Quản lý, Sắp xếp, Ghép & Tách Trang ({pages.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => handleSaveAndExport(false)}
            disabled={Boolean(progress)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:border-violet-400 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-violet-400" />
            Tải PDF Đã Sửa
          </button>
          <button
            onClick={() => handleSaveAndExport(true)}
            disabled={Boolean(progress)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-40"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Lưu & Mở Sách Lật Trang
          </button>
        </div>
      </div>

      {/* Progress / Toast Bar */}
      {(progress || toast) && (
        <div className="border-b border-slate-800 bg-slate-950/90 px-4 py-2 text-xs">
          {progress ? (
            <div className="flex items-center gap-3 text-violet-300">
              <span>{progress.label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-violet-400 transition-all"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <span className="font-semibold">{progress.percent}%</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{toast}</span>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 1: VISUAL ANNOTATOR, NATIVE PDF TEXT EDIT & CIRCULAR MOSAIC */}
      {subTab === 'annotate' && (
        <div className="flex flex-1 overflow-hidden">
          {/* Left Interactive Page Rail: Drag-Reorder + Insert-Between + Delete (Collapsible!) */}
          {showLeftRail && (
          <div className="hidden w-40 shrink-0 flex-col border-r border-slate-800 bg-slate-950/75 sm:flex">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-2.5 py-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Trang ({pages.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => insertBlankPageAt(0)}
                  className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-violet-500 hover:text-white"
                  title="Chèn trang trắng vào đầu sách"
                >
                  <FilePlus2 className="h-3 w-3" />
                </button>
                <button
                  onClick={() => triggerInsertFilesAt(selectedIndex + 1)}
                  className="rounded bg-slate-800 p-1 text-amber-300 hover:bg-amber-500 hover:text-slate-950"
                  title="Chèn PDF/Ảnh vào ngay sau trang hiện tại"
                >
                  <ImagePlus className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              <p className="mb-2 text-center text-[9px] text-slate-500">
                Kéo thả để đổi vị trí trang
              </p>
              <div className="space-y-1.5">
                {pages.map((p, idx) => {
                  const count = (annotationsByPage[p.id] || []).length;
                  const isDragOver = dragOverPageIdx === idx && draggedPageIdx !== idx;
                  return (
                    <div key={p.id} className="space-y-1">
                      <div
                        draggable
                        onDragStart={(e) => {
                          setDraggedPageIdx(idx);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverPageIdx !== idx) setDragOverPageIdx(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverPageIdx === idx) setDragOverPageIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedPageIdx !== null && draggedPageIdx !== idx) {
                            reorderPage(draggedPageIdx, idx);
                          }
                          setDraggedPageIdx(null);
                          setDragOverPageIdx(null);
                        }}
                        onDragEnd={() => {
                          setDraggedPageIdx(null);
                          setDragOverPageIdx(null);
                        }}
                        className={`group rounded-lg border-2 bg-slate-900/90 p-1 transition ${
                          isDragOver
                            ? 'border-amber-400 ring-2 ring-amber-400/40 scale-[1.02]'
                            : selectedIndex === idx
                              ? 'border-violet-400 shadow-lg shadow-violet-500/20'
                              : 'border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        <div
                          onClick={() => {
                            setSelectedIndex(idx);
                            setSelectedAnnId(null);
                            setInlineEditingId(null);
                          }}
                          className="relative cursor-pointer overflow-hidden rounded bg-white"
                        >
                          <img
                            src={p.imageUrl}
                            alt={`T${idx + 1}`}
                            draggable={false}
                            className="aspect-[3/4] w-full object-contain"
                            style={{ transform: `rotate(${p.rotation}deg)` }}
                          />
                          <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <GripVertical className="h-2.5 w-2.5 text-slate-400" />
                            {idx + 1}
                          </span>
                          {count > 0 && (
                            <span className="absolute right-1 top-1 rounded-full bg-violet-500 px-1.5 text-[10px] font-bold text-white">
                              {count}
                            </span>
                          )}
                        </div>

                        {/* Mini Quick Page Controls: Move Up/Down, Rotate, Delete */}
                        <div className="mt-1 flex items-center justify-between gap-0.5 text-slate-400">
                          <button
                            onClick={() => movePage(idx, -1)}
                            disabled={idx === 0}
                            className="rounded p-0.5 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                            title="Đưa lên trước"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => movePage(idx, 1)}
                            disabled={idx === pages.length - 1}
                            className="rounded p-0.5 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                            title="Đưa xuống sau"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => rotatePage(idx)}
                            className="rounded p-0.5 hover:bg-slate-800 hover:text-amber-300"
                            title="Xoay 90°"
                          >
                            <RotateCw className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => deletePage(idx)}
                            className="rounded p-0.5 hover:bg-rose-500/20 hover:text-rose-400"
                            title={`Xóa trang ${idx + 1}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Insert-In-Between Bar (right between page idx and idx+1!) */}
                      <div className="flex items-center justify-center gap-1 py-0.5 opacity-60 transition hover:opacity-100">
                        <button
                          onClick={() => insertBlankPageAt(idx + 1)}
                          className="inline-flex items-center gap-0.5 rounded-full border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[9px] text-slate-300 hover:border-violet-400 hover:text-white"
                          title={`Chèn trang trắng vào sau trang ${idx + 1}`}
                        >
                          <Plus className="h-2.5 w-2.5" />
                          Trắng
                        </button>
                        <button
                          onClick={() => triggerInsertFilesAt(idx + 1)}
                          className="inline-flex items-center gap-0.5 rounded-full border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[9px] text-amber-300 hover:border-amber-400 hover:bg-amber-500/20"
                          title={`Chèn PDF hoặc Ảnh vào giữa (sau trang ${idx + 1})`}
                        >
                          <Plus className="h-2.5 w-2.5" />
                          PDF/Ảnh
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          )}

          {/* Center Interactive Infinite Free-Pan Canvas + Minimap + Panel Toggles */}
          <div className="flex flex-1 flex-col overflow-hidden bg-slate-950/90">
            {/* Stage Top Bar: Collapsible Panels + Page Nav + Zoom + Infinite Hand Pan + Center Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/75 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 text-slate-300">
                <button
                  onClick={() => setShowLeftRail((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 transition ${
                    showLeftRail
                      ? 'border-slate-700 bg-slate-800 text-slate-200 hover:text-white'
                      : 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                  }`}
                  title={showLeftRail ? 'Thu gọn thanh danh sách trang' : 'Mở thanh danh sách trang'}
                >
                  {showLeftRail ? (
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 hover:text-white"
                >
                  ← Trước
                </button>
                <span className="font-semibold text-white">
                  Trang {selectedIndex + 1} / {pages.length}
                </span>
                <button
                  onClick={() =>
                    setSelectedIndex((i) => Math.min(pages.length - 1, i + 1))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 hover:text-white"
                >
                  Sau →
                </button>
              </div>

              {/* Zoom, Infinite Pan, Center Reset, Minimap & Right Panel Toggle */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() =>
                    setActiveTool(activeTool === 'hand' ? 'select' : 'hand')
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition ${
                    isHandActive
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                  title="Kéo trang tự do không giới hạn (hoặc giữ phím Space / chuột giữa)"
                >
                  <Hand className="h-3.5 w-3.5" />
                  Kéo tự do
                </button>

                <button
                  onClick={() => centerAndFitView(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                  title="Đưa trang về trung tâm & Fit vừa khung nhìn"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  Về trung tâm
                </button>

                <div className="mx-0.5 h-4 w-px bg-slate-700" />

                <button
                  onClick={() =>
                    setEditorZoom((z) => Math.max(0.25, +(z - 0.2).toFixed(2)))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:text-white"
                  title="Thu nhỏ"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => centerAndFitView(true)}
                  className="min-w-[46px] rounded-lg px-1.5 py-1 text-center font-semibold text-amber-300 hover:bg-slate-800"
                  title="Đặt lại 100% Fit & về giữa"
                >
                  {Math.round(editorZoom * 100)}%
                </button>
                <button
                  onClick={() =>
                    setEditorZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:text-white"
                  title="Phóng to (hoặc Ctrl + Cuộn chuột)"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => centerAndFitView(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-slate-300 hover:text-white"
                  title="Fit vừa màn hình"
                >
                  <Scan className="h-3.5 w-3.5" />
                  Fit
                </button>

                <button
                  onClick={() => setShowMinimap((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 transition ${
                    showMinimap
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                  title="Hiện / Ẩn bản đồ thu nhỏ (Minimap)"
                >
                  <MapIcon className="h-3.5 w-3.5" />
                </button>

                <button
                  onClick={() => setShowRightPanel((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 transition ${
                    showRightPanel
                      ? 'border-slate-700 bg-slate-800 text-slate-200 hover:text-white'
                      : 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                  }`}
                  title={showRightPanel ? 'Thu gọn thanh công cụ phải' : 'Mở thanh công cụ phải'}
                >
                  {showRightPanel ? (
                    <PanelRightClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Infinite Free-Pan Canvas Viewport (No Scrollbar Clipping!) */}
            <div
              ref={viewportScrollRef}
              onPointerDown={handleViewportPointerDown}
              onPointerMove={handleViewportPointerMove}
              onPointerUp={handleViewportPointerUp}
              onPointerCancel={handleViewportPointerUp}
              onWheel={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  setEditorZoom((z) =>
                    Math.max(
                      0.25,
                      Math.min(4, +(z + (e.deltaY < 0 ? 0.15 : -0.15)).toFixed(2))
                    )
                  );
                } else {
                  setPanOffset((prev) => ({
                    x: prev.x - (e.shiftKey ? e.deltaY : e.deltaX),
                    y: prev.y - (e.shiftKey ? 0 : e.deltaY),
                  }));
                }
              }}
              className="relative flex-1 overflow-hidden select-none"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
                cursor: isHandActive
                  ? isPanDragging
                    ? 'grabbing'
                    : 'grab'
                  : 'default',
              }}
            >
              <div
                ref={stageRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerLeave={() => setHoverPos(null)}
                className="absolute left-1/2 top-1/2 select-none overflow-hidden rounded-lg bg-white shadow-2xl ring-1 ring-white/15"
                style={{
                  width: `${stageDisplayW}px`,
                  height: `${stageDisplayH}px`,
                  transform: `translate3d(calc(-50% + ${panOffset.x}px), calc(-50% + ${panOffset.y}px), 0)`,
                  cursor: isHandActive
                    ? isPanDragging
                      ? 'grabbing'
                      : 'grab'
                    : activeTool === 'text'
                      ? 'text'
                      : activeTool === 'mosaic'
                        ? 'none'
                        : activeTool === 'select' || activeTool === 'edit-pdf-text'
                          ? 'default'
                          : 'crosshair',
                }}
              >
                {/* Live HTML5 Canvas filling dynamic Fit*Zoom stage cleanly */}
                <canvas
                  ref={liveCanvasRef}
                  className="block h-full w-full"
                />

              {/* Circular Mosaic Live Brush Cursor Ring */}
              {activeTool === 'mosaic' && hoverPos && (
                <div
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-400 bg-amber-400/10 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
                  style={{
                    left: `${hoverPos.x * 100}%`,
                    top: `${hoverPos.y * 100}%`,
                    width: `${(mosaicBrushRadius / 1000) * 200}%`,
                    aspectRatio: '1 / 1',
                  }}
                />
              )}

              {/* Clickable Native PDF Text Blocks Overlay (when in 'edit-pdf-text' mode) */}
              {activeTool === 'edit-pdf-text' &&
                detectedBlocks.map((tb) => (
                  <button
                    key={tb.id}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => handleStartEditPdfTextBlock(tb)}
                    title={`Nhấp để sửa trực tiếp: "${tb.text}"`}
                    className="absolute rounded border border-dashed border-indigo-500/80 bg-indigo-500/12 transition hover:border-amber-400 hover:bg-amber-400/25"
                    style={{
                      left: `${tb.x * 100}%`,
                      top: `${tb.y * 100}%`,
                      width: `${tb.w * 100}%`,
                      height: `${tb.h * 100}%`,
                    }}
                  />
                ))}

              {/* Interactive Draggable & Resizable Text / PDF-Replace Boxes */}
              {interactiveTextBoxes.map((ann) => {
                const isSelected = ann.id === selectedAnnId;
                const isEditing = ann.id === inlineEditingId;
                const stageH = stageRef.current?.clientHeight || 560;
                const displayFontPx = Math.max(
                  10,
                  ((ann.fontSize || 24) / 1000) * stageH
                );

                return (
                  <div
                    key={ann.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedAnnId(ann.id);
                      if (isEditing) return;
                      dragBoxRef.current = {
                        mode: 'move',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x ?? 0.1,
                        origY: ann.y ?? 0.1,
                        origW: ann.w ?? 0.3,
                        origH: ann.h ?? 0.08,
                        origFontSize: ann.fontSize ?? 24,
                      };
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setSelectedAnnId(ann.id);
                      setInlineEditingId(ann.id);
                    }}
                    className={`absolute rounded transition-shadow ${
                      isSelected
                        ? 'ring-2 ring-cyan-400 shadow-lg'
                        : 'hover:ring-1 hover:ring-cyan-400/60'
                    }`}
                    style={{
                      left: `${(ann.x ?? 0.1) * 100}%`,
                      top: `${(ann.y ?? 0.1) * 100}%`,
                      width: `${(ann.w ?? 0.34) * 100}%`,
                      minHeight: `${(ann.h ?? 0.06) * 100}%`,
                      cursor: isEditing ? 'text' : 'move',
                      backgroundColor:
                        ann.type === 'text' && ann.bgColor && (ann.bgOpacity ?? 0) > 0
                          ? hexToRgba(ann.bgColor, ann.bgOpacity ?? 0.85)
                          : 'transparent',
                    }}
                  >
                    {isEditing ? (
                      <textarea
                        value={ann.text || ''}
                        onChange={(e) =>
                          updateSelectedAnnotation({ text: e.target.value })
                        }
                        onBlur={() => setInlineEditingId(null)}
                        autoFocus
                        className="h-full w-full resize-none bg-transparent p-0.5 leading-tight outline-none"
                        style={{
                          color: ann.color,
                          opacity: ann.opacity ?? 1,
                          fontSize: `${displayFontPx}px`,
                          fontWeight: ann.bold ? 700 : 500,
                          fontStyle: ann.italic ? 'italic' : 'normal',
                        }}
                      />
                    ) : (
                      <div
                        className="h-full w-full whitespace-pre-wrap break-words p-0.5 leading-tight"
                        style={{
                          color: ann.color,
                          opacity: ann.opacity ?? 1,
                          fontSize: `${displayFontPx}px`,
                          fontWeight: ann.bold ? 700 : 500,
                          fontStyle: ann.italic ? 'italic' : 'normal',
                        }}
                      >
                        {ann.text}
                      </div>
                    )}

                    {/* Corner Resize Handle (Co kéo phóng to / thu nhỏ chữ!) */}
                    {isSelected && (
                      <>
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            dragBoxRef.current = {
                              mode: 'resize',
                              annId: ann.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origX: ann.x ?? 0.1,
                              origY: ann.y ?? 0.1,
                              origW: ann.w ?? 0.34,
                              origH: ann.h ?? 0.08,
                              origFontSize: ann.fontSize ?? 24,
                            };
                          }}
                          title="Kéo góc để phóng to / thu nhỏ khung & cỡ chữ"
                          className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-cyan-400 shadow"
                        />
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={deleteSelectedAnnotation}
                          title="Xóa khung chữ"
                          className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white shadow hover:bg-rose-400"
                        >
                          ×
                        </button>
                      </>
                    )}
                  </div>
                );
              })}

              {/* Live Watermark Preview */}
              {watermark.enabled && watermark.text.trim() && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                  <span
                    className="whitespace-nowrap font-bold"
                    style={{
                      color: watermark.color,
                      opacity: watermark.opacity,
                      fontSize: `${Math.max(18, watermark.fontSize * 0.55)}px`,
                      transform: `rotate(${watermark.angle}deg)`,
                    }}
                  >
                    {watermark.text}
                  </span>
                </div>
              )}

              {/* Live Page Number Preview */}
              {pageNumbers.enabled && (
                <div
                  className={`pointer-events-none absolute px-4 text-xs font-semibold text-slate-700 ${
                    pageNumbers.position === 'bottom-center'
                      ? 'bottom-2 left-1/2 -translate-x-1/2'
                      : pageNumbers.position === 'bottom-right'
                        ? 'bottom-2 right-2'
                        : 'right-2 top-2'
                  }`}
                >
                  {pageNumbers.format === 'simple'
                    ? `${selectedIndex + 1}`
                    : pageNumbers.format === 'ofTotal'
                      ? `${selectedIndex + 1} / ${pages.length}`
                      : `Trang ${selectedIndex + 1} / ${pages.length}`}
                </div>
              )}
              </div>

              {/* Floating Interactive Minimap + Quick Center Reset */}
              {showMinimap && (() => {
                const miniMaxW = 148;
                const miniMaxH = 104;
                const ratio = pageNatW / Math.max(1, pageNatH);
                const miniW =
                  ratio >= miniMaxW / miniMaxH
                    ? miniMaxW
                    : Math.round(miniMaxH * ratio);
                const miniH =
                  ratio >= miniMaxW / miniMaxH
                    ? Math.round(miniMaxW / ratio)
                    : miniMaxH;
                const visFracW = Math.min(1, viewportSize.w / Math.max(1, stageDisplayW));
                const visFracH = Math.min(1, viewportSize.h / Math.max(1, stageDisplayH));
                const centerFracX = 0.5 - panOffset.x / Math.max(1, stageDisplayW);
                const centerFracY = 0.5 - panOffset.y / Math.max(1, stageDisplayH);
                const boxLeft = Math.max(
                  0,
                  Math.min(1 - visFracW, centerFracX - visFracW / 2)
                );
                const boxTop = Math.max(
                  0,
                  Math.min(1 - visFracH, centerFracY - visFracH / 2)
                );

                return (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute bottom-3 right-3 z-20 rounded-xl border border-slate-700/90 bg-slate-900/92 p-2 shadow-2xl backdrop-blur-md"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-slate-300">
                        Bản đồ ({Math.round(editorZoom * 100)}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => centerAndFitView(true)}
                        className="inline-flex items-center gap-0.5 rounded bg-cyan-500/20 px-1.5 py-0.5 font-semibold text-cyan-300 hover:bg-cyan-500/35"
                        title="Về trung tâm"
                      >
                        <Crosshair className="h-2.5 w-2.5" />
                        Giữa
                      </button>
                    </div>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        minimapDraggingRef.current = true;
                        handleMinimapJump(e);
                      }}
                      onPointerMove={(e) => {
                        if (!minimapDraggingRef.current) return;
                        e.stopPropagation();
                        handleMinimapJump(e);
                      }}
                      onPointerUp={() => {
                        minimapDraggingRef.current = false;
                      }}
                      className="relative cursor-crosshair overflow-hidden rounded border border-slate-600 bg-white"
                      style={{ width: `${miniW}px`, height: `${miniH}px` }}
                      title="Nhấp hoặc kéo trên bản đồ để di chuyển nhanh"
                    >
                      <img
                        src={currentPage.imageUrl}
                        alt="Minimap"
                        draggable={false}
                        className="h-full w-full object-contain"
                        style={{ transform: `rotate(${currentPage.rotation}deg)` }}
                      />
                      <div
                        className="pointer-events-none absolute rounded-sm border-2 border-amber-400 bg-amber-400/20 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
                        style={{
                          left: `${boxLeft * 100}%`,
                          top: `${boxTop * 100}%`,
                          width: `${visFracW * 100}%`,
                          height: `${visFracH * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Right Tools & Live Inspector Panel (Collapsible!) */}
          {showRightPanel && (
          <div className="w-80 shrink-0 overflow-y-auto border-l border-slate-800 bg-slate-900/95 p-4 text-xs">
            <p className="font-bold uppercase tracking-wider text-violet-300">
              Bộ công cụ chỉnh sửa PDF
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'select', label: 'Chọn / Co kéo', icon: MousePointer2 },
                  { id: 'hand', label: 'Kéo ấn phẩm', icon: Hand },
                  { id: 'edit-pdf-text', label: 'Sửa chữ PDF', icon: FileText },
                  { id: 'text', label: 'Chèn chữ mới', icon: Type },
                  { id: 'mosaic', label: 'Che mặt Mosaic', icon: Grid2x2 },
                  { id: 'pen', label: 'Bút ký tên', icon: PenTool },
                  { id: 'highlight', label: 'Đánh dấu sáng', icon: Highlighter },
                  { id: 'rect', label: 'Vẽ khung', icon: Square },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTool(t.id)}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                      activeTool === t.id
                        ? 'border-violet-400 bg-violet-500/20 font-semibold text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate text-[11px]">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Context Panel: Rectangle Line <-> Fill & Opacity */}
            {activeTool === 'rect' && (
              <div className="mt-3 space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                <p className="font-semibold text-emerald-300">
                  Tùy chỉnh Vẽ Khung (Line / Fill)
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => setRectFilled(false)}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                      !rectFilled
                        ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    Viền (Line)
                  </button>
                  <button
                    onClick={() => setRectFilled(true)}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                      rectFilled
                        ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    Tô đặc (Fill)
                  </button>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-slate-300">
                    <span>Độ mờ (Opacity)</span>
                    <span className="font-bold text-emerald-300">
                      {Math.round(rectOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={rectOpacity}
                    onChange={(e) => setRectOpacity(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>
            )}

            {/* Context Panel: Edit Native PDF Text */}
            {activeTool === 'edit-pdf-text' && (
              <div className="mt-3 space-y-2 rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3">
                <p className="font-semibold text-indigo-200">
                  Sửa trực tiếp chữ có sẵn trên PDF ({detectedBlocks.length} khối chữ)
                </p>
                <p className="text-[11px] text-slate-300">
                  Nhấp vào bất kỳ ô nét đứt màu tím nào trên trang để sửa lại nội dung — hệ
                  thống tự lấy đúng màu nền & màu chữ gốc để đè khít.
                </p>
                <button
                  onClick={handleRunOcrOnCurrentPage}
                  disabled={Boolean(progress)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-2 text-[11px] font-bold text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  <ScanText className="h-3.5 w-3.5" />
                  Quét OCR nhận diện chữ trên trang ảnh
                </button>
              </div>
            )}

            {/* Context Panel: Circular Mosaic Pixelation Brush */}
            {activeTool === 'mosaic' && (
              <div className="mt-3 space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="font-semibold text-amber-300">
                  Bút Che Mặt / Che Mờ Mosaic Bố Cục Tròn
                </p>
                <div>
                  <div className="mb-1 flex justify-between text-slate-300">
                    <span>Kích cỡ vòng tròn bút</span>
                    <span className="font-bold text-amber-300">{mosaicBrushRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={140}
                    step={2}
                    value={mosaicBrushRadius}
                    onChange={(e) => setMosaicBrushRadius(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-slate-300">
                    <span>Kích thước từng ô vuông mờ</span>
                    <span className="font-bold text-amber-300">{mosaicTileSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={28}
                    step={1}
                    value={mosaicTileSize}
                    onChange={(e) => setMosaicTileSize(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
                <p className="text-[10px] text-slate-400">
                  Tự động lấy mẫu pixel thật tạo cụm ô vuông xếp thành hình tròn giúp che mặt
                  & thông tin nhạy cảm tự nhiên.
                </p>
              </div>
            )}

            {/* Context Panel: Selected Text Box Inspector (Move / Resize / Color / Opacity / BG) */}
            {selectedAnnotation &&
              (selectedAnnotation.type === 'text' ||
                selectedAnnotation.type === 'text-replace') && (
                <div className="mt-3 space-y-3 rounded-xl border border-cyan-500/40 bg-cyan-950/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-cyan-300">
                      Tùy chỉnh khung chữ đang chọn
                    </span>
                    <button
                      onClick={deleteSelectedAnnotation}
                      className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/40"
                    >
                      Xóa chữ
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={selectedAnnotation.text || ''}
                    onChange={(e) =>
                      updateSelectedAnnotation({ text: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white outline-none focus:border-cyan-400"
                  />

                  {/* Font size & Bold/Italic */}
                  <div>
                    <div className="mb-1 flex justify-between text-slate-300">
                      <span>Cỡ chữ (hoặc kéo góc xanh)</span>
                      <span className="font-bold text-cyan-300">
                        {selectedAnnotation.fontSize || 24}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={selectedAnnotation.fontSize || 24}
                      onChange={(e) =>
                        updateSelectedAnnotation({ fontSize: Number(e.target.value) })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>

                  {/* Opacity (Làm trong suốt chữ!) */}
                  <div>
                    <div className="mb-1 flex justify-between text-slate-300">
                      <span>Độ trong suốt chữ (Opacity)</span>
                      <span className="font-bold text-cyan-300">
                        {Math.round((selectedAnnotation.opacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedAnnotation.opacity ?? 1}
                      onChange={(e) =>
                        updateSelectedAnnotation({ opacity: Number(e.target.value) })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>

                  {/* Text color picker + presets + Bold/Italic */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={selectedAnnotation.color}
                        onChange={(e) =>
                          updateSelectedAnnotation({ color: e.target.value })
                        }
                        className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-transparent"
                        title="Chọn màu chữ bất kỳ"
                      />
                      {['#ef4444', '#2563eb', '#059669', '#0f172a', '#ffffff', '#f59e0b'].map(
                        (c) => (
                          <button
                            key={c}
                            onClick={() => updateSelectedAnnotation({ color: c })}
                            className="h-4 w-4 rounded-full border border-slate-500"
                            style={{ backgroundColor: c }}
                          />
                        )
                      )}
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() =>
                          updateSelectedAnnotation({ bold: !selectedAnnotation.bold })
                        }
                        className={`rounded p-1 ${
                          selectedAnnotation.bold
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                        title="In đậm"
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          updateSelectedAnnotation({
                            italic: !selectedAnnotation.italic,
                          })
                        }
                        className={`rounded p-1 ${
                          selectedAnnotation.italic
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                        title="In nghiêng"
                      >
                        <Italic className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Optional Box Background Color & Opacity */}
                  <div className="border-t border-slate-800 pt-2">
                    <div className="mb-1 flex items-center justify-between text-slate-400">
                      <span>Màu nền hộp chữ</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={selectedAnnotation.bgColor || '#ffffff'}
                          onChange={(e) =>
                            updateSelectedAnnotation({
                              bgColor: e.target.value,
                              bgOpacity:
                                (selectedAnnotation.bgOpacity ?? 0) === 0
                                  ? 0.85
                                  : selectedAnnotation.bgOpacity,
                            })
                          }
                          className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-transparent"
                        />
                        <span>
                          {Math.round((selectedAnnotation.bgOpacity ?? 0) * 100)}%
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedAnnotation.bgOpacity ?? 0}
                      onChange={(e) =>
                        updateSelectedAnnotation({
                          bgOpacity: Number(e.target.value),
                          bgColor: selectedAnnotation.bgColor || '#ffffff',
                        })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>
                </div>
              )}

            {/* New Text Defaults when in 'text' tool */}
            {activeTool === 'text' && (
              <div className="mt-3 space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <label className="block font-semibold text-slate-300">
                  Nội dung chữ mới (Nhấp lên trang để dán)
                </label>
                <input
                  type="text"
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white outline-none focus:border-violet-400"
                />
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Cỡ chữ: {fontSize}</span>
                  <input
                    type="range"
                    min={12}
                    max={80}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="w-32 accent-violet-500"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    Độ rõ chữ: {Math.round(textOpacity * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={textOpacity}
                    onChange={(e) => setTextOpacity(Number(e.target.value))}
                    className="w-32 accent-violet-500"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    Nền hộp ({Math.round(textBgOpacity * 100)}%)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={textBgColor}
                      onChange={(e) => setTextBgColor(e.target.value)}
                      className="h-5 w-6 rounded border border-slate-700 bg-transparent"
                    />
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={textBgOpacity}
                      onChange={(e) => setTextBgOpacity(Number(e.target.value))}
                      className="w-24 accent-violet-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Common Stroke Color + Width + Undo/Clear */}
            <div className="mt-3 space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Màu mực / chữ</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={strokeColor}
                    onChange={(e) => setStrokeColor(e.target.value)}
                    className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-transparent"
                  />
                  {['#ef4444', '#2563eb', '#059669', '#0f172a', '#d97706'].map((c) => (
                    <button
                      key={c}
                      onClick={() => setStrokeColor(c)}
                      className={`h-4 w-4 rounded-full border-2 ${
                        strokeColor === c ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Độ dày nét: {strokeWidth}</span>
                <input
                  type="range"
                  min={2}
                  max={16}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-32 accent-violet-500"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={undoLastAnnotation}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-slate-200 hover:bg-slate-700"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Hoàn tác
                </button>
                <button
                  onClick={clearPageAnnotations}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-rose-300 hover:bg-rose-500/20"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Xóa trang
                </button>
              </div>
            </div>

            {/* Batch Watermark */}
            <div className="mt-4 space-y-2 border-t border-slate-800 pt-3">
              <label className="flex cursor-pointer items-center justify-between font-bold text-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  <Stamp className="h-4 w-4 text-amber-400" />
                  Đóng dấu bản quyền (Watermark)
                </span>
                <input
                  type="checkbox"
                  checked={watermark.enabled}
                  onChange={(e) =>
                    setWatermark({ ...watermark, enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              {watermark.enabled && (
                <div className="space-y-2 rounded-xl bg-slate-950/70 p-2.5">
                  <input
                    type="text"
                    value={watermark.text}
                    onChange={(e) =>
                      setWatermark({ ...watermark, text: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
                  />
                  <div className="flex justify-between text-slate-400">
                    <span>Độ mờ: {Math.round(watermark.opacity * 100)}%</span>
                    <input
                      type="range"
                      min={0.08}
                      max={0.6}
                      step={0.04}
                      value={watermark.opacity}
                      onChange={(e) =>
                        setWatermark({ ...watermark, opacity: Number(e.target.value) })
                      }
                      className="w-28 accent-amber-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Batch Page Numbers */}
            <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
              <label className="flex cursor-pointer items-center justify-between font-bold text-slate-200">
                <span>Đánh số trang tự động</span>
                <input
                  type="checkbox"
                  checked={pageNumbers.enabled}
                  onChange={(e) =>
                    setPageNumbers({ ...pageNumbers, enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              {pageNumbers.enabled && (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-950/70 p-2">
                  <select
                    value={pageNumbers.format}
                    onChange={(e) =>
                      setPageNumbers({
                        ...pageNumbers,
                        format: e.target.value as PageNumberConfig['format'],
                      })
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                  >
                    <option value="vietnamese">Trang 1 / N</option>
                    <option value="ofTotal">1 / N</option>
                    <option value="simple">Chỉ số (1)</option>
                  </select>
                  <select
                    value={pageNumbers.position}
                    onChange={(e) =>
                      setPageNumbers({
                        ...pageNumbers,
                        position: e.target.value as PageNumberConfig['position'],
                      })
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                  >
                    <option value="bottom-center">Dưới giữa</option>
                    <option value="bottom-right">Dưới phải</option>
                    <option value="top-right">Trên phải</option>
                  </select>
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: FULL PAGE ORGANIZER — DRAG & DROP REORDER, INSERT BETWEEN, MULTI-DELETE & SPLIT */}
      {subTab === 'organize' && (
        <div className="flex-1 overflow-y-auto p-5 lg:p-6">
          <div className="mx-auto max-w-6xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => triggerInsertFilesAt(pages.length)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-500 px-3.5 py-2 font-semibold text-white transition hover:bg-violet-400"
                >
                  <Upload className="h-4 w-4" />
                  Ghép thêm PDF / Ảnh (cuối sách)
                </button>

                <button
                  onClick={() => insertBlankPageAt(selectedIndex + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 font-semibold text-slate-200 hover:border-violet-400"
                >
                  <FilePlus2 className="h-4 w-4 text-amber-400" />
                  Chèn trang trắng sau Trang {selectedIndex + 1}
                </button>

                {checkedPageIds.size > 0 && (
                  <button
                    onClick={deleteCheckedPages}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 py-2 font-bold text-white transition hover:bg-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                    Xóa {checkedPageIds.size} trang đã chọn
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-400">Tách dải trang:</span>
                <input
                  type="text"
                  value={splitRange}
                  onChange={(e) => setSplitRange(e.target.value)}
                  placeholder="VD: 1-3, 5"
                  className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 outline-none focus:border-violet-400"
                />
                <button
                  onClick={handleSplitExport}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  Xuất PDF tách
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-400">
              Mẹo: <strong className="text-amber-300">Kéo thả trực tiếp bất kỳ thẻ trang nào</strong> để
              đổi vị trí • Dùng nút <strong className="text-white">+ Trắng / + PDF·Ảnh</strong> ngay
              dưới mỗi trang để chèn vào đúng giữa sách • Tích ô góc phải để xóa nhiều trang cùng lúc.
            </p>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {pages.map((p, idx) => {
                const isChecked = checkedPageIds.has(p.id);
                const isDragOver = dragOverPageIdx === idx && draggedPageIdx !== idx;
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedPageIdx(idx);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverPageIdx !== idx) setDragOverPageIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverPageIdx === idx) setDragOverPageIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedPageIdx !== null && draggedPageIdx !== idx) {
                        reorderPage(draggedPageIdx, idx);
                      }
                      setDraggedPageIdx(null);
                      setDragOverPageIdx(null);
                    }}
                    onDragEnd={() => {
                      setDraggedPageIdx(null);
                      setDragOverPageIdx(null);
                    }}
                    className={`group flex flex-col overflow-hidden rounded-2xl border bg-slate-900/85 transition ${
                      isDragOver
                        ? 'scale-[1.03] border-amber-400 ring-2 ring-amber-400/50'
                        : isChecked
                          ? 'border-rose-400 ring-2 ring-rose-500/30'
                          : selectedIndex === idx
                            ? 'border-violet-400 ring-2 ring-violet-500/25'
                            : 'border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div
                      onClick={() => {
                        setSelectedIndex(idx);
                        setSubTab('annotate');
                      }}
                      className="relative aspect-[3/4] cursor-pointer overflow-hidden bg-white p-1"
                      title="Nhấp để sửa nội dung trang này — Kéo để đổi vị trí"
                    >
                      <img
                        src={p.imageUrl}
                        alt={`Trang ${idx + 1}`}
                        draggable={false}
                        className="h-full w-full object-contain transition-transform"
                        style={{ transform: `rotate(${p.rotation}deg)` }}
                      />
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-slate-950/85 px-2 py-0.5 text-[11px] font-bold text-white">
                        <GripVertical className="h-3 w-3 text-slate-400" />
                        Trang {idx + 1}
                      </span>

                      {/* Multi-select checkbox for batch delete */}
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-2 top-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-slate-950/75"
                        title="Chọn trang này để xóa hàng loạt"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            setCheckedPageIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(p.id);
                              else next.delete(p.id);
                              return next;
                            });
                          }}
                          className="h-3.5 w-3.5 accent-rose-500"
                        />
                      </label>
                    </div>

                    {/* Row 1: Reorder, Rotate, Duplicate, Delete */}
                    <div className="flex items-center justify-between gap-1 border-t border-slate-800 px-2 py-1.5 text-slate-400">
                      <button
                        onClick={() => movePage(idx, -1)}
                        disabled={idx === 0}
                        className="rounded p-1 hover:bg-slate-800 hover:text-white disabled:opacity-30"
                        title="Di chuyển lên trước"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => movePage(idx, 1)}
                        disabled={idx === pages.length - 1}
                        className="rounded p-1 hover:bg-slate-800 hover:text-white disabled:opacity-30"
                        title="Di chuyển ra sau"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => rotatePage(idx)}
                        className="rounded p-1 hover:bg-slate-800 hover:text-amber-300"
                        title="Xoay 90°"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => duplicatePage(idx)}
                        className="rounded p-1 hover:bg-slate-800 hover:text-cyan-300"
                        title="Nhân bản trang"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => deletePage(idx)}
                        className="rounded p-1 hover:bg-rose-500/20 hover:text-rose-400"
                        title={`Xóa trang ${idx + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Row 2: Insert Blank or PDF/Image RIGHT AFTER this page */}
                    <div className="grid grid-cols-2 gap-1 border-t border-slate-800/80 bg-slate-950/60 p-1.5 text-[10px]">
                      <button
                        onClick={() => insertBlankPageAt(idx + 1)}
                        className="inline-flex items-center justify-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 py-1 font-medium text-slate-300 transition hover:border-violet-400 hover:text-white"
                        title={`Chèn trang trắng vào giữa (sau Trang ${idx + 1})`}
                      >
                        <Plus className="h-3 w-3 text-violet-400" />
                        Chèn trắng
                      </button>
                      <button
                        onClick={() => triggerInsertFilesAt(idx + 1)}
                        className="inline-flex items-center justify-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 py-1 font-medium text-amber-300 transition hover:border-amber-400 hover:bg-amber-500/15"
                        title={`Chèn PDF hoặc Ảnh vào giữa (sau Trang ${idx + 1})`}
                      >
                        <Plus className="h-3 w-3" />
                        PDF / Ảnh
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
