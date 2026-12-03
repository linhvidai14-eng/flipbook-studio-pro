import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  Edit3,
  FolderOpen,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Check,
  X,
} from 'lucide-react';
import type { HistoryEntryMeta } from '../types';
import { formatBytes } from '../lib/pdfEngine';

interface WorkHistoryProps {
  items: HistoryEntryMeta[];
  activeDocId?: string;
  onOpenItem: (id: string) => void;
  onTogglePin: (id: string) => void;
  onRenameItem: (id: string, newTitle: string) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onUploadClick: () => void;
  onLoadSample: () => void;
}

const SOURCE_BADGES: Record<
  HistoryEntryMeta['sourceType'],
  { label: string; cls: string }
> = {
  pdf: { label: 'PDF', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  pptx: { label: 'PPTX', cls: 'bg-orange-500/20 text-orange-300 border-orange-500/40' },
  images: { label: 'Ảnh', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
  docx: { label: 'Word', cls: 'bg-blue-500/20 text-blue-300 border-blue-500/40' },
  markdown: { label: 'MD/TXT', cls: 'bg-violet-500/20 text-violet-300 border-violet-500/40' },
  sample: { label: 'Mẫu', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
};

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return new Date(ts).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const WorkHistory: React.FC<WorkHistoryProps> = ({
  items,
  activeDocId,
  onOpenItem,
  onTogglePin,
  onRenameItem,
  onDeleteItem,
  onClearAll,
  onUploadClick,
  onLoadSample,
}) => {
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | HistoryEntryMeta['sourceType']>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filterType !== 'all' && item.sourceType !== filterType) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.fileName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, query, filterType]);

  const totalSize = useMemo(
    () => items.reduce((sum, item) => sum + (item.fileSize || 0), 0),
    [items]
  );

  const startRename = (item: HistoryEntryMeta) => {
    setEditingId(item.id);
    setEditingTitle(item.title);
  };

  const commitRename = () => {
    if (editingId && editingTitle.trim()) {
      onRenameItem(editingId, editingTitle.trim());
    }
    setEditingId(null);
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              Thư Viện & Lịch Sử Làm Việc Cục Bộ (IndexedDB)
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Tệp Đã Lưu & Mở Nhanh ({items.length})
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Mọi tài liệu PDF, PowerPoint (.pptx), bộ ảnh hoặc sách sau chỉnh sửa đều được tự
              động lưu cục bộ trên máy để mở lại tức thì mà không cần tải lại từ đầu. Tổng bộ nhớ
              tệp: <strong className="text-slate-200">{formatBytes(totalSize)}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onUploadClick}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:brightness-110"
            >
              <Upload className="h-4 w-4" />
              Tải Tệp Mới
            </button>

            {items.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/10 px-3 py-1.5 text-xs">
                  <span className="text-rose-200">Xóa toàn bộ?</span>
                  <button
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="rounded-lg bg-rose-500 px-2 py-0.5 font-bold text-white hover:bg-rose-400"
                  >
                    Đồng ý
                  </button>
                  <button
                    onClick={() => setConfirmClear(false)}
                    className="rounded-lg bg-slate-800 px-2 py-0.5 text-slate-300"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Dọn lịch sử
                </button>
              )
            )}
          </div>
        </div>

        {/* Search & Filter Bar */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm theo tên sách hoặc tên tệp..."
                className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'pdf', label: 'PDF' },
                  { id: 'pptx', label: 'PowerPoint' },
                  { id: 'images', label: 'Ảnh' },
                  { id: 'docx', label: 'Word' },
                  { id: 'markdown', label: 'MD/TXT' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilterType(f.id)}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    filterType === f.id
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-slate-800/80 text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {items.length === 0 ? (
          <div className="rounded-3xl border border-slate-800 bg-slate-900/65 p-12 text-center">
            <FolderOpen className="mx-auto h-12 w-12 text-slate-600" />
            <h2 className="mt-4 text-lg font-bold text-white">
              Chưa có tài liệu nào trong lịch sử
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-400">
              Khi bạn tải lên tệp PDF, PowerPoint (.pptx), bộ ảnh hoặc mở sách mẫu, hệ thống sẽ
              tự động lưu lại vào tủ sách này để mở lại trong 1 giây.
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                onClick={onUploadClick}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950"
              >
                <Upload className="h-4 w-4" />
                Tải tài liệu lên
              </button>
              <button
                onClick={onLoadSample}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-amber-300"
              >
                <Sparkles className="h-4 w-4" />
                Mở Sách Mẫu
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
            Không tìm thấy tài liệu nào khớp với bộ lọc hiện tại.
          </div>
        ) : (
          /* Bookshelf Grid */
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((item) => {
              const badge = SOURCE_BADGES[item.sourceType] || SOURCE_BADGES.pdf;
              const isActive = item.id === activeDocId;

              return (
                <div
                  key={item.id}
                  className={`group flex flex-col overflow-hidden rounded-2xl border bg-slate-900/80 transition ${
                    isActive
                      ? 'border-amber-400 ring-2 ring-amber-500/25'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  {/* Cover Thumbnail */}
                  <div
                    onClick={() => onOpenItem(item.id)}
                    className="relative aspect-[4/3] cursor-pointer overflow-hidden bg-slate-950"
                  >
                    {item.coverUrl ? (
                      <img
                        src={item.coverUrl}
                        alt={item.title}
                        className="h-full w-full object-contain p-2 transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-slate-700">
                        <BookOpen className="h-10 w-10" />
                      </div>
                    )}

                    {/* Top badges */}
                    <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      {isActive && (
                        <span className="rounded-md bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                          Đang mở
                        </span>
                      )}
                    </div>

                    {item.pinned && (
                      <span className="absolute right-2.5 top-2.5 rounded-full bg-amber-500 p-1 text-slate-950 shadow">
                        <Pin className="h-3 w-3" />
                      </span>
                    )}

                    {/* Hover open overlay */}
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60 opacity-0 backdrop-blur-[2px] transition group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg">
                        <BookOpen className="h-4 w-4" />
                        Mở Sách Ngay
                      </span>
                    </div>
                  </div>

                  {/* Metadata */}
                  <div className="flex flex-1 flex-col p-3.5">
                    {editingId === item.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          className="w-full rounded-lg border border-amber-500 bg-slate-950 px-2 py-1 text-xs text-white outline-none"
                        />
                        <button
                          onClick={commitRename}
                          className="rounded-lg bg-emerald-500/20 p-1 text-emerald-300"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="rounded-lg bg-slate-800 p-1 text-slate-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <h3
                        onClick={() => onOpenItem(item.id)}
                        className="cursor-pointer truncate text-sm font-bold text-white hover:text-amber-300"
                        title={item.title}
                      >
                        {item.title}
                      </h3>
                    )}

                    <p className="mt-1 text-[11px] text-slate-400">
                      {item.pageCount} trang • {formatBytes(item.fileSize)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Mở gần nhất: {formatRelativeTime(item.lastOpenedAt)}
                    </p>

                    {/* Footer Actions */}
                    <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2.5">
                      <button
                        onClick={() => onOpenItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500 hover:text-slate-950"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Mở nhanh
                      </button>

                      <div className="flex items-center gap-1 text-slate-400">
                        <button
                          onClick={() => onTogglePin(item.id)}
                          className={`rounded-lg p-1.5 transition hover:bg-slate-800 ${
                            item.pinned ? 'text-amber-400' : 'hover:text-white'
                          }`}
                          title={item.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                        >
                          {item.pinned ? (
                            <PinOff className="h-3.5 w-3.5" />
                          ) : (
                            <Pin className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          onClick={() => startRename(item)}
                          className="rounded-lg p-1.5 transition hover:bg-slate-800 hover:text-white"
                          title="Đổi tên"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteItem(item.id)}
                          className="rounded-lg p-1.5 transition hover:bg-rose-500/20 hover:text-rose-400"
                          title="Xóa khỏi lịch sử"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
