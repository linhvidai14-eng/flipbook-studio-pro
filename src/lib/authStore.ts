export type UserRole = 'admin' | 'test' | 'vip' | 'member' | 'guest';

export type QuotaFeatureKey =
  | 'flipbook_export'
  | 'pdf_compress'
  | 'pdf_edit'
  | 'translate'
  | 'voice'
  | 'convert';

export interface AppUserAccount {
  id: string;
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  dailyLimit: number | null; // null = Unlimited
  active: boolean;
  createdAt: number;
  activatedKey?: string;
}

export interface VipLicenseKey {
  code: string;
  label: string;
  createdAt: number;
  usedBy?: string;
  usedAt?: number;
  multiUse?: boolean;
}

export const ZALO_GROUP_URL = 'https://zalo.me/g/aumzs3jzsgdt6ty0vxri';

const STORAGE_USERS = 'fb_studio_users_v1';
const STORAGE_SESSION = 'fb_studio_session_v1';
const STORAGE_USAGE = 'fb_studio_daily_usage_v1';
const STORAGE_KEYS = 'fb_studio_vip_keys_v1';

const DEFAULT_ACCOUNTS: AppUserAccount[] = [
  {
    id: 'acc_admin',
    username: 'admin',
    password: 'admin@123',
    displayName: 'Quản Trị Viên (Admin)',
    role: 'admin',
    dailyLimit: null,
    active: true,
    createdAt: 1700000000000,
  },
  {
    id: 'acc_test',
    username: 'test',
    password: 'test',
    displayName: 'Tài Khoản Test',
    role: 'test',
    dailyLimit: null,
    active: true,
    createdAt: 1700000001000,
  },
];

const DEFAULT_VIP_KEYS: VipLicenseKey[] = [
  {
    code: 'FLIPBOOK-VIP-2026',
    label: 'Key Nhóm Zalo Cộng Đồng (Không giới hạn)',
    createdAt: 1700000000000,
    multiUse: true,
  },
  {
    code: 'ZALO-PRO-UNLIMITED',
    label: 'Key Ưu Đãi Thành Viên Zalo',
    createdAt: 1700000000000,
    multiUse: true,
  },
];

export const FEATURE_LABELS: Record<QuotaFeatureKey, string> = {
  flipbook_export: 'Xuất Sách Lật Trang',
  pdf_compress: 'Giảm Dung Lượng PDF',
  pdf_edit: 'Lưu / Xuất Chỉnh Sửa PDF',
  translate: 'Dịch PDF & Hình Ảnh',
  voice: 'Tạo Giọng Đọc & Podcast AI',
  convert: 'Chuyển Đổi Định Dạng',
};

function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function getAllUsers(): AppUserAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_USERS);
    if (!raw) {
      localStorage.setItem(STORAGE_USERS, JSON.stringify(DEFAULT_ACCOUNTS));
      return [...DEFAULT_ACCOUNTS];
    }
    const parsed = JSON.parse(raw) as AppUserAccount[];
    // Ensure admin and test accounts always exist
    const merged = [...parsed];
    for (const def of DEFAULT_ACCOUNTS) {
      if (!merged.some((u) => u.username.toLowerCase() === def.username)) {
        merged.unshift(def);
      }
    }
    return merged;
  } catch {
    return [...DEFAULT_ACCOUNTS];
  }
}

export function saveAllUsers(users: AppUserAccount[]): void {
  localStorage.setItem(STORAGE_USERS, JSON.stringify(users));
}

export function getAllVipKeys(): VipLicenseKey[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS, JSON.stringify(DEFAULT_VIP_KEYS));
      return [...DEFAULT_VIP_KEYS];
    }
    return JSON.parse(raw) as VipLicenseKey[];
  } catch {
    return [...DEFAULT_VIP_KEYS];
  }
}

export function saveAllVipKeys(keys: VipLicenseKey[]): void {
  localStorage.setItem(STORAGE_KEYS, JSON.stringify(keys));
}

export function generateNewVipKey(label = 'Key cấp cho thành viên Zalo'): VipLicenseKey {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const rand2 = Math.random().toString(36).slice(2, 6).toUpperCase();
  const newKey: VipLicenseKey = {
    code: `FB-VIP-${rand}-${rand2}`,
    label,
    createdAt: Date.now(),
    multiUse: false,
  };
  const all = getAllVipKeys();
  saveAllVipKeys([newKey, ...all]);
  return newKey;
}

export function deleteVipKey(code: string): void {
  const all = getAllVipKeys().filter((k) => k.code !== code);
  saveAllVipKeys(all);
}

export function getCurrentSession(): AppUserAccount | null {
  try {
    const raw = localStorage.getItem(STORAGE_SESSION);
    if (!raw) return null;
    const saved = JSON.parse(raw) as AppUserAccount;
    if (saved.role === 'guest') return saved;
    const latest = getAllUsers().find((u) => u.id === saved.id);
    if (!latest || !latest.active) return null;
    return latest;
  } catch {
    return null;
  }
}

export function saveSession(user: AppUserAccount | null): void {
  if (!user) localStorage.removeItem(STORAGE_SESSION);
  else localStorage.setItem(STORAGE_SESSION, JSON.stringify(user));
}

export function createGuestSession(): AppUserAccount {
  const guest: AppUserAccount = {
    id: 'guest_trial',
    username: 'guest',
    password: '',
    displayName: 'Khách Dùng Thử (3 lượt/ngày)',
    role: 'guest',
    dailyLimit: 3,
    active: true,
    createdAt: Date.now(),
  };
  saveSession(guest);
  return guest;
}

export function loginAccount(
  username: string,
  password: string
): { ok: true; user: AppUserAccount } | { ok: false; error: string } {
  const cleanUser = username.trim().toLowerCase();
  const users = getAllUsers();
  const found = users.find((u) => u.username.toLowerCase() === cleanUser);
  if (!found || found.password !== password) {
    return { ok: false, error: 'Sai tên đăng nhập hoặc mật khẩu.' };
  }
  if (!found.active) {
    return {
      ok: false,
      error: 'Tài khoản này đang bị tạm khóa bởi Quản trị viên.',
    };
  }
  saveSession(found);
  return { ok: true, user: found };
}

export function registerAccount(params: {
  username: string;
  password: string;
  displayName?: string;
}): { ok: true; user: AppUserAccount } | { ok: false; error: string } {
  const cleanUser = params.username.trim().toLowerCase();
  if (cleanUser.length < 3) {
    return { ok: false, error: 'Tên đăng nhập cần tối thiểu 3 ký tự.' };
  }
  if (params.password.length < 4) {
    return { ok: false, error: 'Mật khẩu cần tối thiểu 4 ký tự.' };
  }
  const users = getAllUsers();
  if (users.some((u) => u.username.toLowerCase() === cleanUser)) {
    return { ok: false, error: 'Tên đăng nhập này đã tồn tại.' };
  }
  const newUser: AppUserAccount = {
    id: `acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    username: cleanUser,
    password: params.password,
    displayName: params.displayName?.trim() || params.username.trim(),
    role: 'member',
    dailyLimit: 10,
    active: true,
    createdAt: Date.now(),
  };
  saveAllUsers([...users, newUser]);
  saveSession(newUser);
  return { ok: true, user: newUser };
}

export function activateVipKeyForUser(
  user: AppUserAccount,
  rawCode: string
): { ok: true; user: AppUserAccount } | { ok: false; error: string } {
  const code = rawCode.trim().toUpperCase();
  if (!code) return { ok: false, error: 'Vui lòng nhập mã Key VIP.' };

  const keys = getAllVipKeys();
  const foundKey = keys.find((k) => k.code.toUpperCase() === code);
  if (!foundKey) {
    return {
      ok: false,
      error: 'Mã Key không hợp lệ. Vui lòng tham gia nhóm Zalo để nhận Key chính thức!',
    };
  }
  if (!foundKey.multiUse && foundKey.usedBy && foundKey.usedBy !== user.username) {
    return { ok: false, error: 'Mã Key này đã được kích hoạt bởi tài khoản khác.' };
  }

  // Mark single-use key as used
  if (!foundKey.multiUse) {
    foundKey.usedBy = user.username;
    foundKey.usedAt = Date.now();
    saveAllVipKeys(keys);
  }

  const upgraded: AppUserAccount = {
    ...user,
    role: user.role === 'admin' ? 'admin' : 'vip',
    dailyLimit: null,
    activatedKey: code,
    displayName:
      user.role === 'guest' ? 'Thành Viên VIP (Key)' : user.displayName,
  };

  if (user.role !== 'guest') {
    const users = getAllUsers().map((u) => (u.id === user.id ? upgraded : u));
    saveAllUsers(users);
  }
  saveSession(upgraded);
  return { ok: true, user: upgraded };
}

// Daily per-feature usage tracking
type UsageMap = Record<string, number>;

function loadUsageMap(): UsageMap {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_USAGE) || '{}') as UsageMap;
  } catch {
    return {};
  }
}

export function getFeatureUsageToday(
  user: AppUserAccount,
  feature: QuotaFeatureKey
): { used: number; limit: number | null; remaining: number | null } {
  if (user.dailyLimit === null) {
    return { used: 0, limit: null, remaining: null };
  }
  const map = loadUsageMap();
  const key = `${user.id}:${getTodayStr()}:${feature}`;
  const used = map[key] || 0;
  return {
    used,
    limit: user.dailyLimit,
    remaining: Math.max(0, user.dailyLimit - used),
  };
}

export function consumeFeatureQuota(
  user: AppUserAccount,
  feature: QuotaFeatureKey
): { allowed: true } | { allowed: false; limit: number } {
  if (user.dailyLimit === null) return { allowed: true };
  const map = loadUsageMap();
  const key = `${user.id}:${getTodayStr()}:${feature}`;
  const used = map[key] || 0;
  if (used >= user.dailyLimit) {
    return { allowed: false, limit: user.dailyLimit };
  }
  map[key] = used + 1;
  localStorage.setItem(STORAGE_USAGE, JSON.stringify(map));
  return { allowed: true };
}
