import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Headphones,
  KeyRound,
  Languages,
  Lock,
  Minimize2,
  PenTool,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
} from 'lucide-react';
import {
  ZALO_GROUP_URL,
  activateVipKeyForUser,
  createGuestSession,
  loginAccount,
  registerAccount,
  type AppUserAccount,
} from '../lib/authStore';

interface AuthGateProps {
  onAuthenticated: (user: AppUserAccount) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'key'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [vipKey, setVipKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = loginAccount(username, password);
    if (!res.ok) setError(res.error);
    else onAuthenticated(res.user);
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = registerAccount({ username, password, displayName });
    if (!res.ok) setError(res.error);
    else onAuthenticated(res.user);
  };

  const handleActivateKeyAsGuest = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const guest = createGuestSession();
    const res = activateVipKeyForUser(guest, vipKey);
    if (!res.ok) setError(res.error);
    else onAuthenticated(res.user);
  };

  const handleQuickTrial = () => {
    const guest = createGuestSession();
    onAuthenticated(guest);
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,_#1e293b_0%,_#090e1a_55%,_#020617_100%)] p-4 text-slate-100 sm:p-8">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-stretch gap-6 py-4 lg:grid-cols-12">
        {/* LEFT COLUMN: Onboarding & Feature Guide */}
        <div className="flex flex-col justify-between rounded-3xl border border-slate-800/90 bg-slate-900/75 p-6 shadow-2xl backdrop-blur-xl sm:p-8 lg:col-span-7">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 via-amber-500 to-orange-600 font-serif-display text-2xl font-bold text-slate-950 shadow-lg shadow-amber-500/20">
                F
              </div>
              <div>
                <h1 className="font-serif-display text-2xl font-bold text-white sm:text-3xl">
                  FlipBook Studio Pro
                </h1>
                <p className="text-xs font-medium text-amber-400">
                  Sách Lật Trang 3D • Chỉnh Sửa & Nén PDF • Dịch Ảnh • Giọng Đọc & Podcast AI
                </p>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-relaxed text-slate-300">
              <p className="font-bold text-amber-300">
                📖 Hướng dẫn sử dụng nhanh trong 3 bước:
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                <li>
                  <strong className="text-white">Bước 1 — Tải tài liệu:</strong> Kéo thả hoặc
                  chọn file <strong>PDF, PowerPoint (.pptx), bộ ảnh, Word (.docx)</strong> —
                  hoặc bấm <em>Mở Sách Mẫu</em> để thử ngay.
                </li>
                <li>
                  <strong className="text-white">Bước 2 — Biên tập & Tối ưu:</strong> Chọn
                  kiểu sách lật (2 trang bìa cứng, Tạp chí phẳng, 1 tờ, 3D CoverFlow), nén giảm
                  dung lượng, sửa chữ PDF, che mặt Mosaic, dịch đè ngôn ngữ hoặc tạo giọng đọc
                  Podcast 2 MC.
                </li>
                <li>
                  <strong className="text-white">Bước 3 — Xuất bản & Chia sẻ:</strong> Xuất 1
                  tệp <strong>.HTML độc lập</strong> gửi qua Zalo/Email (chạy tốt trên cả PC &
                  điện thoại iOS/Android) hoặc tải PDF/Word/Ảnh/Audio về máy.
                </li>
              </ol>
            </div>

            {/* 6 Feature Highlight Cards */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                {
                  icon: BookOpen,
                  color: 'text-amber-400',
                  title: 'Sách Lật Trang & Xuất HTML',
                  desc: '4 kiểu lật, Fit màn hình, sửa/xóa trang ngay trong file xuất',
                },
                {
                  icon: PenTool,
                  color: 'text-violet-400',
                  title: 'Chỉnh Sửa PDF Chuyên Sâu',
                  desc: 'Sửa chữ gốc, chèn chữ co kéo, bút Mosaic tròn, kéo thả trang',
                },
                {
                  icon: Minimize2,
                  color: 'text-emerald-400',
                  title: 'Giảm Dung Lượng PDF',
                  desc: 'Nén 40–80% dung lượng, tùy chỉnh DPI, chế độ đen trắng',
                },
                {
                  icon: Languages,
                  color: 'text-sky-400',
                  title: 'Dịch PDF & Ảnh Khớp Vị Trí',
                  desc: 'Tự khớp màu nền/mực giống Google Dịch Hình Ảnh',
                },
                {
                  icon: Headphones,
                  color: 'text-rose-400',
                  title: 'Giọng Đọc Cảm Xúc & Podcast',
                  desc: 'Tối ưu ngắt nghỉ, phát âm tiếng Anh [en:], tải giọng cá nhân',
                },
                {
                  icon: Sparkles,
                  color: 'text-indigo-400',
                  title: 'Tóm Tắt & Đa Định Dạng',
                  desc: 'Tóm tắt offline, lưu lịch sử IndexedDB, chuyển đổi Word/Ảnh',
                },
              ].map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3"
                  >
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${f.color}`} />
                    <div>
                      <p className="text-xs font-bold text-white">{f.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{f.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Zalo Community VIP Banner */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/35 bg-gradient-to-r from-sky-500/15 via-indigo-500/10 to-slate-950 p-4">
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-bold text-sky-300">
                🎁 Nhận Key Kích Hoạt KHÔNG GIỚI HẠN Miễn Phí!
              </p>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Tham gia nhóm cộng đồng Zalo để nhận mã Key mở khóa toàn bộ tính năng không
                giới hạn lượt sử dụng mỗi ngày.
              </p>
            </div>
            <a
              href={ZALO_GROUP_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
            >
              Vào Nhóm Zalo Nhận Key
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* RIGHT COLUMN: Login / Register / Trial / VIP Key */}
        <div className="flex flex-col justify-between rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl backdrop-blur-xl sm:p-8 lg:col-span-5">
          <div>
            {/* Mode Switch Tabs */}
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
              <button
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-lg py-2 font-semibold transition ${
                  mode === 'login'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Đăng Nhập
              </button>
              <button
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`rounded-lg py-2 font-semibold transition ${
                  mode === 'register'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Đăng Ký
              </button>
              <button
                onClick={() => {
                  setMode('key');
                  setError(null);
                }}
                className={`rounded-lg py-2 font-semibold transition ${
                  mode === 'key'
                    ? 'bg-sky-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Nhập Key VIP
              </button>
            </div>

            {/* LOGIN FORM */}
            {mode === 'login' && (
              <form onSubmit={handleLogin} className="mt-5 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-white">Đăng nhập tài khoản</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Thành viên đã đăng ký có <strong>10 lượt / ngày</strong> mỗi tính năng (hoặc
                    không giới hạn với tài khoản VIP / Test / Admin).
                  </p>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">Tên đăng nhập (ID)</label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Nhập ID (VD: admin, test, ...)"
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">Mật khẩu</label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Nhập mật khẩu..."
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>
                </div>

                {error && (
                  <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110"
                >
                  Đăng Nhập Vào Studio
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            )}

            {/* REGISTER FORM */}
            {mode === 'register' && (
              <form onSubmit={handleRegister} className="mt-5 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-white">Đăng ký tài khoản miễn phí</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Mở ngay <strong className="text-emerald-400">10 lượt / ngày</strong> cho mỗi
                    tính năng và hỗ trợ nhập Key VIP bất cứ lúc nào.
                  </p>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">Tên hiển thị</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="VD: Nguyễn Văn A"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Tên đăng nhập (ID)</label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Tối thiểu 3 ký tự (không dấu)"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Mật khẩu</label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tối thiểu 4 ký tự"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                {error && (
                  <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-3 text-sm font-bold text-slate-950 transition hover:brightness-110"
                >
                  <UserPlus className="h-4 w-4" />
                  Tạo Tài Khoản (10 lượt / ngày)
                </button>
              </form>
            )}

            {/* VIP KEY ACTIVATION FORM */}
            {mode === 'key' && (
              <form onSubmit={handleActivateKeyAsGuest} className="mt-5 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    Kích hoạt Key VIP Không Giới Hạn
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Nhập mã Key nhận từ nhóm Zalo để mở khóa sử dụng không giới hạn toàn bộ
                    công cụ.
                  </p>
                </div>

                <div className="text-xs">
                  <label className="mb-1 block text-slate-400">Mã Key VIP</label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-sky-400" />
                    <input
                      type="text"
                      required
                      value={vipKey}
                      onChange={(e) => setVipKey(e.target.value)}
                      placeholder="VD: FLIPBOOK-VIP-2026 hoặc FB-VIP-..."
                      className="w-full rounded-xl border border-sky-500/40 bg-slate-950 py-2.5 pl-9 pr-3 font-mono uppercase text-sky-200 outline-none focus:border-sky-400"
                    />
                  </div>
                </div>

                {error && (
                  <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 py-3 text-sm font-bold text-white transition hover:brightness-110"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Kích Hoạt Không Giới Hạn Ngay
                </button>

                <a
                  href={ZALO_GROUP_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 py-2.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
                >
                  Chưa có Key? Lấy miễn phí trong nhóm Zalo
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </form>
            )}
          </div>

          {/* Quick Trial Footer */}
          <div className="mt-6 border-t border-slate-800 pt-5">
            <button
              onClick={handleQuickTrial}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/90 py-3 text-xs font-bold text-white transition hover:border-amber-400/70 hover:bg-slate-800"
            >
              <Sparkles className="h-4 w-4 text-amber-400" />
              Dùng Thử Ngay Không Cần Đăng Nhập (3 lần / tính năng / ngày)
            </button>

            {/* Tier Summary */}
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[10px]">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                <p className="font-bold text-slate-300">Dùng thử</p>
                <p className="mt-0.5 text-amber-400">3 lần / ngày</p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                <p className="font-bold text-slate-300">Đăng ký Free</p>
                <p className="mt-0.5 text-emerald-400">10 lần / ngày</p>
              </div>
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2">
                <p className="font-bold text-sky-300">Key Zalo VIP</p>
                <p className="mt-0.5 flex items-center justify-center gap-0.5 text-white">
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Không giới hạn
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
