import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileDown,
  Gauge,
  Minimize2,
  Sliders,
  Upload,
} from 'lucide-react';
import type {
  BookDocument,
  CompressionOptions,
  CompressionResult,
} from '../types';
import {
  buildPdfFromPages,
  compressPdf,
  downloadBlob,
  formatBytes,
} from '../lib/pdfEngine';
import type { QuotaFeatureKey } from '../lib/authStore';

interface PdfCompressorProps {
  doc: BookDocument | null;
  onOpenCompressedInFlipbook: (bytes: Uint8Array, name: string) => void;
  onCheckQuota?: (feature: QuotaFeatureKey) => boolean;
}

const PRESETS: Array<{
  id: CompressionOptions['preset'];
  title: string;
  desc: string;
  dpi: number;
  quality: number;
  badge: string;
}> = [
  {
    id: 'extreme',
    title: 'Nén Tối Đa',
    desc: 'Phù hợp gửi email, Zalo, lưu trữ gọn nhẹ',
    dpi: 96,
    quality: 0.52,
    badge: 'Giảm 60–85%',
  },
  {
    id: 'balanced',
    title: 'Cân Bằng (Khuyên dùng)',
    desc: 'Chữ rõ nét, ảnh đẹp, dung lượng tối ưu',
    dpi: 144,
    quality: 0.72,
    badge: 'Giảm 40–65%',
  },
  {
    id: 'high',
    title: 'Chất Lượng Cao',
    desc: 'Giữ chi tiết sắc nét cho in ấn & trình chiếu',
    dpi: 196,
    quality: 0.85,
    badge: 'Giảm 20–40%',
  },
];

export const PdfCompressor: React.FC<PdfCompressorProps> = ({
  doc,
  onOpenCompressedInFlipbook,
  onCheckQuota,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [customFile, setCustomFile] = useState<{
    name: string;
    bytes: Uint8Array;
  } | null>(null);

  const [options, setOptions] = useState<CompressionOptions>({
    preset: 'balanced',
    dpi: 144,
    quality: 0.72,
    grayscale: false,
    stripMetadata: true,
  });

  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(
    null
  );
  const [result, setResult] = useState<CompressionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeSourceName = customFile?.name || doc?.fileName || null;
  const activeSourceSize =
    customFile?.bytes.byteLength || doc?.pdfBytes?.byteLength || doc?.fileSize || 0;

  const handleSelectPreset = (p: (typeof PRESETS)[number]) => {
    setOptions((prev) => ({
      ...prev,
      preset: p.id,
      dpi: p.dpi,
      quality: p.quality,
    }));
  };

  const handleUploadLocalPdf = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    setCustomFile({ name: file.name, bytes });
    setResult(null);
    setError(null);
  };

  const handleCompress = async () => {
    if (onCheckQuota && !onCheckQuota('pdf_compress')) return;
    setError(null);
    setResult(null);
    try {
      let bytesToCompress = customFile?.bytes || doc?.pdfBytes;
      if (!bytesToCompress && doc?.pages.length) {
        setProgress({ percent: 5, label: 'Đang dựng dữ liệu PDF từ sách hiện tại...' });
        bytesToCompress = await buildPdfFromPages(doc.pages);
      }
      if (!bytesToCompress) {
        setError('Vui lòng tải lên một tệp PDF hoặc mở sách trước khi nén.');
        return;
      }

      const res = await compressPdf(bytesToCompress, options, (percent, label) => {
        setProgress({ percent, label });
      });
      setResult(res);
    } catch (err) {
      setError(
        `Không thể nén PDF: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`
      );
    } finally {
      setProgress(null);
    }
  };

  const handleDownloadResult = () => {
    if (!result) return;
    const base = (activeSourceName || 'document.pdf').replace(/\.pdf$/i, '');
    const blob = new Blob([result.bytes.slice().buffer], { type: 'application/pdf' });
    downloadBlob(blob, `${base}-compressed.pdf`);
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Minimize2 className="h-3.5 w-3.5" />
              Giảm Dung Lượng PDF Thông Minh
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Tối Ưu & Nén Tệp PDF Cục Bộ
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Tái mã hóa thông minh bằng Mozilla PDF.js + pdf-lib Object Streams. Giảm mạnh
              dung lượng mà không gửi tệp lên máy chủ.
            </p>
          </div>

          <div>
            <button
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/60 hover:bg-slate-800/80"
            >
              <Upload className="h-4 w-4 text-emerald-400" />
              Chọn tệp PDF khác
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadLocalPdf(f);
              }}
            />
          </div>
        </div>

        {/* Active File Card */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          {activeSourceName ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <FileDown className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{activeSourceName}</p>
                  <p className="text-xs text-slate-400">
                    Dung lượng hiện tại:{' '}
                    <span className="font-semibold text-slate-200">
                      {formatBytes(activeSourceSize)}
                    </span>
                    {customFile ? ' • Tệp PDF riêng' : ' • Tài liệu đang mở trong studio'}
                  </p>
                </div>
              </div>
              {customFile && doc && (
                <button
                  onClick={() => {
                    setCustomFile(null);
                    setResult(null);
                  }}
                  className="text-xs text-amber-400 hover:underline"
                >
                  Dùng lại tài liệu đang mở ({doc.title})
                </button>
              )}
            </div>
          ) : (
            <div
              onClick={() => inputRef.current?.click()}
              className="cursor-pointer rounded-xl border-2 border-dashed border-slate-700 p-8 text-center transition hover:border-emerald-400/60"
            >
              <Upload className="mx-auto h-8 w-8 text-slate-500" />
              <p className="mt-2 text-sm font-medium text-slate-300">
                Chưa có tệp PDF nào — Nhấp để tải tệp PDF cần nén
              </p>
            </div>
          )}
        </div>

        {/* Presets Grid */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {PRESETS.map((p) => {
            const active = options.preset === p.id;
            return (
              <button
                key={p.id}
                onClick={() => handleSelectPreset(p)}
                className={`rounded-2xl border p-4 text-left transition ${
                  active
                    ? 'border-emerald-400 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
                    : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">{p.title}</span>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    {p.badge}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{p.desc}</p>
                <p className="mt-2.5 text-[11px] font-medium text-slate-500">
                  {p.dpi} DPI • Chất lượng JPEG {Math.round(p.quality * 100)}%
                </p>
              </button>
            );
          })}
        </div>

        {/* Fine-tune Controls */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <Sliders className="h-4 w-4 text-emerald-400" />
            Tùy chỉnh chuyên sâu
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-slate-300">Độ phân giải trang (DPI)</span>
                <span className="font-semibold text-emerald-400">{options.dpi} DPI</span>
              </div>
              <input
                type="range"
                min={72}
                max={240}
                step={12}
                value={options.dpi}
                onChange={(e) =>
                  setOptions({
                    ...options,
                    preset: 'custom',
                    dpi: Number(e.target.value),
                  })
                }
                className="w-full accent-emerald-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                <span>72 DPI (Rất nhẹ)</span>
                <span>144 DPI (Chuẩn màn hình)</span>
                <span>240 DPI (Sắc nét)</span>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-slate-300">Chất lượng nén hình ảnh</span>
                <span className="font-semibold text-emerald-400">
                  {Math.round(options.quality * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.3}
                max={0.95}
                step={0.05}
                value={options.quality}
                onChange={(e) =>
                  setOptions({
                    ...options,
                    preset: 'custom',
                    quality: Number(e.target.value),
                  })
                }
                className="w-full accent-emerald-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                <span>30% (Siêu nhỏ)</span>
                <span>70% (Tối ưu)</span>
                <span>95% (Gần như gốc)</span>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-6 border-t border-slate-800 pt-4 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={options.grayscale}
                onChange={(e) =>
                  setOptions({ ...options, grayscale: e.target.checked })
                }
                className="h-4 w-4 accent-emerald-500"
              />
              Chuyển sang Đen Trắng (Grayscale — giảm thêm 25–40% cho tài liệu chữ)
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={options.stripMetadata}
                onChange={(e) =>
                  setOptions({ ...options, stripMetadata: e.target.checked })
                }
                className="h-4 w-4 accent-emerald-500"
              />
              Xóa siêu dữ liệu thừa (Strip Metadata)
            </label>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <button
              onClick={handleCompress}
              disabled={!activeSourceName || Boolean(progress)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              <Gauge className="h-4 w-4" />
              {progress ? 'Đang nén tài liệu...' : 'Bắt Đầu Giảm Dung Lượng PDF'}
            </button>
          </div>

          {progress && (
            <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
              <div className="flex justify-between text-emerald-300">
                <span>{progress.label}</span>
                <span className="font-semibold">{progress.percent}%</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </div>
          )}
        </div>

        {/* Compression Results & Visual Comparison */}
        {result && (
          <div className="rounded-2xl border border-emerald-500/40 bg-slate-900/90 p-6 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-8 w-8 text-emerald-400" />
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Nén PDF thành công! ({result.pageCount} trang)
                  </h3>
                  <p className="text-xs text-slate-400">
                    {result.savingsPercent > 0
                      ? `Đã tiết kiệm được ${result.savingsPercent}% dung lượng tệp.`
                      : 'Tệp gốc đã được tối ưu rất chặt; bạn có thể giảm DPI/chất lượng hơn nữa để nén sâu hơn.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleDownloadResult}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" />
                  Tải PDF Đã Nén ({formatBytes(result.compressedSize)})
                </button>
                <button
                  onClick={() =>
                    onOpenCompressedInFlipbook(
                      result.bytes,
                      `${(activeSourceName || 'book').replace(/\.pdf$/i, '')}-compressed.pdf`
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
                >
                  <BookOpen className="h-4 w-4" />
                  Mở Trong Sách Lật Trang
                </button>
              </div>
            </div>

            {/* Size Comparison Bar */}
            <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl bg-slate-950/70 p-4 sm:grid-cols-3">
              <div>
                <span className="text-[11px] text-slate-500">Dung lượng gốc</span>
                <p className="mt-1 text-xl font-bold text-slate-300">
                  {formatBytes(result.originalSize)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <ArrowRight className="hidden h-5 w-5 text-emerald-400 sm:block" />
                <div>
                  <span className="text-[11px] text-slate-500">Sau khi nén</span>
                  <p className="mt-1 text-xl font-bold text-emerald-400">
                    {formatBytes(result.compressedSize)}
                  </p>
                </div>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">Tỷ lệ giảm</span>
                <p className="mt-1 text-xl font-bold text-amber-400">
                  {result.savingsPercent > 0
                    ? `-${result.savingsPercent}%`
                    : `${Math.abs(result.savingsPercent)}%`}
                </p>
              </div>
            </div>

            {/* Side-by-side Page 1 Visual Preview */}
            {result.previewOriginalUrl && result.previewCompressedUrl && (
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <p className="mb-2 text-xs font-medium text-slate-400">
                    Xem trước Trang 1 — Gốc
                  </p>
                  <img
                    src={result.previewOriginalUrl}
                    alt="Gốc"
                    className="mx-auto max-h-64 rounded bg-white object-contain"
                  />
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-slate-950/60 p-3">
                  <p className="mb-2 text-xs font-medium text-emerald-300">
                    Xem trước Trang 1 — Đã nén ({options.dpi} DPI,{' '}
                    {Math.round(options.quality * 100)}%)
                  </p>
                  <img
                    src={result.previewCompressedUrl}
                    alt="Đã nén"
                    className="mx-auto max-h-64 rounded bg-white object-contain"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
