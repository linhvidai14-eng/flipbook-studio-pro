import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  Shield,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ZALO_GROUP_URL,
  deleteVipKey,
  generateNewVipKey,
  getAllUsers,
  getAllVipKeys,
  saveAllUsers,
  type AppUserAccount,
  type UserRole,
  type VipLicenseKey,
} from '../lib/authStore';

export const AdminUsersPanel: React.FC = () => {
  const [users, setUsers] = useState<AppUserAccount[]>(() => getAllUsers());
  const [keys, setKeys] = useState<VipLicenseKey[]>(() => getAllVipKeys());
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newDisplay, setNewDisplay] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('member');
  const [newLimit, setNewLimit] = useState('10');
  const [keyLabel, setKeyLabel] = useState('Key nhóm Zalo');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = () => {
    setUsers(getAllUsers());
    setKeys(getAllVipKeys());
  };

  const handleCreateSubAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newUsername.trim().toLowerCase();
    if (clean.length < 3 || newPassword.length < 3) {
      setMsg('ID và mật khẩu cần tối thiểu 3 ký tự.');
      return;
    }
    const existing = getAllUsers();
    if (existing.some((u) => u.username.toLowerCase() === clean)) {
      setMsg(`Tài khoản "${clean}" đã tồn tại!`);
      return;
    }
    const isUnlimited = newRole === 'vip' || newRole === 'test' || newRole === 'admin';
    const created: AppUserAccount = {
      id: `acc_${Date.now().toString(36)}`,
      username: clean,
      password: newPassword,
      displayName: newDisplay.trim() || newUsername.trim(),
      role: newRole,
      dailyLimit: isUnlimited ? null : Math.max(1, parseInt(newLimit, 10) || 10),
      active: true,
      createdAt: Date.now(),
    };
    saveAllUsers([...existing, created]);
    setNewUsername('');
    setNewPassword('');
    setNewDisplay('');
    setMsg(`Đã tạo tài khoản con "${created.username}" thành công!`);
    refresh();
  };

  const handleToggleUnlimited = (u: AppUserAccount) => {
    if (u.username === 'admin') return;
    const next = getAllUsers().map((item) => {
      if (item.id !== u.id) return item;
      const makeUnlimited = item.dailyLimit !== null;
      return {
        ...item,
        role: makeUnlimited ? ('vip' as UserRole) : ('member' as UserRole),
        dailyLimit: makeUnlimited ? null : 10,
      };
    });
    saveAllUsers(next);
    refresh();
  };

  const handleToggleLock = (u: AppUserAccount) => {
    if (u.username === 'admin') return;
    const next = getAllUsers().map((item) =>
      item.id === u.id ? { ...item, active: !item.active } : item
    );
    saveAllUsers(next);
    refresh();
  };

  const handleDeleteUser = (u: AppUserAccount) => {
    if (u.username === 'admin' || u.username === 'test') return;
    const next = getAllUsers().filter((item) => item.id !== u.id);
    saveAllUsers(next);
    setMsg(`Đã xóa tài khoản "${u.username}".`);
    refresh();
  };

  const handleCreateKey = () => {
    const k = generateNewVipKey(keyLabel.trim() || 'Key VIP Zalo');
    setMsg(`Đã tạo mã Key mới: ${k.code}`);
    refresh();
  };

  const copyText = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
              <Shield className="h-3.5 w-3.5" />
              Bảng Quản Trị Tài Khoản Con & Key VIP (Chỉ dành cho Admin)
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Quản Lý Người Dùng ({users.length}) & Mã Kích Hoạt Zalo
            </h1>
          </div>
          <a
            href={ZALO_GROUP_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
          >
            Mở Nhóm Zalo Phát Key
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {msg && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
            {msg}
          </div>
        )}

        {/* Create Sub-Account Form */}
        <form
          onSubmit={handleCreateSubAccount}
          className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 text-xs"
        >
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
            <UserPlus className="h-4 w-4 text-amber-400" />
            Tạo tài khoản con mới
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <input
              type="text"
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="ID đăng nhập"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-amber-400"
            />
            <input
              type="text"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mật khẩu"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-amber-400"
            />
            <input
              type="text"
              value={newDisplay}
              onChange={(e) => setNewDisplay(e.target.value)}
              placeholder="Tên hiển thị"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-amber-400"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200"
            >
              <option value="member">Thành viên (Giới hạn/ngày)</option>
              <option value="vip">VIP (Không giới hạn)</option>
              <option value="test">Test (Không giới hạn, ẩn Admin)</option>
            </select>
            <input
              type="number"
              min={1}
              max={999}
              disabled={newRole !== 'member'}
              value={newLimit}
              onChange={(e) => setNewLimit(e.target.value)}
              placeholder="Lượt/ngày"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white disabled:opacity-40"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 font-bold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" />
              Tạo User
            </button>
          </div>
        </form>

        {/* Sub-Accounts Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Users className="h-4 w-4 text-violet-400" />
              Danh sách tài khoản hệ thống
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">ID / Tên</th>
                  <th className="px-4 py-3">Mật khẩu</th>
                  <th className="px-4 py-3">Vai trò</th>
                  <th className="px-4 py-3">Hạn mức / ngày</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <p className="font-bold text-white">{u.username}</p>
                      <p className="text-[11px] text-slate-400">{u.displayName}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">{u.password}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          u.role === 'admin'
                            ? 'bg-amber-500/20 text-amber-300'
                            : u.role === 'vip' || u.role === 'test'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-300">
                      {u.dailyLimit === null
                        ? 'Không giới hạn ∞'
                        : `${u.dailyLimit} lượt / tính năng`}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[11px] font-semibold ${
                          u.active ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {u.active ? 'Đang hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {u.username !== 'admin' && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleToggleUnlimited(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-amber-300 hover:border-amber-400"
                            title="Chuyển đổi Không giới hạn / 10 lượt"
                          >
                            <Crown className="h-3 w-3" />
                            {u.dailyLimit === null ? 'Đặt 10/ngày' : 'Lên VIP ∞'}
                          </button>
                          <button
                            onClick={() => handleToggleLock(u)}
                            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
                            title={u.active ? 'Khóa tài khoản' : 'Mở khóa'}
                          >
                            {u.active ? (
                              <Lock className="h-3.5 w-3.5" />
                            ) : (
                              <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                          </button>
                          {u.username !== 'test' && (
                            <button
                              onClick={() => handleDeleteUser(u)}
                              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-rose-400 hover:bg-rose-500/20"
                              title="Xóa tài khoản"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* VIP Key Generator */}
        <div className="rounded-2xl border border-sky-500/30 bg-slate-900/80 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-sky-300">
                <KeyRound className="h-4 w-4" />
                Tạo & Quản Lý Key VIP Không Giới Hạn (Gửi Nhóm Zalo)
              </h2>
              <p className="mt-0.5 text-slate-400">
                Sinh mã Key mới để gửi cho thành viên trong nhóm Zalo kích hoạt dùng không giới
                hạn.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder="Ghi chú cho Key..."
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none"
              />
              <button
                onClick={handleCreateKey}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 font-bold text-slate-950 hover:bg-sky-400"
              >
                <Plus className="h-4 w-4" />
                Tạo Key VIP
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {keys.map((k) => (
              <div
                key={k.code}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold text-sky-300">{k.code}</p>
                  <p className="truncate text-[10px] text-slate-400">
                    {k.label} •{' '}
                    {k.multiUse
                      ? 'Dùng chung nhóm'
                      : k.usedBy
                        ? `Đã dùng bởi ${k.usedBy}`
                        : 'Chưa sử dụng'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => copyText(k.code)}
                    className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:text-white"
                    title="Sao chép mã Key"
                  >
                    {copiedCode === k.code ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {!k.multiUse && (
                    <button
                      onClick={() => {
                        deleteVipKey(k.code);
                        refresh();
                      }}
                      className="rounded-lg bg-slate-800 p-1.5 text-rose-400 hover:bg-rose-500/20"
                      title="Xóa Key"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
