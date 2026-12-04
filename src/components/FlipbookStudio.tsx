import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageFlip } from 'page-flip';
import {
  BookOpen,
  BookCopy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Columns2,
  Download,
  FileCode2,
  FolderArchive,
  Grid,
  Layers3,
  Maximize,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Scan,
  ScrollText,
  Search,
  Settings2,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
  Clock,
} from 'lucide-react';
import type {
  BookDocument,
  DeskTheme,
  FitMode,
  FlipbookSettings,
  FlipbookStyle,
  HistoryEntryMeta,
  ReadMode,
} from '../types';
import { playPageFlipSound } from '../lib/soundEngine';
import {
  exportFlipbookWebZip,
  exportStandaloneFlipbookHtml,
} from '../lib/flipbookExporter';
import { formatBytes } from '../lib/pdfEngine';
import type { QuotaFeatureKey } from '../lib/authStore';

interface FlipbookStudioProps {
  doc: BookDocument | null;
  settings: FlipbookSettings;
  onSettingsChange: (next: FlipbookSettings) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  isLoading: boolean;
  jumpToPageRequest?: { index: number; nonce: number } | null;
  recentHistory?: HistoryEntryMeta[];
  onQuickOpenHistory?: (id: string) => void;
  onCheckQuota?: (feature: QuotaFeatureKey) => boolean;
}

const DESK_CLASSES: Record<DeskTheme, string> = {
  dark: 'book-desk-dark text-slate-100',
  warm: 'book-desk-warm text-amber-50',
  light: 'book-desk-light text-slate-900',
  emerald: 'book-desk-emerald text-emerald-50',
};

export const FLIPBOOK_STYLES: Array<{
  id: FlipbookStyle;
  label: string;
  short: string;
  desc: string;
}> = [
  {
    id: 'book-hard',
    label: 'Sách gáy cứng (2 trang)',
    short: 'Sách 2 trang',
    desc: 'Mở 2 trang đối xứng, bìa trước & bìa sau cứng như sách in',
  },
  {
    id: 'magazine-soft',
    label: 'Tạp chí / Hồ sơ (2 trang mở ngay)',
    short: 'Tạp chí 2 trang',
    desc: 'Mở phẳng 2 trang liên tục ngay từ trang 1–2, lý tưởng cho HSNL',
  },
  {
    id: 'single-flip',
    label: 'Lật từng tờ đơn (1 trang)',
    short: 'Lật 1 tờ',
    desc: 'Hiển thị 1 tờ lớn gọn gàng cho slide PPTX hoặc màn hình nhỏ',
  },
  {
    id: 'cards-3d',
    label: 'Trình chiếu 3D CoverFlow',
    short: '3D CoverFlow',
    desc: 'Hiệu ứng thẻ 3D xoay chiều hiện đại cho slide & portfolio',
  },
];

export const FlipbookStudio: React.FC<FlipbookStudioProps> = ({
  doc,
  settings,
  onSettingsChange,
  onUploadFiles,
  onLoadSample,
  isLoading,
  jumpToPageRequest,
  recentHistory = [],
  onQuickOpenHistory,
  onCheckQuota,
}) => {
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const bookHostRef = useRef<HTMLDivElement>(null);
  const pageFlipRef = useRef<PageFlip | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentPage, setCurrentPage] = useState(0);
  const [readMode, setReadMode] = useState<ReadMode>('flipbook');
  const [zoom, setZoom] = useState(1);
  const [stageSize, setStageSize] = useState({ w: 1080, h: 640 });
  const [showThumbs, setShowThumbs] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);

  // Export modal state
  const [exportTitle, setExportTitle] = useState('');
  const [exportAuthor, setExportAuthor] = useState('');
  const [exportQuality, setExportQuality] = useState(0.82);
  const [exportMaxWidth, setExportMaxWidth] = useState(1400);
  const [exportPageIds, setExportPageIds] = useState<string[]>([]);
  const [exportProgress, setExportProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [exportDoneMessage, setExportDoneMessage] = useState<string | null>(null);

  // Smooth interactive 3D CoverFlow drag-to-slide state
  const [cfDragRatio, setCfDragRatio] = useState(0);
  const [cfIsDragging, setCfIsDragging] = useState(false);
  const cfDragRef = useRef<{ startX: number; deltaX: number; startTime: number } | null>(
    null
  );

  useEffect(() => {
    if (doc) {
      setCurrentPage(0);
      setExportTitle(doc.title);
      setExportAuthor(doc.author || 'FlipBook Studio Pro');
      setExportPageIds(doc.pages.map((p) => p.id));
    }
  }, [doc?.id, doc?.pages]);

  // Track stage container resize cleanly so Fit-to-Screen always matches viewport
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const nextW = Math.max(360, el.clientWidth);
      const nextH = Math.max(320, el.clientHeight);
      setStageSize((prev) =>
        Math.abs(prev.w - nextW) > 10 || Math.abs(prev.h - nextH) > 10
          ? { w: nextW, h: nextH }
          : prev
      );
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc?.id]);

  useEffect(() => {
    if (!jumpToPageRequest || !doc) return;
    const clamped = Math.max(0, Math.min(doc.pages.length - 1, jumpToPageRequest.index));
    setCurrentPage(clamped);
    const timer = window.setTimeout(() => {
      if (readMode === 'flipbook' && pageFlipRef.current) {
        pageFlipRef.current.flip(clamped);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [jumpToPageRequest?.nonce]);

  // Effective spread & cover flags derived from style + mobile portrait auto-adaptation
  const isMobilePortraitStage = stageSize.w < 680 && stageSize.h > stageSize.w;
  const isDoubleSpread =
    !isMobilePortraitStage &&
    (settings.style === 'book-hard' || settings.style === 'magazine-soft');
  const effectiveShowCover =
    settings.style === 'book-hard' ? settings.showCover : false;

  // Compute exact page box dimensions honoring FitMode (fit-screen / fit-width / fit-height / actual)
  const bookGeometry = useMemo(() => {
    const firstPage = doc?.pages[0];
    const ratio = firstPage ? firstPage.width / firstPage.height : 0.707;
    const padX = stageSize.w < 680 ? 28 : 116;
    const padY = stageSize.h < 480 ? 18 : 68;
    const availW = Math.max(180, stageSize.w - padX);
    const availH = Math.max(160, stageSize.h - padY);
    const spreadMultiplier = isDoubleSpread ? 2 : 1;

    let pageH: number;
    let pageW: number;

    if (settings.fitMode === 'fit-width') {
      pageW = Math.floor(availW / spreadMultiplier);
      pageH = Math.round(pageW / ratio);
    } else if (settings.fitMode === 'fit-height') {
      pageH = Math.floor(availH);
      pageW = Math.round(pageH * ratio);
    } else if (settings.fitMode === 'actual') {
      pageW = Math.min(900, Math.round((firstPage?.width || 840) * 0.75));
      pageH = Math.round(pageW / ratio);
    } else {
      pageH = Math.floor(availH);
      pageW = Math.round(pageH * ratio);
      if (pageW * spreadMultiplier > availW) {
        pageW = Math.max(120, Math.floor(availW / spreadMultiplier));
        pageH = Math.round(pageW / ratio);
      }
    }

    return {
      pageW: Math.max(120, pageW),
      pageH: Math.max(140, pageH),
      ratio,
    };
  }, [doc?.pages, stageSize, isDoubleSpread, settings.fitMode]);

  // Search matching pages
  const searchMatches = useMemo(() => {
    if (!doc || !searchQuery.trim()) return [];
    const q = searchQuery.trim().toLowerCase();
    return doc.pages
      .map((p, idx) => ({
        index: idx,
        pageNumber: p.pageNumber,
        snippet: p.text,
      }))
      .filter((item) => item.snippet.toLowerCase().includes(q));
  }, [doc, searchQuery]);

  // Keep fresh sound ref so toggling sound doesn't rebuild PageFlip
  const soundEnabledRef = useRef(settings.soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = settings.soundEnabled;
  }, [settings.soundEnabled]);

  // Imperatively mount StPageFlip for book-hard, magazine-soft, and single-flip modes
  useEffect(() => {
    if (
      !doc ||
      readMode !== 'flipbook' ||
      settings.style === 'cards-3d' ||
      !bookHostRef.current
    ) {
      return;
    }

    const host = bookHostRef.current;
    host.innerHTML = '';

    const { pageW, pageH } = bookGeometry;

    const wrapper = document.createElement('div');
    wrapper.className = 'flipbook-root';
    host.appendChild(wrapper);

    const pageNodes: HTMLElement[] = doc.pages.map((p, idx) => {
      const div = document.createElement('div');
      const isHard =
        effectiveShowCover && (idx === 0 || idx === doc.pages.length - 1);
      div.className = `flip-page${isHard ? ' hard-cover' : ''}`;
      div.dataset.density = isHard ? 'hard' : 'soft';
      div.style.width = `${pageW}px`;
      div.style.height = `${pageH}px`;
      div.style.position = 'relative';

      const img = document.createElement('img');
      img.src = p.imageUrl;
      img.alt = `Trang ${p.pageNumber}`;
      img.draggable = false;
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = 'contain';
      img.style.display = 'block';
      img.style.transform = p.rotation ? `rotate(${p.rotation}deg)` : '';
      div.appendChild(img);

      if (settings.showPageNumbers) {
        const badge = document.createElement('span');
        badge.textContent = `${p.pageNumber}`;
        badge.style.position = 'absolute';
        badge.style.bottom = '8px';
        badge.style.right = '10px';
        badge.style.background = 'rgba(15, 23, 42, 0.58)';
        badge.style.color = '#fff';
        badge.style.fontSize = '11px';
        badge.style.padding = '2px 7px';
        badge.style.borderRadius = '999px';
        badge.style.pointerEvents = 'none';
        div.appendChild(badge);
      }

      wrapper.appendChild(div);
      return div;
    });

    const pf = new PageFlip(wrapper, {
      width: pageW,
      height: pageH,
      size: 'fixed',
      minWidth: 180,
      maxWidth: 1800,
      minHeight: 220,
      maxHeight: 1800,
      maxShadowOpacity: settings.maxShadowOpacity,
      showCover: effectiveShowCover,
      mobileScrollSupport: false,
      flippingTime: settings.flippingTime,
      // Single-flip forces 1-page portrait; double spreads force 2-page landscape!
      usePortrait: !isDoubleSpread,
      drawShadow: true,
      autoSize: true,
      startPage: Math.min(currentPage, Math.max(0, doc.pages.length - 1)),
    });

    pf.loadFromHTML(pageNodes);
    pf.on('flip', (e) => {
      if (soundEnabledRef.current) {
        playPageFlipSound();
      }
      setCurrentPage(Number(e.data));
    });

    pageFlipRef.current = pf;

    return () => {
      try {
        pf.destroy();
      } catch {
        // Ignore cleanup errors
      }
      pageFlipRef.current = null;
      host.innerHTML = '';
    };
  }, [
    doc?.id,
    doc?.pages,
    readMode,
    settings.style,
    effectiveShowCover,
    isDoubleSpread,
    bookGeometry.pageW,
    bookGeometry.pageH,
    settings.flippingTime,
    settings.maxShadowOpacity,
    settings.showPageNumbers,
  ]);

  const applyStyle = useCallback(
    (style: FlipbookStyle) => {
      onSettingsChange({
        ...settings,
        style,
        spreadMode:
          style === 'book-hard' || style === 'magazine-soft' ? 'double' : 'single',
        showCover: style === 'book-hard',
      });
      setZoom(1);
    },
    [settings, onSettingsChange]
  );

  const applyFitMode = useCallback(
    (fitMode: FitMode) => {
      onSettingsChange({ ...settings, fitMode });
      setZoom(1);
    },
    [settings, onSettingsChange]
  );

  // Auto-flip timer
  useEffect(() => {
    if (!settings.autoFlip || !doc || readMode !== 'flipbook') return;
    const timer = window.setInterval(() => {
      if (settings.style === 'cards-3d') {
        setCurrentPage((p) => {
          const next = p >= doc.pages.length - 1 ? 0 : p + 1;
          if (soundEnabledRef.current) playPageFlipSound(0.2);
          return next;
        });
        return;
      }
      const pf = pageFlipRef.current;
      if (!pf) return;
      const cur = pf.getCurrentPageIndex();
      if (cur >= doc.pages.length - 1) {
        pf.flip(0);
      } else {
        pf.flipNext();
      }
    }, Math.max(1500, settings.autoFlipSeconds * 1000));
    return () => window.clearInterval(timer);
  }, [settings.autoFlip, settings.autoFlipSeconds, settings.style, doc, readMode]);

  const goToPage = (index: number) => {
    if (!doc) return;
    const clamped = Math.max(0, Math.min(doc.pages.length - 1, index));
    if (
      readMode === 'flipbook' &&
      settings.style !== 'cards-3d' &&
      pageFlipRef.current
    ) {
      pageFlipRef.current.flip(clamped);
    } else {
      if (settings.soundEnabled) playPageFlipSound(0.2);
      setCurrentPage(clamped);
    }
  };

  const goPrev = () => {
    if (!doc) return;
    if (
      readMode === 'flipbook' &&
      settings.style !== 'cards-3d' &&
      pageFlipRef.current
    ) {
      pageFlipRef.current.flipPrev();
    } else {
      goToPage(currentPage - 1);
    }
  };

  const goNext = () => {
    if (!doc) return;
    if (
      readMode === 'flipbook' &&
      settings.style !== 'cards-3d' &&
      pageFlipRef.current
    ) {
      pageFlipRef.current.flipNext();
    } else {
      goToPage(currentPage + 1);
    }
  };

  const toggleFullscreen = () => {
    const el = stageContainerRef.current?.parentElement;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA'
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === '0') {
        applyFitMode('fit-screen');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const handleExportHtml = async () => {
    if (!doc) return;
    if (onCheckQuota && !onCheckQuota('flipbook_export')) return;
    setExportDoneMessage(null);
    setExportProgress({ percent: 5, label: 'Đang chuẩn bị xuất sách lật trang...' });
    try {
      const res = await exportStandaloneFlipbookHtml(
        doc,
        settings,
        {
          title: exportTitle || doc.title,
          author: exportAuthor || doc.author,
          quality: exportQuality,
          maxWidth: exportMaxWidth,
          pageIds: exportPageIds.length > 0 ? exportPageIds : undefined,
        },
        (percent, label) => setExportProgress({ percent, label })
      );
      setExportDoneMessage(
        `Đã xuất thành công ${res.filename} (${formatBytes(res.sizeBytes)}) với chế độ 2 trang chuẩn, Fit màn hình, 3D CoverFlow kéo mượt, tối ưu điện thoại & hỗ trợ sắp xếp/xóa trang trực tiếp!`
      );
    } catch (err) {
      setExportDoneMessage(
        `Lỗi khi xuất: ${err instanceof Error ? err.message : 'Không xác định'}`
      );
    } finally {
      setExportProgress(null);
    }
  };

  const handleExportZip = async () => {
    if (!doc) return;
    if (onCheckQuota && !onCheckQuota('flipbook_export')) return;
    setExportDoneMessage(null);
    setExportProgress({ percent: 5, label: 'Đang chuẩn bị gói Web ZIP...' });
    try {
      await exportFlipbookWebZip(
        doc,
        settings,
        {
          title: exportTitle || doc.title,
          author: exportAuthor || doc.author,
          quality: exportQuality,
          maxWidth: exportMaxWidth,
          pageIds: exportPageIds.length > 0 ? exportPageIds : undefined,
        },
        (percent, label) => setExportProgress({ percent, label })
      );
      setExportDoneMessage(
        'Đã xuất thành công gói Web Flipbook (.zip) hỗ trợ 2 trang, Fit màn hình & điện thoại dọc/ngang!'
      );
    } catch (err) {
      setExportDoneMessage(
        `Lỗi khi xuất ZIP: ${err instanceof Error ? err.message : 'Không xác định'}`
      );
    } finally {
      setExportProgress(null);
    }
  };

  // Empty Hero State with Quick Recent History shelf
  if (!doc) {
    return (
      <div className="h-full overflow-y-auto p-6 lg:p-10">
        <div className="mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center gap-6">
          <div className="w-full rounded-3xl border border-slate-800 bg-slate-900/75 p-8 text-center shadow-2xl backdrop-blur-xl lg:p-10">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-600 shadow-lg shadow-amber-500/20">
              <BookOpen className="h-8 w-8 text-slate-950" />
            </div>
            <h1 className="font-serif-display text-3xl font-bold tracking-tight text-white lg:text-4xl">
              Tạo Sách Lật Trang Chuyên Nghiệp
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
              Tải lên <strong className="text-slate-200">PDF</strong>,{' '}
              <strong className="text-amber-300">PowerPoint (.pptx)</strong>, bộ{' '}
              <strong className="text-slate-200">ảnh (PNG, JPG, WebP)</strong>,{' '}
              <strong className="text-slate-200">Word (.docx)</strong> hoặc{' '}
              <strong className="text-slate-200">Markdown</strong> — hỗ trợ 4 kiểu lật sách
              chuyên nghiệp (2 trang chuẩn, Tạp chí mở phẳng, 1 tờ, 3D CoverFlow) và xuất file
              HTML có Fit vừa màn hình.
            </p>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="group mt-7 cursor-pointer rounded-2xl border-2 border-dashed border-slate-700 bg-slate-950/60 p-8 transition-all hover:border-amber-400/70 hover:bg-amber-500/5"
            >
              <Upload className="mx-auto h-10 w-10 text-slate-500 transition-transform group-hover:-translate-y-1 group-hover:text-amber-400" />
              <p className="mt-3 text-base font-semibold text-slate-200">
                Nhấp để chọn tệp hoặc kéo thả vào đây
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Hỗ trợ: .PDF • .PPTX (PowerPoint) • Nhiều ảnh (.JPG, .PNG, .WebP) • .DOCX •
                .MD • .TXT
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.pptx,image/*,.docx,.md,.markdown,.txt"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) onUploadFiles(e.target.files);
                }}
              />
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={onLoadSample}
                disabled={isLoading}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                Mở Sách Mẫu Tương Tác (8 trang)
              </button>
            </div>
          </div>

          {/* Quick Open Recent History Shelf right on home screen */}
          {recentHistory.length > 0 && (
            <div className="w-full rounded-2xl border border-slate-800 bg-slate-900/65 p-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-400">
                  <Clock className="h-4 w-4" />
                  Mở nhanh từ lịch sử làm việc gần đây
                </span>
                <span className="text-[11px] text-slate-500">
                  {recentHistory.length} tệp đã lưu cục bộ
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {recentHistory.slice(0, 4).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => onQuickOpenHistory?.(item.id)}
                    className="group flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950/70 text-left transition hover:border-amber-400/60"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-900">
                      {item.coverUrl && (
                        <img
                          src={item.coverUrl}
                          alt={item.title}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      )}
                      <span className="absolute right-1.5 top-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                        {item.sourceType}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-semibold text-white">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {item.pageCount} trang • {formatBytes(item.fileSize)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/90 px-4 py-2 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white">{doc.title}</h2>
            <p className="text-[11px] text-slate-400">
              {doc.pages.length} trang • {formatBytes(doc.fileSize)} •{' '}
              {FLIPBOOK_STYLES.find((s) => s.id === settings.style)?.short}
            </p>
          </div>
        </div>

        {/* Flipbook Style Quick Selector */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-slate-950/80 p-1">
          {(
            [
              { id: 'book-hard', label: 'Sách 2 trang', icon: BookOpen },
              { id: 'magazine-soft', label: 'Tạp chí 2 trang', icon: Columns2 },
              { id: 'single-flip', label: '1 tờ', icon: Square },
              { id: 'cards-3d', label: '3D CoverFlow', icon: Layers3 },
            ] as const
          ).map((st) => {
            const Icon = st.icon;
            const active = readMode === 'flipbook' && settings.style === st.id;
            return (
              <button
                key={st.id}
                onClick={() => {
                  setReadMode('flipbook');
                  applyStyle(st.id);
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title={FLIPBOOK_STYLES.find((x) => x.id === st.id)?.desc}
              >
                <Icon className="h-3.5 w-3.5" />
                {st.label}
              </button>
            );
          })}
          <button
            onClick={() =>
              setReadMode(readMode === 'scroll' ? 'flipbook' : 'scroll')
            }
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              readMode === 'scroll'
                ? 'bg-indigo-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Chế độ cuộn dọc đọc nhanh"
          >
            <ScrollText className="h-3.5 w-3.5" />
            Cuộn
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSearch((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              showSearch
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600'
            }`}
            title="Tìm kiếm trong tài liệu"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={() => setShowSettings((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              showSettings
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600'
            }`}
            title="Cài đặt nâng cao"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Tùy chỉnh</span>
          </button>

          <button
            onClick={() => {
              setExportDoneMessage(null);
              setShowExportModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 shadow-md shadow-amber-500/20 transition hover:brightness-110"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất File Sách Lật Trang
          </button>
        </div>
      </div>

      {/* Main Reading / Flipbook Stage */}
      <div
        ref={stageContainerRef}
        className={`relative flex flex-1 items-center justify-center ${
          settings.fitMode === 'fit-screen' && zoom <= 1
            ? 'overflow-hidden'
            : 'overflow-auto'
        } ${DESK_CLASSES[settings.deskTheme]}`}
      >
        {/* Search Drawer */}
        {showSearch && (
          <div className="absolute left-4 top-4 z-30 w-72 rounded-2xl border border-slate-700/80 bg-slate-900/95 p-3 text-slate-100 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-amber-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nội dung trong sách..."
                className="w-full bg-transparent text-xs text-white outline-none placeholder:text-slate-500"
                autoFocus
              />
              <button
                onClick={() => setShowSearch(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {searchQuery.trim() && (
              <div className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto border-t border-slate-800 pt-2">
                {searchMatches.length === 0 ? (
                  <p className="text-xs text-slate-500">Không tìm thấy kết quả phù hợp.</p>
                ) : (
                  searchMatches.map((m) => (
                    <button
                      key={m.index}
                      onClick={() => goToPage(m.index)}
                      className="w-full rounded-lg bg-slate-800/70 p-2 text-left transition hover:bg-amber-500/20"
                    >
                      <span className="text-[11px] font-semibold text-amber-400">
                        Trang {m.pageNumber}
                      </span>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-300">
                        {m.snippet}
                      </p>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Settings Popover */}
        {showSettings && (
          <div className="absolute right-4 top-4 z-30 w-76 rounded-2xl border border-slate-700/80 bg-slate-900/95 p-4 text-slate-100 shadow-2xl backdrop-blur-xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Cài đặt sách lật trang
              </span>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="mb-1.5 block text-slate-400">Chế độ căn màn hình</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'fit-screen', label: 'Fit vừa màn hình' },
                      { id: 'fit-width', label: 'Vừa chiều rộng' },
                      { id: 'fit-height', label: 'Vừa chiều cao' },
                      { id: 'actual', label: 'Kích thước gốc' },
                    ] as const
                  ).map((fm) => (
                    <button
                      key={fm.id}
                      onClick={() => applyFitMode(fm.id)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        settings.fitMode === fm.id
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-white'
                      }`}
                    >
                      {fm.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-slate-400">Không gian bàn đọc</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'dark', label: 'Tối', color: 'bg-slate-800' },
                      { id: 'warm', label: 'Gỗ ấm', color: 'bg-amber-900' },
                      { id: 'emerald', label: 'Xanh', color: 'bg-emerald-900' },
                      { id: 'light', label: 'Sáng', color: 'bg-slate-200 text-slate-900' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      onClick={() => onSettingsChange({ ...settings, deskTheme: t.id })}
                      className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                        t.color
                      } ${
                        settings.deskTheme === t.id
                          ? 'border-amber-400 ring-2 ring-amber-400/30'
                          : 'border-slate-700'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-slate-300">Hiển thị số trang góc dưới</span>
                <input
                  type="checkbox"
                  checked={settings.showPageNumbers}
                  onChange={(e) =>
                    onSettingsChange({ ...settings, showPageNumbers: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>Tốc độ lật trang</span>
                  <span className="text-slate-200">{settings.flippingTime} ms</span>
                </div>
                <input
                  type="range"
                  min={350}
                  max={1400}
                  step={50}
                  value={settings.flippingTime}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      flippingTime: Number(e.target.value),
                    })
                  }
                  className="w-full accent-amber-500"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>Độ đậm bóng gáy sách</span>
                  <span className="text-slate-200">
                    {Math.round(settings.maxShadowOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.95}
                  step={0.05}
                  value={settings.maxShadowOpacity}
                  onChange={(e) =>
                    onSettingsChange({
                      ...settings,
                      maxShadowOpacity: Number(e.target.value),
                    })
                  }
                  className="w-full accent-amber-500"
                />
              </div>
            </div>
          </div>
        )}

        {/* Mode 1A: StPageFlip Realistic Engine (book-hard, magazine-soft, single-flip) */}
        {readMode === 'flipbook' && settings.style !== 'cards-3d' && (
          <>
            <button
              onClick={goPrev}
              className="absolute left-3 z-20 flex h-14 w-10 items-center justify-center rounded-xl border border-slate-600/30 bg-slate-900/65 text-white backdrop-blur-md transition hover:border-amber-400 hover:bg-amber-500 hover:text-slate-950"
              title="Trang trước (←)"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div
              onDoubleClick={() => setZoom((z) => (z === 1 ? 1.35 : 1))}
              className="flex items-center justify-center p-4 transition-transform duration-200"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            >
              <div
                ref={bookHostRef}
                className="drop-shadow-[0_28px_48px_rgba(0,0,0,0.55)]"
              />
            </div>

            <button
              onClick={goNext}
              className="absolute right-3 z-20 flex h-14 w-10 items-center justify-center rounded-xl border border-slate-600/30 bg-slate-900/65 text-white backdrop-blur-md transition hover:border-amber-400 hover:bg-amber-500 hover:text-slate-950"
              title="Trang sau (→)"
            >
              <ChevronRight className="h-5 w-5" />
            </button>

            <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-3 py-0.5 text-[11px] text-slate-300 backdrop-blur-sm">
              Mẹo: Kéo góc trang để lật • Nhấp đúp để phóng to • Phím ← / → • Phím 0 để Fit màn hình
            </div>
          </>
        )}

        {/* Mode 1B: Smooth Interactive 3D CoverFlow with Real Drag-to-Slide & Flick Physics */}
        {readMode === 'flipbook' && settings.style === 'cards-3d' && (
          <div
            onPointerDown={(e) => {
              cfDragRef.current = {
                startX: e.clientX,
                deltaX: 0,
                startTime: Date.now(),
              };
              setCfIsDragging(true);
              setCfDragRatio(0);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!cfDragRef.current) return;
              const dx = e.clientX - cfDragRef.current.startX;
              cfDragRef.current.deltaX = dx;
              const norm = dx / Math.max(160, stageSize.w * 0.34);
              setCfDragRatio(Math.max(-1.4, Math.min(1.4, norm)));
            }}
            onPointerUp={() => {
              const drag = cfDragRef.current;
              cfDragRef.current = null;
              setCfIsDragging(false);
              setCfDragRatio(0);
              if (!drag) return;
              const dt = Math.max(1, Date.now() - drag.startTime);
              const vel = drag.deltaX / dt;
              const threshold = Math.max(48, stageSize.w * 0.1);
              if (drag.deltaX < -threshold || vel < -0.45) {
                goToPage(currentPage + 1);
              } else if (drag.deltaX > threshold || vel > 0.45) {
                goToPage(currentPage - 1);
              }
            }}
            onPointerCancel={() => {
              cfDragRef.current = null;
              setCfIsDragging(false);
              setCfDragRatio(0);
            }}
            className={`relative flex h-full w-full select-none items-center justify-center overflow-hidden px-12 ${
              cfIsDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={goPrev}
              className="absolute left-3 z-30 flex h-14 w-10 items-center justify-center rounded-xl border border-slate-600/30 bg-slate-900/65 text-white backdrop-blur-md transition hover:border-amber-400 hover:bg-amber-500 hover:text-slate-950"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div
              className="relative flex h-full w-full items-center justify-center"
              style={{ perspective: '1500px', transform: `scale(${zoom})` }}
            >
              {doc.pages.map((p, idx) => {
                const rel = idx - currentPage + cfDragRatio;
                const absRel = Math.abs(rel);
                if (absRel > 2.6) return null;
                const stepX = Math.min(340, Math.max(150, stageSize.w * 0.3));
                const translateX = rel * stepX;
                const translateZ = -absRel * 170;
                const rotateY = Math.max(-42, Math.min(42, -rel * 34));
                const sc = Math.max(0.76, 1 - absRel * 0.11);
                const opacity = Math.max(0.18, 1 - absRel * 0.36);

                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      if (Math.abs(cfDragRatio) < 0.04 && idx !== currentPage) {
                        goToPage(idx);
                      }
                    }}
                    className="absolute overflow-hidden rounded-xl bg-white shadow-2xl"
                    style={{
                      maxHeight: '75vh',
                      maxWidth: '72vw',
                      zIndex: Math.round(30 - absRel * 10),
                      opacity,
                      filter: absRel < 0.35 ? 'brightness(1)' : 'brightness(0.84)',
                      transition: cfIsDragging
                        ? 'none'
                        : 'transform 0.48s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.38s ease, filter 0.38s ease',
                      transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${sc})`,
                    }}
                  >
                    <img
                      src={p.imageUrl}
                      alt={`Trang ${p.pageNumber}`}
                      className="block max-h-[75vh] w-auto object-contain"
                      draggable={false}
                    />
                  </div>
                );
              })}
            </div>

            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={goNext}
              className="absolute right-3 z-30 flex h-14 w-10 items-center justify-center rounded-xl border border-slate-600/30 bg-slate-900/65 text-white backdrop-blur-md transition hover:border-amber-400 hover:bg-amber-500 hover:text-slate-950"
            >
              <ChevronRight className="h-5 w-5" />
            </button>

            <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-3 py-0.5 text-[11px] text-slate-300 backdrop-blur-sm">
              Kéo trượt trái / phải bằng chuột hoặc chạm vuốt để lật 3D mượt mà
            </div>
          </div>
        )}

        {/* Mode 2: Continuous Vertical Scroll Reader */}
        {readMode === 'scroll' && (
          <div className="h-full w-full overflow-y-auto px-4 py-6">
            <div className="mx-auto flex max-w-4xl flex-col items-center gap-6">
              {doc.pages.map((p, idx) => (
                <div
                  key={p.id}
                  onMouseEnter={() => setCurrentPage(idx)}
                  className="w-full overflow-hidden rounded-xl bg-white shadow-2xl"
                  style={{ maxWidth: `${Math.round(820 * zoom)}px` }}
                >
                  <img
                    src={p.imageUrl}
                    alt={`Trang ${p.pageNumber}`}
                    className="block w-full"
                  />
                  <div className="flex items-center justify-between bg-slate-900/90 px-4 py-1.5 text-[11px] text-slate-400">
                    <span>Trang {p.pageNumber}</span>
                    <span>
                      {p.width} × {p.height}px
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Thumbnail Drawer */}
      {showThumbs && (
        <div className="flex items-center gap-2.5 overflow-x-auto border-t border-slate-800 bg-slate-950/95 px-4 py-3">
          {doc.pages.map((p, idx) => (
            <button
              key={p.id}
              onClick={() => goToPage(idx)}
              className={`group relative h-24 w-20 shrink-0 overflow-hidden rounded-lg border-2 bg-white transition ${
                currentPage === idx
                  ? 'border-amber-400 shadow-lg shadow-amber-500/25'
                  : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <img
                src={p.imageUrl}
                alt={`Trang ${p.pageNumber}`}
                className="h-full w-full object-contain"
              />
              <span className="absolute bottom-1 right-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                {p.pageNumber}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom Interactive Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 bg-slate-900/95 px-4 py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => goToPage(0)}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:border-amber-500/60 hover:text-white"
            title="Trang đầu"
          >
            <ChevronsLeft className="h-4 w-4" />
          </button>
          <button
            onClick={goPrev}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-200 hover:border-amber-500/60"
          >
            <ChevronLeft className="h-4 w-4" />
            Trước
          </button>
          <div className="flex items-center gap-1.5 px-2 text-slate-300">
            <span>Trang</span>
            <input
              type="number"
              min={1}
              max={doc.pages.length}
              value={currentPage + 1}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!Number.isNaN(v)) goToPage(v - 1);
              }}
              className="w-12 rounded-md border border-slate-700 bg-slate-950 py-1 text-center font-semibold text-amber-400 outline-none focus:border-amber-500"
            />
            <span className="text-slate-500">/ {doc.pages.length}</span>
          </div>
          <button
            onClick={goNext}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-200 hover:border-amber-500/60"
          >
            Sau
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => goToPage(doc.pages.length - 1)}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:border-amber-500/60 hover:text-white"
            title="Trang cuối"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Quick Fit-to-Screen Button */}
          <button
            onClick={() => applyFitMode('fit-screen')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 transition ${
              settings.fitMode === 'fit-screen' && zoom === 1
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
            }`}
            title="Căn vừa khít màn hình (Phím 0)"
          >
            <Scan className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Fit màn hình</span>
          </button>

          <button
            onClick={() => applyFitMode('fit-width')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 transition ${
              settings.fitMode === 'fit-width'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
            }`}
            title="Vừa chiều rộng"
          >
            <Maximize className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Vừa rộng</span>
          </button>

          <button
            onClick={() => setZoom((z) => Math.max(0.55, +(z - 0.15).toFixed(2)))}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
            title="Thu nhỏ"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            onClick={() => setZoom(1)}
            className="min-w-[44px] rounded-lg px-1 py-1 text-center font-medium text-slate-300 hover:bg-slate-800"
            title="Khôi phục 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
            title="Phóng to"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          <div className="mx-0.5 h-5 w-px bg-slate-700" />

          <button
            onClick={() =>
              onSettingsChange({ ...settings, soundEnabled: !settings.soundEnabled })
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 transition ${
              settings.soundEnabled
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-slate-800 text-slate-400'
            }`}
            title="Âm thanh lật giấy"
          >
            {settings.soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            onClick={() =>
              onSettingsChange({ ...settings, autoFlip: !settings.autoFlip })
            }
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 transition ${
              settings.autoFlip
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                : 'border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            {settings.autoFlip ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">
              {settings.autoFlip ? 'Dừng' : 'Tự lật'}
            </span>
          </button>

          <button
            onClick={() => setShowThumbs((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 transition ${
              showThumbs
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-300'
                : 'border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Các trang</span>
          </button>

          <button
            onClick={toggleFullscreen}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
            title="Toàn màn hình (F)"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Standalone Flipbook Export Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-white">
                  Xuất File Sách Lật Trang Chuyên Nghiệp
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Trang web xuất ra tích hợp sẵn chế độ <strong>Mở 2 trang đối xứng</strong>,{' '}
                  <strong>Fit vừa màn hình tự động</strong>, chuyển đổi kiểu sách và chạy 100%
                  ngoại tuyến.
                </p>
              </div>
              <button
                onClick={() => setShowExportModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {/* Choose default style for exported HTML */}
              <div>
                <label className="mb-1.5 block font-semibold text-slate-300">
                  Dạng sách lật mặc định khi mở file xuất ra
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {FLIPBOOK_STYLES.map((st) => (
                    <button
                      key={st.id}
                      onClick={() => applyStyle(st.id)}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        settings.style === st.id
                          ? 'border-amber-400 bg-amber-500/15 text-white'
                          : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                        <BookCopy className="h-3.5 w-3.5" />
                        {st.short}
                      </div>
                      <p className="mt-0.5 text-[10px] text-slate-400">{st.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick Reorder & Delete Pages right inside Export Modal! */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold text-slate-300">
                    Sắp xếp hoặc xóa trang trước khi xuất ({exportPageIds.length} /{' '}
                    {doc.pages.length} trang)
                  </span>
                  {exportPageIds.length !== doc.pages.length && (
                    <button
                      onClick={() => setExportPageIds(doc.pages.map((p) => p.id))}
                      className="text-[11px] text-amber-400 hover:underline"
                    >
                      Khôi phục tất cả
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70 p-2">
                  {exportPageIds.map((pid, idx) => {
                    const pg = doc.pages.find((p) => p.id === pid);
                    if (!pg) return null;
                    return (
                      <div
                        key={pid}
                        className="flex w-16 shrink-0 flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900"
                      >
                        <div className="relative h-16 bg-white">
                          <img
                            src={pg.imageUrl}
                            alt={`T${idx + 1}`}
                            className="h-full w-full object-contain"
                          />
                          <span className="absolute left-0.5 top-0.5 rounded bg-slate-950/80 px-1 text-[9px] font-bold text-white">
                            {idx + 1}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-0.5 py-0.5 text-[10px]">
                          <button
                            disabled={idx === 0}
                            onClick={() =>
                              setExportPageIds((prev) => {
                                const next = [...prev];
                                [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                return next;
                              })
                            }
                            className="rounded px-1 text-slate-300 hover:bg-slate-700 disabled:opacity-25"
                            title="Chuyển trái"
                          >
                            ‹
                          </button>
                          <button
                            disabled={idx === exportPageIds.length - 1}
                            onClick={() =>
                              setExportPageIds((prev) => {
                                const next = [...prev];
                                [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                return next;
                              })
                            }
                            className="rounded px-1 text-slate-300 hover:bg-slate-700 disabled:opacity-25"
                            title="Chuyển phải"
                          >
                            ›
                          </button>
                          <button
                            disabled={exportPageIds.length <= 1}
                            onClick={() =>
                              setExportPageIds((prev) =>
                                prev.length > 1 ? prev.filter((id) => id !== pid) : prev
                              )
                            }
                            className="rounded px-1 text-rose-400 hover:bg-rose-500/20 disabled:opacity-25"
                            title="Bỏ trang này khi xuất"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-400">Tên ấn phẩm</label>
                  <input
                    type="text"
                    value={exportTitle}
                    onChange={(e) => setExportTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Tác giả / Thương hiệu</label>
                  <input
                    type="text"
                    value={exportAuthor}
                    onChange={(e) => setExportAuthor(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="mb-1 flex justify-between text-slate-400">
                    <span>Chất lượng ảnh</span>
                    <span className="font-semibold text-amber-400">
                      {Math.round(exportQuality * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.55}
                    max={0.94}
                    step={0.03}
                    value={exportQuality}
                    onChange={(e) => setExportQuality(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-slate-400">
                    <span>Độ phân giải (px)</span>
                    <span className="font-semibold text-amber-400">
                      {exportMaxWidth} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={900}
                    max={1800}
                    step={100}
                    value={exportMaxWidth}
                    onChange={(e) => setExportMaxWidth(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
              </div>

              {exportProgress && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="flex justify-between text-amber-300">
                    <span>{exportProgress.label}</span>
                    <span>{exportProgress.percent}%</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-amber-400 transition-all"
                      style={{ width: `${exportProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {exportDoneMessage && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-300">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{exportDoneMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <button
                  onClick={handleExportHtml}
                  disabled={Boolean(exportProgress)}
                  className="flex flex-col items-center gap-1.5 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 p-4 text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110 disabled:opacity-50"
                >
                  <FileCode2 className="h-6 w-6" />
                  <span className="text-sm font-bold">Xuất 1 File .HTML Độc Lập</span>
                  <span className="text-[11px] opacity-80">
                    Lật 2 trang + Fit màn hình + Không cần mạng
                  </span>
                </button>

                <button
                  onClick={handleExportZip}
                  disabled={Boolean(exportProgress)}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 p-4 text-white transition hover:border-amber-400/60 hover:bg-slate-800/80 disabled:opacity-50"
                >
                  <FolderArchive className="h-6 w-6 text-amber-400" />
                  <span className="text-sm font-bold">Xuất Gói Web (.ZIP)</span>
                  <span className="text-[11px] text-slate-400">
                    index.html + ảnh rời sẵn sàng đăng Web
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
