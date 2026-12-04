import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Clock,
  Crown,
  ExternalLink,
  FileCheck2,
  GitBranch,
  Headphones,
  KeyRound,
  Languages,
  LogOut,
  Minimize2,
  PenTool,
  Shield,
  Sparkles,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  BookDocument,
  BookPage,
  FlipbookSettings,
  HistoryEntryMeta,
} from './types';
import {
  formatBytes,
  generateSampleBook,
  loadImagesToBook,
  loadPdfToBook,
  loadTextDocumentToBook,
} from './lib/pdfEngine';
import { loadPptxToBook } from './lib/pptxEngine';
import {
  clearAllHistory,
  deleteHistoryItem,
  listHistoryMeta,
  loadBookFromHistory,
  renameHistoryItem,
  saveBookToHistory,
  togglePinHistory,
} from './lib/historyStore';
import {
  FEATURE_LABELS,
  ZALO_GROUP_URL,
  activateVipKeyForUser,
  consumeFeatureQuota,
  getCurrentSession,
  saveSession,
  type AppUserAccount,
  type QuotaFeatureKey,
} from './lib/authStore';
import { FlipbookStudio } from './components/FlipbookStudio';
import { WorkHistory } from './components/WorkHistory';
import { PdfCompressor } from './components/PdfCompressor';
import { PdfEditor } from './components/PdfEditor';
import { VisualTranslator } from './components/VisualTranslator';
import { VoiceStudio } from './components/VoiceStudio';
import { ContentSummarizer } from './components/ContentSummarizer';
import { FormatConverter } from './components/FormatConverter';
import { AuthGate } from './components/AuthGate';
import { AdminUsersPanel } from './components/AdminUsersPanel';

const GITHUB_REPOS = [
  {
    name: 'mozilla/pdf.js',
    stars: '54.2k+ ★',
    role: 'Kết xuất trang PDF độ phân giải cao, trích xuất lớp văn bản & mục lục',
    url: 'https://github.com/mozilla/pdf.js',
  },
  {
    name: 'Hopding/pdf-lib',
    stars: '8.7k+ ★',
    role: 'Tạo mới, ghép, tách, xoay trang & nén cấu trúc PDF Object Streams',
    url: 'https://github.com/Hopding/pdf-lib',
  },
  {
    name: 'Nodlik/StPageFlip',
    stars: '760+ ★',
    role: 'Động cơ vật lý uốn cong mép giấy, mở 2 trang đối xứng & xuất HTML ngoại tuyến',
    url: 'https://github.com/Nodlik/StPageFlip',
  },
  {
    name: 'Stuk/jszip',
    stars: '10.5k+ ★',
    role: 'Giải nén PowerPoint (.pptx), đóng gói chuỗi ảnh & bộ Web Flipbook (.zip)',
    url: 'https://github.com/Stuk/jszip',
  },
  {
    name: 'dolanmiu/docx & mammoth.js',
    stars: '11.2k+ ★',
    role: 'Chuyển đổi hai chiều giữa PDF/Sách Lật Trang và Microsoft Word (.docx)',
    url: 'https://github.com/dolanmiu/docx',
  },
  {
    name: 'rany2/edge-tts (msedge-tts)',
    stars: '8.5k+ ★',
    role: 'Tổng hợp giọng đọc AI Neural đa ngôn ngữ (Nam/Nữ) miễn phí kết hợp Google TTS',
    url: 'https://github.com/rany2/edge-tts',
  },
  {
    name: 'naptha/tesseract.js',
    stars: '36.5k+ ★',
    role: 'Nhận diện OCR tọa độ văn bản trên ảnh & PDF scan để dịch đè khớp vị trí',
    url: 'https://github.com/naptha/tesseract.js',
  },
  {
    name: 'markedjs/marked',
    stars: '35k+ ★',
    role: 'Phân tích tài liệu Markdown sang trang sách in chuyên nghiệp',
    url: 'https://github.com/markedjs/marked',
  },
];

export function App() {
  const globalUploadRef = useRef<HTMLInputElement>(null);

  // Auth & Quota Session State (shows Welcome Guide + Login/Trial Gate if not signed in)
  const [currentUser, setCurrentUser] = useState<AppUserAccount | null>(() =>
    getCurrentSession()
  );
  const [quotaModal, setQuotaModal] = useState<{
    feature: QuotaFeatureKey;
    limit: number;
  } | null>(null);
  const [showVipModal, setShowVipModal] = useState(false);
  const [vipKeyInput, setVipKeyInput] = useState('');
  const [vipKeyMsg, setVipKeyMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('flipbook');
  const [doc, setDoc] = useState<BookDocument | null>(null);
  const [historyItems, setHistoryItems] = useState<HistoryEntryMeta[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingState, setLoadingState] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [showCreditsModal, setShowCreditsModal] = useState(false);
  const [voiceLaunch, setVoiceLaunch] = useState<{
    mode: 'reader' | 'podcast';
    source: 'doc' | 'summary' | 'custom';
  }>({ mode: 'reader', source: 'doc' });
  const [jumpToPageRequest, setJumpToPageRequest] = useState<{
    index: number;
    nonce: number;
  } | null>(null);

  const [flipSettings, setFlipSettings] = useState<FlipbookSettings>({
    style: 'book-hard',
    spreadMode: 'double',
    fitMode: 'fit-screen',
    showCover: true,
    flippingTime: 750,
    maxShadowOpacity: 0.55,
    soundEnabled: true,
    deskTheme: 'dark',
    autoFlip: false,
    autoFlipSeconds: 4,
    showPageNumbers: true,
  });

  // Load saved work history from IndexedDB on startup
  const refreshHistory = async () => {
    const items = await listHistoryMeta();
    setHistoryItems(items);
  };

  useEffect(() => {
    refreshHistory();
  }, []);

  // Show Welcome Guide + Login / Register / Trial / VIP Key gate on first launch
  if (!currentUser) {
    return (
      <AuthGate
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setActiveTab('flipbook');
        }}
      />
    );
  }

  const handleCheckQuota = (feature: QuotaFeatureKey): boolean => {
    const check = consumeFeatureQuota(currentUser, feature);
    if (!check.allowed) {
      setQuotaModal({ feature, limit: check.limit });
      return false;
    }
    return true;
  };

  const handleActivateVipInsideApp = (e: React.FormEvent) => {
    e.preventDefault();
    const res = activateVipKeyForUser(currentUser, vipKeyInput);
    if (!res.ok) {
      setVipKeyMsg({ ok: false, text: res.error });
    } else {
      setCurrentUser(res.user);
      setVipKeyInput('');
      setVipKeyMsg({
        ok: true,
        text: 'Kích hoạt Key VIP thành công! Tài khoản đã mở khóa KHÔNG GIỚI HẠN mọi tính năng.',
      });
      setQuotaModal(null);
    }
  };

  const handleLogout = () => {
    saveSession(null);
    setCurrentUser(null);
    setActiveTab('flipbook');
  };

  const commitDocument = async (loadedDoc: BookDocument, switchToFlipbook = true) => {
    setDoc(loadedDoc);
    if (switchToFlipbook) setActiveTab('flipbook');
    try {
      await saveBookToHistory(loadedDoc, flipSettings.style);
      await refreshHistory();
    } catch {
      // Non-fatal if browser storage quota is exceeded
    }
  };

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setErrorToast(null);
    setLoadingState({ percent: 5, label: 'Đang đọc tài liệu tải lên...' });

    try {
      const pdfFile = files.find((f) => f.name.toLowerCase().endsWith('.pdf'));
      const pptxFile = files.find((f) => f.name.toLowerCase().endsWith('.pptx'));
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      const textDocFile = files.find((f) =>
        /\.(docx|md|markdown|txt)$/i.test(f.name)
      );

      let loadedDoc: BookDocument;
      if (pdfFile) {
        loadedDoc = await loadPdfToBook(pdfFile, (percent, label) =>
          setLoadingState({ percent, label })
        );
      } else if (pptxFile) {
        loadedDoc = await loadPptxToBook(pptxFile, (percent, label) =>
          setLoadingState({ percent, label })
        );
      } else if (imageFiles.length > 0) {
        loadedDoc = await loadImagesToBook(imageFiles, (percent, label) =>
          setLoadingState({ percent, label })
        );
      } else if (textDocFile) {
        loadedDoc = await loadTextDocumentToBook(textDocFile, (percent, label) =>
          setLoadingState({ percent, label })
        );
      } else {
        throw new Error(
          'Định dạng chưa được hỗ trợ. Vui lòng chọn PDF, PowerPoint (.pptx), ảnh (JPG/PNG/WebP), Word (.docx), Markdown (.md) hoặc TXT.'
        );
      }

      await commitDocument(loadedDoc, true);
    } catch (err) {
      setErrorToast(
        err instanceof Error ? err.message : 'Không thể xử lý tệp tải lên.'
      );
    } finally {
      setLoadingState(null);
    }
  };

  const handleLoadSample = async () => {
    setErrorToast(null);
    setLoadingState({ percent: 35, label: 'Đang dựng ấn phẩm mẫu 8 trang...' });
    try {
      const sample = await generateSampleBook();
      await commitDocument(sample, true);
    } catch (err) {
      setErrorToast(
        err instanceof Error ? err.message : 'Không thể tạo sách mẫu.'
      );
    } finally {
      setLoadingState(null);
    }
  };

  const handleOpenFromHistory = async (id: string) => {
    setErrorToast(null);
    setLoadingState({ percent: 45, label: 'Đang mở nhanh từ lịch sử làm việc...' });
    try {
      const saved = await loadBookFromHistory(id);
      if (!saved) {
        setErrorToast('Không tìm thấy dữ liệu tệp trong bộ nhớ cục bộ.');
        return;
      }
      setDoc(saved);
      setActiveTab('flipbook');
      await refreshHistory();
    } catch (err) {
      setErrorToast(
        err instanceof Error ? err.message : 'Lỗi khi mở tệp từ lịch sử.'
      );
    } finally {
      setLoadingState(null);
    }
  };

  const handleTogglePinHistory = async (id: string) => {
    await togglePinHistory(id);
    await refreshHistory();
  };

  const handleRenameHistory = async (id: string, newTitle: string) => {
    await renameHistoryItem(id, newTitle);
    if (doc?.id === id) {
      setDoc({ ...doc, title: newTitle });
    }
    await refreshHistory();
  };

  const handleDeleteHistory = async (id: string) => {
    await deleteHistoryItem(id);
    await refreshHistory();
  };

  const handleClearHistory = async () => {
    await clearAllHistory();
    setHistoryItems([]);
  };

  const handleOpenCompressedInFlipbook = async (bytes: Uint8Array, name: string) => {
    setLoadingState({ percent: 15, label: 'Đang mở bản PDF nén trong Sách Lật Trang...' });
    try {
      const loaded = await loadPdfToBook({ bytes, name }, (percent, label) =>
        setLoadingState({ percent, label })
      );
      await commitDocument(loaded, true);
    } finally {
      setLoadingState(null);
    }
  };

  const handleApplyEditedDoc = async (updatedPages: BookPage[], pdfBytes: Uint8Array) => {
    if (!doc) return;
    const nextDoc: BookDocument = {
      ...doc,
      pages: updatedPages,
      pdfBytes,
      fileSize: pdfBytes.byteLength,
    };
    await commitDocument(nextDoc, true);
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    shortDesc: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
    badge?: number;
  }> = [
    {
      id: 'flipbook',
      label: 'Sách Lật Trang',
      shortDesc: '2 trang, Fit & Xuất HTML',
      icon: BookOpen,
      accent: 'text-amber-400',
    },
    {
      id: 'history',
      label: 'Lịch Sử Làm Việc',
      shortDesc: 'Mở nhanh tệp đã lưu',
      icon: Clock,
      accent: 'text-orange-400',
      badge: historyItems.length > 0 ? historyItems.length : undefined,
    },
    {
      id: 'compressor',
      label: 'Giảm Dung Lượng',
      shortDesc: 'Nén tối ưu PDF',
      icon: Minimize2,
      accent: 'text-emerald-400',
    },
    {
      id: 'editor',
      label: 'Chỉnh Sửa PDF',
      shortDesc: 'Sửa chữ, Mosaic, ghép',
      icon: PenTool,
      accent: 'text-violet-400',
    },
    {
      id: 'translator',
      label: 'Dịch PDF & Ảnh',
      shortDesc: 'Dịch đè khớp vị trí',
      icon: Languages,
      accent: 'text-sky-400',
    },
    {
      id: 'voice',
      label: 'Đọc & Podcast AI',
      shortDesc: 'Giọng Nam/Nữ, tải audio',
      icon: Headphones,
      accent: 'text-rose-400',
    },
    {
      id: 'summarizer',
      label: 'Tóm Tắt Nội Dung',
      shortDesc: 'Phân tích & AI',
      icon: Sparkles,
      accent: 'text-indigo-400',
    },
    {
      id: 'converter',
      label: 'Chuyển Định Dạng',
      shortDesc: 'PPTX, Ảnh, Word, HTML',
      icon: ArrowLeftRight,
      accent: 'text-cyan-400',
    },
    // Admin-ONLY User & VIP Key Management Panel (hidden from 'test', 'vip', 'member', 'guest'!)
    ...(currentUser.role === 'admin'
      ? [
          {
            id: 'admin' as ActiveTab,
            label: 'Quản Trị User',
            shortDesc: 'Tài khoản con & Key VIP',
            icon: Shield,
            accent: 'text-amber-300',
          },
        ]
      : []),
  ];

  return (
    <div
      className="relative flex h-[100dvh] w-screen flex-col-reverse overflow-hidden bg-slate-950 text-slate-100 sm:flex-row"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files?.length) {
          handleFilesUpload(e.dataTransfer.files);
        }
      }}
    >
      {/* Left Navigation Sidebar (Desktop/Tablet) -> Bottom Touch Bar (Mobile Portrait/Landscape) */}
      <aside className="flex w-full shrink-0 flex-row items-center border-t border-slate-800/90 bg-slate-900/95 sm:w-20 sm:flex-col sm:items-stretch sm:border-r sm:border-t-0 lg:w-64">
        {/* Brand */}
        <div className="hidden items-center gap-3 border-b border-slate-800/80 px-3.5 py-4 sm:flex lg:px-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 via-amber-500 to-orange-600 font-serif-display text-lg font-bold text-slate-950 shadow-lg shadow-amber-500/20">
            F
          </div>
          <div className="hidden min-w-0 lg:block">
            <h1 className="truncate text-sm font-bold tracking-tight text-white">
              FlipBook Studio Pro
            </h1>
            <p className="truncate text-[11px] text-amber-400/90">
              PDF • PPTX • Book Suite
            </p>
          </div>
        </div>

        {/* Quick Upload Button */}
        <div className="p-1.5 sm:p-3 lg:px-4">
          <button
            onClick={() => globalUploadRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-2.5 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/15 transition hover:brightness-110 sm:px-3 sm:py-2.5"
            title="Tải PDF, PowerPoint (.pptx), Ảnh, Word hoặc Markdown"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">Tải PDF / PPTX / Ảnh</span>
          </button>
          <input
            ref={globalUploadRef}
            type="file"
            multiple
            accept=".pdf,.pptx,image/*,.docx,.md,.markdown,.txt"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleFilesUpload(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Navigation Links */}
        <nav className="flex flex-1 flex-row items-center gap-1 overflow-x-auto px-1.5 py-1 sm:flex-col sm:items-stretch sm:space-y-1 sm:overflow-y-auto sm:overflow-x-hidden sm:px-2 lg:px-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`group flex shrink-0 flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-center transition sm:w-full sm:flex-row sm:gap-3 sm:px-3 sm:py-2.5 sm:text-left ${
                  active
                    ? 'border border-slate-700/80 bg-slate-800/90 text-white shadow-sm'
                    : 'border border-transparent text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
                title={item.label}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 ${
                    active ? item.accent : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                />
                <span className="text-[9px] font-medium sm:hidden">
                  {item.label.split(' ').slice(0, 2).join(' ')}
                </span>
                <div className="hidden min-w-0 flex-1 lg:block">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold">{item.label}</p>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-slate-500">{item.shortDesc}</p>
                </div>
              </button>
            );
          })}

          {/* Sidebar Quick Recent Files */}
          {historyItems.length > 0 && (
            <div className="hidden pt-3 lg:block">
              <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Mở nhanh gần đây
              </p>
              <div className="space-y-1">
                {historyItems.slice(0, 3).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleOpenFromHistory(item.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                      doc?.id === item.id
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                    }`}
                    title={`Mở nhanh: ${item.title}`}
                  >
                    <span className="shrink-0 rounded bg-slate-800 px-1 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                      {item.sourceType}
                    </span>
                    <span className="truncate">{item.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </nav>

        {/* Active Document Card + GitHub Stack Info */}
        <div className="hidden space-y-2.5 border-t border-slate-800/80 p-3 sm:block">
          {doc ? (
            <div className="hidden rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 lg:block">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-400">
                <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{doc.title}</span>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">
                {doc.pages.length} trang • {formatBytes(doc.fileSize)}
              </p>
            </div>
          ) : (
            <button
              onClick={handleLoadSample}
              className="hidden w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/60 py-2 text-[11px] font-medium text-amber-300 transition hover:border-amber-400/50 lg:flex"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Mở Sách Mẫu 8 Trang
            </button>
          )}

          {/* Active Account Status + VIP Upgrade + Logout */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                {currentUser.role === 'admin' ? (
                  <Shield className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : currentUser.dailyLimit === null ? (
                  <Crown className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                )}
                <span className="hidden truncate text-[11px] font-bold text-white lg:inline">
                  {currentUser.displayName}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                title="Đăng xuất / Đổi tài khoản"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1 hidden items-center justify-between gap-1 lg:flex">
              <span
                className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                  currentUser.dailyLimit === null
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : currentUser.role === 'member'
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {currentUser.dailyLimit === null
                  ? 'Không giới hạn ∞'
                  : `${currentUser.dailyLimit} lượt/tính năng/ngày`}
              </span>
              {currentUser.dailyLimit !== null && (
                <button
                  onClick={() => {
                    setVipKeyMsg(null);
                    setShowVipModal(true);
                  }}
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-300 hover:underline"
                >
                  <KeyRound className="h-2.5 w-2.5" />
                  Nhập Key
                </button>
              )}
            </div>
          </div>

          <button
            onClick={() => setShowCreditsModal(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px] text-slate-400 transition hover:border-slate-700 hover:text-white"
            title="Các repo GitHub mã nguồn mở được tích hợp"
          >
            <GitBranch className="h-4 w-4 shrink-0 text-slate-300" />
            <span className="hidden truncate lg:inline">GitHub Open-Source Stack</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="relative flex-1 overflow-hidden">
        {errorToast && (
          <div className="absolute right-4 top-4 z-40 flex max-w-md items-center gap-3 rounded-xl border border-rose-500/40 bg-rose-950/95 px-4 py-3 text-xs text-rose-200 shadow-2xl backdrop-blur-md">
            <span>{errorToast}</span>
            <button
              onClick={() => setErrorToast(null)}
              className="text-rose-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeTab === 'flipbook' && (
          <FlipbookStudio
            doc={doc}
            settings={flipSettings}
            onSettingsChange={setFlipSettings}
            onUploadFiles={handleFilesUpload}
            onLoadSample={handleLoadSample}
            isLoading={Boolean(loadingState)}
            jumpToPageRequest={jumpToPageRequest}
            recentHistory={historyItems}
            onQuickOpenHistory={handleOpenFromHistory}
            onCheckQuota={handleCheckQuota}
          />
        )}

        {activeTab === 'history' && (
          <WorkHistory
            items={historyItems}
            activeDocId={doc?.id}
            onOpenItem={handleOpenFromHistory}
            onTogglePin={handleTogglePinHistory}
            onRenameItem={handleRenameHistory}
            onDeleteItem={handleDeleteHistory}
            onClearAll={handleClearHistory}
            onUploadClick={() => globalUploadRef.current?.click()}
            onLoadSample={handleLoadSample}
          />
        )}

        {activeTab === 'compressor' && (
          <PdfCompressor
            doc={doc}
            onOpenCompressedInFlipbook={handleOpenCompressedInFlipbook}
            onCheckQuota={handleCheckQuota}
          />
        )}

        {activeTab === 'editor' && (
          <PdfEditor
            doc={doc}
            onApplyEditedDoc={handleApplyEditedDoc}
            onCheckQuota={handleCheckQuota}
          />
        )}

        {activeTab === 'translator' && (
          <VisualTranslator
            doc={doc}
            onOpenTranslatedBook={(translatedDoc) => {
              commitDocument(translatedDoc, true);
            }}
            onCheckQuota={handleCheckQuota}
          />
        )}

        {activeTab === 'voice' && (
          <VoiceStudio
            doc={doc}
            initialMode={voiceLaunch.mode}
            initialSource={voiceLaunch.source}
            onCheckQuota={handleCheckQuota}
          />
        )}

        {activeTab === 'summarizer' && (
          <ContentSummarizer
            doc={doc}
            onJumpToPage={(pageIdx) => {
              setJumpToPageRequest({ index: pageIdx, nonce: Date.now() });
              setActiveTab('flipbook');
            }}
            onOpenVoiceStudio={(mode) => {
              setVoiceLaunch({ mode, source: 'summary' });
              setActiveTab('voice');
            }}
          />
        )}

        {activeTab === 'converter' && (
          <FormatConverter
            doc={doc}
            settings={flipSettings}
            onLoadConvertedBook={(newDoc) => {
              commitDocument(newDoc, true);
            }}
            onCheckQuota={handleCheckQuota}
          />
        )}

        {activeTab === 'admin' && currentUser.role === 'admin' && (
          <AdminUsersPanel />
        )}
      </main>

      {/* Drag-and-drop full-screen overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-amber-400 bg-slate-900/90 px-12 py-10 text-center shadow-2xl">
            <Upload className="mx-auto h-12 w-12 animate-bounce text-amber-400" />
            <p className="mt-3 text-lg font-bold text-white">
              Thả tài liệu vào đây để tạo Sách Lật Trang!
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Hỗ trợ PDF, PowerPoint (.pptx), nhiều ảnh (JPG/PNG/WebP), Word (.docx),
              Markdown (.md), TXT
            </p>
          </div>
        </div>
      )}

      {/* Global Loading Progress Overlay */}
      {loadingState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-slate-700 border-t-amber-400" />
            <p className="text-sm font-semibold text-white">{loadingState.label}</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${loadingState.percent}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-400">{loadingState.percent}%</p>
          </div>
        </div>
      )}

      {/* Quota Reached / VIP Key Upgrade Modal */}
      {(quotaModal || showVipModal) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    {quotaModal
                      ? 'Đã Hết Lượt Miễn Phí Hôm Nay'
                      : 'Kích Hoạt Key VIP Không Giới Hạn'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {quotaModal
                      ? `Tính năng "${FEATURE_LABELS[quotaModal.feature]}" giới hạn ${quotaModal.limit} lần/ngày ở gói hiện tại.`
                      : 'Nhập mã Key từ nhóm Zalo cộng đồng để mở khóa toàn bộ tính năng.'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setQuotaModal(null);
                  setShowVipModal(false);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              {currentUser.role === 'guest' && (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sky-200">
                  <p className="font-bold">✨ Mẹo: Đăng ký tài khoản miễn phí</p>
                  <p className="mt-0.5 text-[11px] text-sky-200/80">
                    Nâng ngay từ 3 lượt/ngày lên <strong>10 lượt / tính năng / ngày</strong>!
                  </p>
                  <button
                    onClick={handleLogout}
                    className="mt-2 rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-400"
                  >
                    Đăng ký tài khoản ngay
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <p className="font-bold text-amber-300">
                  🔑 Mở khóa KHÔNG GIỚI HẠN bằng Key nhóm Zalo
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  Tham gia nhóm Zalo chính thức để nhận Key VIP miễn phí & cập nhật bản mới:
                </p>
                <a
                  href={ZALO_GROUP_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-3 py-2 font-bold text-white transition hover:brightness-110"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Vào Nhóm Zalo Nhận Key VIP
                </a>
              </div>

              <form onSubmit={handleActivateVipInsideApp} className="space-y-2">
                <input
                  type="text"
                  value={vipKeyInput}
                  onChange={(e) => setVipKeyInput(e.target.value)}
                  placeholder="Nhập mã Key VIP (VD: FLIPBOOK-VIP-2026)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-semibold uppercase tracking-wider text-amber-300 outline-none focus:border-amber-400"
                />
                {vipKeyMsg && (
                  <p
                    className={`text-[11px] font-medium ${
                      vipKeyMsg.ok ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {vipKeyMsg.text}
                  </p>
                )}
                <button
                  type="submit"
                  className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-2.5 text-xs font-bold text-slate-950 transition hover:brightness-110"
                >
                  Kích Hoạt Key VIP Không Giới Hạn
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* GitHub Open-Source Credits Modal */}
      {showCreditsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <GitBranch className="h-6 w-6 text-amber-400" />
                <div>
                  <h3 className="text-base font-bold text-white">
                    Nền Tảng Mã Nguồn Mở GitHub Cao Cấp
                  </h3>
                  <p className="text-xs text-slate-400">
                    Xử lý 100% cục bộ trên trình duyệt — bảo mật, nhanh & không giới hạn
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCreditsModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {GITHUB_REPOS.map((repo) => (
                <a
                  key={repo.name}
                  href={repo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 transition hover:border-amber-500/40"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-amber-300">
                        {repo.name}
                      </span>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                        {repo.stars}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{repo.role}</p>
                  </div>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
