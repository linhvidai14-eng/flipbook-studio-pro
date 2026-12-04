import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileCode2,
  FileImage,
  FileJson,
  FileText,
  FileType2,
  Images,
  Upload,
} from 'lucide-react';
import type { BookDocument, FlipbookSettings } from '../types';
import {
  convertImagesToPdf,
  exportBookToDocx,
  exportBookToJson,
  exportBookToMarkdown,
  exportBookToTxt,
  exportPagesToImages,
} from '../lib/converterEngine';
import { exportStandaloneFlipbookHtml } from '../lib/flipbookExporter';
import {
  downloadBlob,
  loadPdfToBook,
  loadTextDocumentToBook,
} from '../lib/pdfEngine';
import { loadPptxToBook } from '../lib/pptxEngine';
import type { QuotaFeatureKey } from '../lib/authStore';

interface FormatConverterProps {
  doc: BookDocument | null;
  settings: FlipbookSettings;
  onLoadConvertedBook: (newDoc: BookDocument) => void;
  onCheckQuota?: (feature: QuotaFeatureKey) => boolean;
}

export const FormatConverter: React.FC<FormatConverterProps> = ({
  doc,
  settings,
  onLoadConvertedBook,
  onCheckQuota,
}) => {
  const imgInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const [imgFormat, setImgFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>(
    'image/png'
  );
  const [imgScale, setImgScale] = useState(1);

  const [imgToPdfFiles, setImgToPdfFiles] = useState<File[]>([]);
  const [pageSize, setPageSize] = useState<'auto' | 'a4' | 'letter'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [marginPt, setMarginPt] = useState(24);

  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(
    null
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const runTask = async (fn: () => Promise<void>, doneText: string) => {
    if (onCheckQuota && !onCheckQuota('convert')) return;
    setStatusMsg(null);
    try {
      await fn();
      setStatusMsg(doneText);
    } catch (err) {
      setStatusMsg(
        `Lỗi chuyển đổi: ${err instanceof Error ? err.message : 'Không xác định'}`
      );
    } finally {
      setProgress(null);
    }
  };

  const handleImagesToPdf = async (openInFlipbook: boolean) => {
    if (!imgToPdfFiles.length) return;
    await runTask(async () => {
      const pdfBytes = await convertImagesToPdf(
        imgToPdfFiles,
        { pageSize, orientation, marginPt },
        (percent, label) => setProgress({ percent, label })
      );
      if (openInFlipbook) {
        const newDoc = await loadPdfToBook(
          { bytes: pdfBytes, name: `Bo-Anh-${imgToPdfFiles.length}-trang.pdf` },
          (percent, label) => setProgress({ percent, label })
        );
        onLoadConvertedBook(newDoc);
      } else {
        const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
        downloadBlob(blob, `images-to-pdf-${imgToPdfFiles.length}-trang.pdf`);
      }
    }, openInFlipbook ? 'Đã chuyển đổi ảnh sang Sách Lật Trang!' : 'Đã xuất tệp PDF từ bộ ảnh thành công!');
  };

  const handleOfficeDocConvert = async (file: File, openFlipbook: boolean) => {
    await runTask(async () => {
      const isPptx = file.name.toLowerCase().endsWith('.pptx');
      const newDoc = isPptx
        ? await loadPptxToBook(file, (percent, label) =>
            setProgress({ percent, label })
          )
        : await loadTextDocumentToBook(file, (percent, label) =>
            setProgress({ percent, label })
          );
      if (openFlipbook) {
        onLoadConvertedBook(newDoc);
      } else if (newDoc.pdfBytes) {
        const blob = new Blob([newDoc.pdfBytes.slice().buffer], {
          type: 'application/pdf',
        });
        downloadBlob(blob, `${file.name.replace(/\.[^.]+$/, '')}.pdf`);
      }
    }, openFlipbook ? `Đã chuyển ${file.name} thành Sách Lật Trang!` : `Đã chuyển ${file.name} sang tệp PDF!`);
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Trung Tâm Chuyển Đổi Định Dạng Đa Năng
          </div>
          <h1 className="mt-2 text-2xl font-bold text-white">
            Chuyển Đổi PDF, Hình Ảnh, Word, Markdown & Sách Lật Trang
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Tất cả bộ chuyển đổi chạy trực tiếp trên trình duyệt — nhanh, không giới hạn lượt
            và bảo mật tuyệt đối.
          </p>
        </div>

        {/* Live Progress / Toast */}
        {progress && (
          <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-4 text-xs">
            <div className="flex justify-between text-cyan-200">
              <span>{progress.label}</span>
              <span className="font-bold">{progress.percent}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Section 1: Export FROM current active Book/PDF */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            1. Chuyển đổi từ tài liệu đang mở{' '}
            {doc ? `(${doc.title} — ${doc.pages.length} trang)` : '(Chưa mở tài liệu)'}
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* PDF -> Images */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
                  <FileImage className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    PDF / Sách → Ảnh (PNG / JPG / WebP)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Xuất từng trang thành ảnh sắc nét (tự nén .ZIP nếu nhiều trang)
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block text-slate-400">Định dạng ảnh</label>
                  <select
                    value={imgFormat}
                    onChange={(e) =>
                      setImgFormat(
                        e.target.value as 'image/png' | 'image/jpeg' | 'image/webp'
                      )
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-200 outline-none"
                  >
                    <option value="image/png">PNG (Không nén mất dữ liệu)</option>
                    <option value="image/jpeg">JPG (Nhẹ, phổ biến)</option>
                    <option value="image/webp">WebP (Siêu nhẹ hiện đại)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">
                    Tỷ lệ kích thước ({Math.round(imgScale * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={1.5}
                    step={0.25}
                    value={imgScale}
                    onChange={(e) => setImgScale(Number(e.target.value))}
                    className="mt-2 w-full accent-cyan-500"
                  />
                </div>
              </div>

              <button
                disabled={!doc || Boolean(progress)}
                onClick={() =>
                  doc &&
                  runTask(
                    () =>
                      exportPagesToImages(
                        doc.pages,
                        {
                          format: imgFormat,
                          quality: 0.92,
                          scale: imgScale,
                          baseName:
                            doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) ||
                            'book',
                        },
                        (percent, label) => setProgress({ percent, label })
                      ),
                    'Đã xuất toàn bộ trang sang định dạng ảnh thành công!'
                  )
                }
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                Xuất Chuỗi Ảnh ({imgFormat.split('/')[1].toUpperCase()})
              </button>
            </div>

            {/* PDF -> Word DOCX */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
                  <FileType2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    PDF → Microsoft Word (.docx)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Tạo tệp Word chỉnh sửa được bằng thư viện dolanmiu/docx
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-slate-400">
                Trích xuất nội dung từng trang, tự động phân đoạn, tạo tiêu đề trang và giữ
                ngắt trang chuẩn để biên tập lại trong Microsoft Word hoặc Google Docs.
              </p>
              <button
                disabled={!doc || Boolean(progress)}
                onClick={() =>
                  doc &&
                  runTask(
                    () =>
                      exportBookToDocx(doc, (percent, label) =>
                        setProgress({ percent, label })
                      ),
                    'Đã xuất tệp Microsoft Word (.docx) thành công!'
                  )
                }
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-blue-400 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                Chuyển Sang Word (.docx)
              </button>
            </div>

            {/* Quick Text / Markdown / JSON / HTML Flipbook Exports */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 md:col-span-2">
              <h3 className="text-sm font-bold text-white">
                Xuất nhanh định dạng Văn bản, Dữ liệu & Sách Lật Trang HTML
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <button
                  disabled={!doc}
                  onClick={() => {
                    if (!doc) return;
                    exportBookToMarkdown(doc);
                    setStatusMsg('Đã tải xuống tệp Markdown (.md).');
                  }}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/60 disabled:opacity-40"
                >
                  <FileText className="h-5 w-5 text-amber-400" />
                  PDF → Markdown (.md)
                </button>

                <button
                  disabled={!doc}
                  onClick={() => {
                    if (!doc) return;
                    exportBookToTxt(doc);
                    setStatusMsg('Đã tải xuống tệp văn bản thuần (.txt).');
                  }}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/60 disabled:opacity-40"
                >
                  <FileText className="h-5 w-5 text-emerald-400" />
                  PDF → Văn bản (.txt)
                </button>

                <button
                  disabled={!doc}
                  onClick={() => {
                    if (!doc) return;
                    exportBookToJson(doc);
                    setStatusMsg('Đã tải xuống dữ liệu có cấu trúc (.json).');
                  }}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 text-xs font-semibold text-slate-200 transition hover:border-amber-400/60 disabled:opacity-40"
                >
                  <FileJson className="h-5 w-5 text-purple-400" />
                  PDF → Dữ liệu (.json)
                </button>

                <button
                  disabled={!doc || Boolean(progress)}
                  onClick={() =>
                    doc &&
                    runTask(async () => {
                      await exportStandaloneFlipbookHtml(
                        doc,
                        settings,
                        undefined,
                        (percent, label) => setProgress({ percent, label })
                      );
                    }, 'Đã xuất tệp Sách Lật Trang HTML độc lập!')
                  }
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-40"
                >
                  <FileCode2 className="h-5 w-5 text-amber-400" />
                  PDF → Flipbook (.html)
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Convert TO PDF & Flipbook */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            2. Chuyển đổi tài liệu ngoài → PDF & Sách Lật Trang
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Multiple Images -> PDF / Flipbook */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Images className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Nhiều Ảnh (JPG / PNG / WebP) → PDF
                  </h3>
                  <p className="text-xs text-slate-400">
                    Gom album ảnh thành 1 file PDF khổ chuẩn hoặc sách lật trang
                  </p>
                </div>
              </div>

              <div
                onClick={() => imgInputRef.current?.click()}
                className="mt-4 cursor-pointer rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/60 p-4 text-center transition hover:border-amber-400/60"
              >
                <Upload className="mx-auto h-6 w-6 text-slate-500" />
                <p className="mt-1.5 text-xs font-medium text-slate-300">
                  {imgToPdfFiles.length > 0
                    ? `Đã chọn ${imgToPdfFiles.length} ảnh (Nhấp để chọn lại)`
                    : 'Nhấp để chọn nhiều tệp ảnh (JPG, PNG, WebP)'}
                </p>
                <input
                  ref={imgInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      setImgToPdfFiles(Array.from(e.target.files));
                    }
                  }}
                />
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <select
                  value={pageSize}
                  onChange={(e) =>
                    setPageSize(e.target.value as 'auto' | 'a4' | 'letter')
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200"
                >
                  <option value="a4">Khổ A4</option>
                  <option value="letter">Khổ Letter</option>
                  <option value="auto">Khớp ảnh gốc</option>
                </select>
                <select
                  value={orientation}
                  onChange={(e) =>
                    setOrientation(e.target.value as 'portrait' | 'landscape')
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200"
                >
                  <option value="portrait">Trang Dọc</option>
                  <option value="landscape">Trang Ngang</option>
                </select>
                <select
                  value={marginPt}
                  onChange={(e) => setMarginPt(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200"
                >
                  <option value={0}>Không lề</option>
                  <option value={24}>Lề vừa</option>
                  <option value={48}>Lề rộng</option>
                </select>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  disabled={!imgToPdfFiles.length || Boolean(progress)}
                  onClick={() => handleImagesToPdf(false)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải PDF
                </button>
                <button
                  disabled={!imgToPdfFiles.length || Boolean(progress)}
                  onClick={() => handleImagesToPdf(true)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-40"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Tạo Sách Lật
                </button>
              </div>
            </div>

            {/* Word (.docx) / Markdown / TXT -> PDF & Flipbook */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400">
                  <FileType2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    PowerPoint (.pptx) / Word (.docx) / Markdown → PDF & Sách Lật
                  </h3>
                  <p className="text-xs text-slate-400">
                    Kết xuất slide PowerPoint & dàn trang Word/MD thành sách lật trang
                  </p>
                </div>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-slate-400">
                Chọn bất kỳ tệp <code className="text-amber-300">.pptx</code>,{' '}
                <code className="text-violet-300">.docx</code>,{' '}
                <code className="text-violet-300">.md</code> hoặc{' '}
                <code className="text-violet-300">.txt</code> nào — công cụ sẽ dựng trực tiếp
                từng slide/trang sang sách lật trang chuyên nghiệp và tệp PDF.
              </p>

              <input
                ref={docInputRef}
                type="file"
                accept=".pptx,.docx,.md,.markdown,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleOfficeDocConvert(f, true);
                  e.target.value = '';
                }}
              />

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  disabled={Boolean(progress)}
                  onClick={() => docInputRef.current?.click()}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-violet-400 disabled:opacity-40"
                >
                  <Upload className="h-4 w-4" />
                  Chọn File (.pptx / .docx / .md / .txt) → Mở Sách Lật Trang
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
