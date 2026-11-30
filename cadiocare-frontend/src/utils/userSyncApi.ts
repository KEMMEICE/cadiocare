export const API_BASE_URL = 'https://cadiocare-2.onrender.com';

export interface ManagedUserRecord {
  id: string;
  username: string;
  fullName: string;
  email?: string;
  phone?: string;
  role: 'ADMIN' | 'DOCTOR' | 'NURSE' | 'PATIENT' | 'STAFF';
  department?: string;
  patientCode?: string;
  assignedDoctor?: string;
  status?: 'Hoạt động' | 'Bị khóa' | 'Chờ duyệt';
  password?: string;
}

const USERS_STORAGE_KEY = 'cadiocare_admin_users';
const PASSWORD_OVERRIDES_KEY = 'cadiocare_password_overrides';

export function getLocalUsers(): ManagedUserRecord[] {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalUsers(users: ManagedUserRecord[]): void {
  try {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
    window.dispatchEvent(new Event('cadiocare-storage-updated'));
  } catch (err) {
    console.error('Lỗi lưu danh sách tài khoản local:', err);
  }
}

export function getLocalPasswordOverrides(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PASSWORD_OVERRIDES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setLocalPasswordOverride(userId: string, username: string, newPassword: string): void {
  const overrides = getLocalPasswordOverrides();
  if (userId) overrides[userId] = newPassword;
  if (username) overrides[username.toLowerCase()] = newPassword;
  localStorage.setItem(PASSWORD_OVERRIDES_KEY, JSON.stringify(overrides));
  window.dispatchEvent(new Event('cadiocare-storage-updated'));
}

// Gộp danh sách từ Backend và Local theo username/id (ưu tiên bản ghi mới nhất từ Backend)
export function mergeUsersWithLocal(
  backendUsers: ManagedUserRecord[],
  localUsers: ManagedUserRecord[]
): ManagedUserRecord[] {
  const map = new Map<string, ManagedUserRecord>();

  for (const u of localUsers) {
    const key = (u.username || u.id).trim().toLowerCase();
    if (key) map.set(key, u);
  }

  for (const u of backendUsers) {
    const key = (u.username || u.id).trim().toLowerCase();
    if (!key) continue;
    const prev = map.get(key);
    map.set(key, {
      ...prev,
      ...u,
      assignedDoctor: u.assignedDoctor || prev?.assignedDoctor,
      status: u.status || prev?.status || 'Hoạt động',
    });
  }

  return Array.from(map.values());
}

// 1. Tải danh sách tài khoản từ Backend
export async function fetchUsersFromBackend(fallbackUsers: ManagedUserRecord[] = []): Promise<ManagedUserRecord[]> {
  const endpoints = ['/api/admin/users', '/api/users'];
  for (const path of endpoints) {
    try {
      const res = await fetch(`${API_BASE_URL}${path}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : Array.isArray(data?.users) ? data.users : Array.isArray(data?.data) ? data.data : [];
        if (list.length > 0) {
          const merged = mergeUsersWithLocal(list, fallbackUsers);
          saveLocalUsers(merged);
          return merged;
        }
      }
    } catch {
      // Thử endpoint tiếp theo hoặc rơi về fallback
    }
  }
  return fallbackUsers.length > 0 ? fallbackUsers : getLocalUsers();
}

// 2. Đổi mật khẩu tài khoản lên Backend
export async function updateUserPasswordOnBackend(payload: {
  userId: string;
  username: string;
  newPassword: string;
}): Promise<{ syncedWithServer: boolean }> {
  // Luôn cập nhật local để máy hiện tại dùng được ngay
  setLocalPasswordOverride(payload.userId, payload.username, payload.newPassword);

  const localUsers = getLocalUsers().map((u) =>
    u.id === payload.userId || u.username.toLowerCase() === payload.username.toLowerCase()
      ? { ...u, password: payload.newPassword }
      : u
  );
  saveLocalUsers(localUsers);

  const candidates = [
    { url: `${API_BASE_URL}/api/admin/users/${encodeURIComponent(payload.userId)}/reset-password`, method: 'POST' },
    { url: `${API_BASE_URL}/api/admin/users/reset-password`, method: 'POST' },
    { url: `${API_BASE_URL}/api/users/${encodeURIComponent(payload.userId)}/password`, method: 'PUT' },
  ];

  for (const item of candidates) {
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: payload.userId,
          username: payload.username,
          newPassword: payload.newPassword,
          password: payload.newPassword,
        }),
      });
      if (res.ok) {
        return { syncedWithServer: true };
      }
    } catch {
      // Thử candidate tiếp theo
    }
  }

  return { syncedWithServer: false };
}

// 3. Đăng nhập qua Backend trước, nếu lỗi mạng mới kiểm tra local
export async function loginWithBackendFirst(
  identifier: string,
  password: string
): Promise<{ ok: boolean; user?: ManagedUserRecord; message?: string }> {
  const cleanId = identifier.trim();

  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: cleanId,
        email: cleanId,
        password,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const user = data?.user || data?.data || data;
      if (user && (user.username || user.id)) {
        return { ok: true, user };
      }
    }

    if (res.status === 401 || res.status === 400) {
      return { ok: false, message: 'Sai tên đăng nhập hoặc mật khẩu.' };
    }
  } catch {
    // Không kết nối được server -> chuyển sang kiểm tra local fallback
  }

  const overrides = getLocalPasswordOverrides();
  const localUsers = getLocalUsers();
  const matched = localUsers.find(
    (u) =>
      u.username.toLowerCase() === cleanId.toLowerCase() ||
      (u.email && u.email.toLowerCase() === cleanId.toLowerCase()) ||
      (u.patientCode && u.patientCode.toLowerCase() === cleanId.toLowerCase())
  );

  if (matched) {
    const expectedPass =
      overrides[matched.id] ?? overrides[matched.username.toLowerCase()] ?? matched.password;
    if (expectedPass && expectedPass === password) {
      return { ok: true, user: matched };
    }
    return { ok: false, message: 'Mật khẩu không đúng.' };
  }

  return { ok: false, message: 'Không tìm thấy tài khoản.' };
}