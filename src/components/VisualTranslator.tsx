import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  KeyRound,
  Languages,
  RefreshCw,
  ScanText,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { BookDocument, BookPage } from '../types';
import {
  LANGUAGES,
  detectTextBlocksWithOcr,
  renderTranslatedImageOverlay,
  translateTextBlocks,
  type TranslatedBlockItem,
  type TranslationEngineId,
} from '../lib/translatorEngine';
import {
  buildPdfFromPages,
  downloadBlob,
  loadImageElement,
  uid,
} from '../lib/pdfEngine';
import type { QuotaFeatureKey } from '../lib/authStore';

interface VisualTranslatorProps {
  doc: BookDocument | null;
  onOpenTranslatedBook: (translatedDoc: BookDocument) => void;
  onCheckQuota?: (feature: QuotaFeatureKey) => boolean;
}

export const VisualTranslator: React.FC<VisualTranslatorProps> = ({
  doc,
  onOpenTranslatedBook,
  onCheckQuota,
}) => {
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [sourceMode, setSourceMode] = useState<'image' | 'doc'>(
    doc ? 'doc' : 'image'
  );
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);
  const [customImageName, setCustomImageName] = useState<string>('anh-can-dich.png');

  // Translation controls
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('vi');
  const [engine, setEngine] = useState<TranslationEngineId>('google-free');
  const [geminiKey, setGeminiKey] = useState(
    () => localStorage.getItem('fb_gemini_key') || ''
  );
  const [forceOcr, setForceOcr] = useState(false);
  const [showOriginal, setShowOriginal] = useState(true);
  const [fontScale, setFontScale] = useState(1);

  // Results
  const [translatedImageUrl, setTranslatedImageUrl] = useState<string | null>(null);
  const [translatedBlocks, setTranslatedBlocks] = useState<TranslatedBlockItem[]>([]);
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (doc && sourceMode === 'doc') {
      setSelectedPageIdx(0);
      setTranslatedImageUrl(null);
      setTranslatedBlocks([]);
    }
  }, [doc?.id]);

  const activeOriginalUrl =
    sourceMode === 'image'
      ? customImageUrl
      : doc?.pages[Math.min(selectedPageIdx, (doc?.pages.length || 1) - 1)]
          ?.imageUrl || null;

  const activePdfPage =
    sourceMode === 'doc' && doc
      ? doc.pages[Math.min(selectedPageIdx, doc.pages.length - 1)]
      : null;

  const handleUploadImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setCustomImageUrl(String(reader.result));
      setCustomImageName(file.name);
      setSourceMode('image');
      setTranslatedImageUrl(null);
      setTranslatedBlocks([]);
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSwapLanguages = () => {
    if (sourceLang === 'auto') {
      setSourceLang(targetLang);
      setTargetLang(targetLang === 'vi' ? 'en' : 'vi');
    } else {
      const prevSrc = sourceLang;
      setSourceLang(targetLang);
      setTargetLang(prevSrc);
    }
  };

  const handleTranslateCurrent = async () => {
    if (onCheckQuota && !onCheckQuota('translate')) return;
    if (!activeOriginalUrl) {
      setError('Vui lòng tải lên một hình ảnh hoặc mở tài liệu PDF trước khi dịch.');
      return;
    }
    if (engine === 'gemini' && !geminiKey.trim()) {
      setError('Vui lòng nhập Gemini API Key hoặc chọn Google Dịch miễn phí.');
      return;
    }
    if (geminiKey.trim()) {
      localStorage.setItem('fb_gemini_key', geminiKey.trim());
    }

    setError(null);
    setProgress({ percent: 5, label: 'Đang xác định vị trí các vùng chữ...' });

    try {
      let blocks =
        sourceMode === 'doc' && !forceOcr && activePdfPage?.textBlocks?.length
          ? activePdfPage.textBlocks
          : [];

      // If translating an image or scanned PDF with no text layer, run Tesseract.js OCR!
      if (blocks.length === 0) {
        const ocrLangObj = LANGUAGES.find((l) => l.code === sourceLang);
        const ocrCode =
          sourceLang === 'auto' ? 'eng' : ocrLangObj?.ocrCode || 'eng';
        blocks = await detectTextBlocksWithOcr(
          activeOriginalUrl,
          ocrCode,
          (percent, label) => setProgress({ percent: Math.round(percent * 0.55), label })
        );
      }

      if (blocks.length === 0) {
        throw new Error(
          'Không phát hiện được vùng chữ rõ nét trên hình ảnh/trang này. Thử chọn đúng ngôn ngữ gốc rồi dịch lại.'
        );
      }

      const translated = await translateTextBlocks({
        blocks,
        sourceLang,
        targetLang,
        engine,
        geminiApiKey: geminiKey,
        onProgress: (percent, label) =>
          setProgress({ percent: 55 + Math.round(percent * 0.35), label }),
      });

      setProgress({
        percent: 94,
        label: 'Đang khớp màu nền & thay thế chữ dịch vào đúng vị trí gốc...',
      });
      const rendered = await renderTranslatedImageOverlay(
        activeOriginalUrl,
        translated,
        { fontScale }
      );
      setTranslatedBlocks(rendered.coloredBlocks);
      setTranslatedImageUrl(rendered.dataUrl);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Lỗi không xác định khi dịch tài liệu.'
      );
    } finally {
      setProgress(null);
    }
  };

  // Batch-translate ALL pages of the active PDF into a brand-new translated Flipbook!
  const handleTranslateWholeBook = async () => {
    if (!doc || doc.pages.length === 0) return;
    if (onCheckQuota && !onCheckQuota('translate')) return;
    setError(null);
    setProgress({
      percent: 3,
      label: `Đang chuẩn bị dịch toàn bộ ${doc.pages.length} trang sách...`,
    });

    try {
      const translatedPages: BookPage[] = [];
      const ocrLangObj = LANGUAGES.find((l) => l.code === sourceLang);
      const ocrCode = sourceLang === 'auto' ? 'eng' : ocrLangObj?.ocrCode || 'eng';

      for (let i = 0; i < doc.pages.length; i++) {
        const p = doc.pages[i];
        const basePct = Math.round((i / doc.pages.length) * 90);
        setProgress({
          percent: basePct + 2,
          label: `Đang dịch trang ${i + 1} / ${doc.pages.length}...`,
        });

        let blocks = !forceOcr && p.textBlocks?.length ? p.textBlocks : [];
        if (blocks.length === 0) {
          blocks = await detectTextBlocksWithOcr(p.imageUrl, ocrCode);
        }

        if (blocks.length > 0) {
          const translated = await translateTextBlocks({
            blocks,
            sourceLang,
            targetLang,
            engine,
            geminiApiKey: geminiKey,
          });
          const rendered = await renderTranslatedImageOverlay(p.imageUrl, translated, {
            fontScale,
          });
          const img = await loadImageElement(rendered.dataUrl);
          translatedPages.push({
            ...p,
            id: uid('tr_page'),
            imageUrl: rendered.dataUrl,
            width: img.naturalWidth,
            height: img.naturalHeight,
            text: translated.map((t) => t.translatedText).join('\n'),
            textBlocks: rendered.coloredBlocks.map((b) => ({
              id: b.id,
              text: b.translatedText,
              x: b.x,
              y: b.y,
              w: b.w,
              h: b.h,
              fontSize: b.fontSize,
            })),
          });
        } else {
          translatedPages.push({ ...p, id: uid('tr_page') });
        }
      }

      setProgress({ percent: 94, label: 'Đang đóng gói PDF & Sách Lật Trang bản dịch...' });
      const pdfBytes = await buildPdfFromPages(translatedPages);
      const targetLabel =
        LANGUAGES.find((l) => l.code === targetLang)?.code.toUpperCase() || targetLang;

      onOpenTranslatedBook({
        id: uid('tr_doc'),
        title: `${doc.title} (${targetLabel})`,
        author: doc.author,
        sourceType: 'pdf',
        fileName: `${doc.title}-${targetLabel}.pdf`,
        fileSize: pdfBytes.byteLength,
        pdfBytes,
        pages: translatedPages,
        outline: doc.outline,
        createdAt: Date.now(),
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Lỗi khi dịch toàn bộ sách.'
      );
    } finally {
      setProgress(null);
    }
  };

  // Manual tweak of any translated line re-renders the image overlay live!
  const handleUpdateBlockTranslation = async (id: string, nextText: string) => {
    if (!activeOriginalUrl) return;
    const updated = translatedBlocks.map((b) =>
      b.id === id ? { ...b, translatedText: nextText } : b
    );
    setTranslatedBlocks(updated);
    const rendered = await renderTranslatedImageOverlay(activeOriginalUrl, updated, {
      fontScale,
    });
    setTranslatedImageUrl(rendered.dataUrl);
  };

  const handleCopyTranslatedText = () => {
    const txt = translatedBlocks.map((b) => b.translatedText).join('\n');
    if (!txt) return;
    navigator.clipboard.writeText(txt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTranslatedImage = async () => {
    if (!translatedImageUrl) return;
    const res = await fetch(translatedImageUrl);
    const blob = await res.blob();
    const base =
      sourceMode === 'image'
        ? customImageName.replace(/\.[^.]+$/, '')
        : `${doc?.title || 'trang'}-trang-${selectedPageIdx + 1}`;
    downloadBlob(blob, `${base}-dich-${targetLang}.png`);
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-7">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
              <Languages className="h-3.5 w-3.5" />
              Dịch Đa Ngôn Ngữ Đè Khớp Vị Trí (Giống Google Dịch Hình Ảnh)
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Dịch PDF & Hình Ảnh Giữ Nguyên Bố Cục & Màu Nền
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Kết hợp <strong>PDF.js</strong> + <strong>Tesseract.js OCR (36.5k★)</strong> +{' '}
              <strong>Google Dịch API Miễn Phí</strong> — tự động lấy mẫu màu nền, che chữ gốc
              và thay thế bản dịch khớp chính xác từng tọa độ.
            </p>
          </div>

          {/* Source Mode Switcher */}
          <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs">
            <button
              onClick={() => {
                setSourceMode('image');
                setTranslatedImageUrl(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                sourceMode === 'image'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              Dịch Hình Ảnh
            </button>
            <button
              onClick={() => {
                setSourceMode('doc');
                setTranslatedImageUrl(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                sourceMode === 'doc'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Dịch Tài Liệu PDF ({doc?.pages.length || 0} trang)
            </button>
          </div>
        </div>

        {/* Language & API Control Bar (Google Translate Layout) */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-4 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {/* Source Language */}
            <select
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-semibold text-slate-100 outline-none focus:border-sky-400"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            <button
              onClick={handleSwapLanguages}
              className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-300 transition hover:border-sky-400 hover:text-white"
              title="Đảo ngược ngôn ngữ"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>

            {/* Target Language */}
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="rounded-xl border border-sky-500/50 bg-slate-950 px-3 py-2 font-semibold text-sky-300 outline-none focus:border-sky-400"
            >
              {LANGUAGES.filter((l) => l.code !== 'auto').map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            {/* Free API Engine Selector */}
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value as TranslationEngineId)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 outline-none focus:border-sky-400"
            >
              <option value="google-free">Google Dịch API (Miễn phí • Không cần Key)</option>
              <option value="mymemory-free">MyMemory API (Miễn phí dự phòng)</option>
              <option value="gemini">Gemini AI (Cần API Key cá nhân)</option>
            </select>

            {engine === 'gemini' && (
              <div className="relative min-w-[200px] flex-1">
                <KeyRound className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="password"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="Dán Gemini API Key..."
                  className="w-full rounded-xl border border-amber-500/40 bg-slate-950 py-2 pl-8 pr-3 text-slate-100 outline-none"
                />
              </div>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              {sourceMode === 'image' && (
                <>
                  <button
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 font-semibold text-slate-200 hover:border-sky-400"
                  >
                    <Upload className="h-3.5 w-3.5 text-sky-400" />
                    Tải ảnh lên
                  </button>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadImage(f);
                      e.target.value = '';
                    }}
                  />
                </>
              )}

              <button
                onClick={handleTranslateCurrent}
                disabled={!activeOriginalUrl || Boolean(progress)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-4 py-2 font-bold text-white shadow-lg shadow-sky-500/20 transition hover:brightness-110 disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" />
                {sourceMode === 'image' ? 'Dịch Ảnh Ngay' : 'Dịch Trang Này'}
              </button>

              {sourceMode === 'doc' && doc && doc.pages.length > 1 && (
                <button
                  onClick={handleTranslateWholeBook}
                  disabled={Boolean(progress)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-2 font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-40"
                >
                  <BookOpen className="h-4 w-4" />
                  Dịch Cả Sách ({doc.pages.length} trang)
                </button>
              )}
            </div>
          </div>

          {/* Secondary options bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
            <div className="flex flex-wrap items-center gap-4">
              {sourceMode === 'doc' && doc && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Trang PDF:</span>
                  <select
                    value={selectedPageIdx}
                    onChange={(e) => {
                      setSelectedPageIdx(Number(e.target.value));
                      setTranslatedImageUrl(null);
                      setTranslatedBlocks([]);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200"
                  >
                    {doc.pages.map((p, idx) => (
                      <option key={p.id} value={idx}>
                        Trang {p.pageNumber} ({p.textBlocks?.length || 0} khối chữ)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                <input
                  type="checkbox"
                  checked={showOriginal}
                  onChange={(e) => setShowOriginal(e.target.checked)}
                  className="h-4 w-4 accent-sky-500"
                />
                Hiện bản gốc song song
              </label>

              {sourceMode === 'doc' && (
                <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={forceOcr}
                    onChange={(e) => setForceOcr(e.target.checked)}
                    className="h-4 w-4 accent-sky-500"
                  />
                  Bắt buộc quét OCR (dùng cho PDF scan/ảnh)
                </label>
              )}

              <div className="flex items-center gap-2 text-slate-400">
                <span>Tỷ lệ cỡ chữ dịch: {Math.round(fontScale * 100)}%</span>
                <input
                  type="range"
                  min={0.75}
                  max={1.3}
                  step={0.05}
                  value={fontScale}
                  onChange={async (e) => {
                    const nextScale = Number(e.target.value);
                    setFontScale(nextScale);
                    if (activeOriginalUrl && translatedBlocks.length > 0) {
                      const r = await renderTranslatedImageOverlay(
                        activeOriginalUrl,
                        translatedBlocks,
                        { fontScale: nextScale }
                      );
                      setTranslatedImageUrl(r.dataUrl);
                    }
                  }}
                  className="w-24 accent-sky-500"
                />
              </div>
            </div>

            {translatedImageUrl && (
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyTranslatedText}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:border-sky-400"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? 'Đã sao chép' : 'Sao chép văn bản'}
                </button>
                <button
                  onClick={handleDownloadTranslatedImage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải bản dịch (.png)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Progress / Error */}
        {progress && (
          <div className="rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4 text-xs">
            <div className="flex justify-between text-sky-200">
              <span>{progress.label}</span>
              <span className="font-bold">{progress.percent}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-sky-400 transition-all"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Visual Split-Screen Stage (Google Translate Image Style!) */}
        {!activeOriginalUrl ? (
          <div
            onClick={() =>
              sourceMode === 'image' ? imageInputRef.current?.click() : undefined
            }
            className="cursor-pointer rounded-3xl border-2 border-dashed border-slate-700 bg-slate-900/60 p-14 text-center transition hover:border-sky-400/70"
          >
            <ScanText className="mx-auto h-12 w-12 text-sky-400" />
            <h2 className="mt-3 text-base font-bold text-white">
              {sourceMode === 'image'
                ? 'Tải lên hình ảnh bất kỳ để dịch đè khớp vị trí như Google Dịch'
                : 'Chưa có tài liệu PDF đang mở'}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-400">
              {sourceMode === 'image'
                ? 'Hỗ trợ ảnh chụp màn hình game, infographic, tài liệu tiếng Anh/Trung/Nhật/Hàn (.JPG, .PNG, .WebP).'
                : 'Hãy tải tệp PDF hoặc chuyển sang chế độ "Dịch Hình Ảnh" ở góc trên bên phải.'}
            </p>
          </div>
        ) : (
          <div
            className={`grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 ${
              showOriginal ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {showOriginal && (
              <div className="flex flex-col">
                <span className="mb-2 text-xs font-semibold text-slate-400">
                  Bản gốc
                </span>
                <div className="flex flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2">
                  <img
                    src={activeOriginalUrl}
                    alt="Bản gốc"
                    className="max-h-[60vh] w-auto object-contain"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-sky-300">
                  Bản dịch ({LANGUAGES.find((l) => l.code === targetLang)?.label})
                </span>
                {translatedBlocks.length > 0 && (
                  <span className="text-[11px] text-emerald-400">
                    Đã khớp {translatedBlocks.length} vùng chữ
                  </span>
                )}
              </div>
              <div className="flex flex-1 items-center justify-center overflow-hidden rounded-xl border border-sky-500/30 bg-slate-950 p-2">
                {translatedImageUrl ? (
                  <img
                    src={translatedImageUrl}
                    alt="Bản dịch"
                    className="max-h-[60vh] w-auto object-contain"
                  />
                ) : (
                  <div className="py-20 text-center text-xs text-slate-500">
                    <Languages className="mx-auto mb-2 h-8 w-8 text-slate-600" />
                    Nhấn nút <strong className="text-sky-300">Dịch Ngay</strong> ở thanh trên
                    để tạo bản dịch đè khớp vị trí
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Editable Line-by-Line Translation Refinement Table */}
        {translatedBlocks.length > 0 && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-300">
                <RefreshCw className="h-3.5 w-3.5" />
                Tinh chỉnh trực tiếp từng dòng dịch (Ảnh cập nhật tức thì)
              </h3>
              <span className="text-[11px] text-slate-500">
                {translatedBlocks.length} đoạn văn bản
              </span>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1 text-xs">
              {translatedBlocks.map((blk, i) => (
                <div
                  key={blk.id}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 md:grid-cols-2"
                >
                  <div className="text-slate-400">
                    <span className="mr-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                      #{i + 1}
                    </span>
                    {blk.originalText}
                  </div>
                  <input
                    type="text"
                    value={blk.translatedText}
                    onChange={(e) =>
                      handleUpdateBlockTranslation(blk.id, e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-sky-100 outline-none focus:border-sky-400"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
