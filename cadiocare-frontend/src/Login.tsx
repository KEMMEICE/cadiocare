import React, { useState } from 'react';
import {
  HeartPulse,
  Lock,
  User,
  ShieldAlert,
  ArrowRight,
  KeyRound,
  X,
  CheckCircle2,
} from 'lucide-react';

interface LoginProps {
  onLoginSuccess: (token: string, role: string, username: string) => void;
  onSwitchToRegister?: () => void;
}

const API_BASE_URL = 'https://cadiocare-2.onrender.com';

const LOCKED_USERS_STORAGE_KEY = 'cadiocare_locked_users';
const ADMIN_USERS_STORAGE_KEY = 'cadiocare_admin_users';
const PENDING_REGISTRATIONS_STORAGE_KEY = 'cadiocare_pending_registrations';
const PASSWORD_OVERRIDES_STORAGE_KEY = 'cadiocare_password_overrides';
const PASSWORD_RESET_REQUESTS_STORAGE_KEY = 'cadiocare_password_reset_requests';
const CURRENT_USER_STORAGE_KEY = 'cadiocare_current_user';

function emitStorageUpdated() {
  try {
    window.dispatchEvent(new Event('cadiocare-storage-updated'));
  } catch {}
}

function findPendingRegistration(usernameInput: string): any | null {
  const normalized = usernameInput.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const raw = localStorage.getItem(PENDING_REGISTRATIONS_STORAGE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    return (
      list.find(
        (u: any) =>
          String(u?.username || '').trim().toLowerCase() === normalized ||
          String(u?.email || '').trim().toLowerCase() === normalized
      ) || null
    );
  } catch {
    return null;
  }
}

function findAdminManagedUser(usernameInput: string): any | null {
  const normalized = usernameInput.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const raw = localStorage.getItem(ADMIN_USERS_STORAGE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    return (
      list.find(
        (u: any) =>
          String(u?.username || '').trim().toLowerCase() === normalized ||
          String(u?.email || '').trim().toLowerCase() === normalized ||
          String(u?.patientCode || '').trim().toLowerCase() === normalized
      ) || null
    );
  } catch {
    return null;
  }
}

function isUserPendingApproval(usernameInput: string): boolean {
  const normalized = usernameInput.trim().toLowerCase();
  if (!normalized) return false;

  if (findPendingRegistration(normalized)) {
    return true;
  }

  const managed = findAdminManagedUser(normalized);
  if (managed && String(managed.status || '').trim() === 'Chờ duyệt') {
    return true;
  }

  return false;
}

function isUserLockedInAdmin(usernameInput: string): boolean {
  const normalized = usernameInput.trim().toLowerCase();
  if (!normalized) return false;

  const managed = findAdminManagedUser(normalized);
  if (managed) {
    const statusStr = String(managed.status || '').trim();
    return statusStr === 'Bị khóa' || statusStr === 'Tạm ngưng';
  }

  try {
    const rawLocked = localStorage.getItem(LOCKED_USERS_STORAGE_KEY);
    if (!rawLocked) return false;
    const lockedList: string[] = JSON.parse(rawLocked);
    if (!Array.isArray(lockedList)) return false;
    return lockedList.some((item) => String(item).trim().toLowerCase() === normalized);
  } catch {
    return false;
  }
}

function getPasswordOverride(usernameInput: string): string | null {
  const normalized = usernameInput.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const raw = localStorage.getItem(PASSWORD_OVERRIDES_STORAGE_KEY);
    if (!raw) return null;
    const overrides: Record<string, string> = JSON.parse(raw);
    const matchedKey = Object.keys(overrides).find((k) => k.trim().toLowerCase() === normalized);
    return matchedKey ? overrides[matchedKey] : null;
  } catch {
    return null;
  }
}

function resolvePatientCodeForAccount(managedUser: any | null, accountUsername: string): string {
  const directCode =
    managedUser?.patientCode ||
    (typeof managedUser?.departmentOrCode === 'string' &&
    managedUser.departmentOrCode.startsWith('Mã BN:')
      ? managedUser.departmentOrCode.replace('Mã BN:', '').trim()
      : '');

  if (directCode && String(directCode).trim().toUpperCase() !== 'BN-2026-0891') {
    return String(directCode).trim().toUpperCase();
  }

  const cleanUser = accountUsername.trim().toLowerCase();
  if (cleanUser === 'bn_manh' || cleanUser === 'tranvanmanh') {
    return 'BN-2026-0891';
  }

  const mapKey = `cadiocare_user_patient_code_${cleanUser}`;
  const savedForUser = localStorage.getItem(mapKey);
  if (savedForUser && savedForUser.trim()) {
    return savedForUser.trim().toUpperCase();
  }

  const randomNum = Math.floor(1000 + Math.random() * 9000);
  const generatedCode = `BN-2026-${randomNum}`;
  localStorage.setItem(mapKey, generatedCode);
  return generatedCode;
}

function resolveDoctorCodeForAccount(managedUser: any | null, accountUsername: string): string {
  const directStaffCode =
    managedUser?.staffCode ||
    managedUser?.employeeCode ||
    managedUser?.doctorCode ||
    (typeof managedUser?.departmentOrCode === 'string' &&
    managedUser.departmentOrCode.startsWith('Mã NV:')
      ? managedUser.departmentOrCode.replace('Mã NV:', '').trim()
      : '');

  if (directStaffCode && String(directStaffCode).trim()) {
    return String(directStaffCode).trim();
  }

  const cleanUser = accountUsername.trim().toLowerCase();
  if (cleanUser === 'bs_an' || cleanUser === 'nguyenvanan') {
    return 'BS-0428';
  }

  const mapKey = `cadiocare_user_doctor_code_${cleanUser}`;
  const savedCode = sessionStorage.getItem(mapKey) || localStorage.getItem(mapKey);
  if (savedCode && savedCode.trim()) {
    return savedCode.trim();
  }

  const randomNum = Math.floor(1000 + Math.random() * 9000);
  const generatedCode = `BS-${randomNum}`;
  localStorage.setItem(mapKey, generatedCode);
  return generatedCode;
}

function clearSessionStorage() {
  sessionStorage.removeItem('access_token');
  sessionStorage.removeItem('user_role');
  sessionStorage.removeItem('username');
  sessionStorage.removeItem('patient_code');
  sessionStorage.removeItem('full_name');
  sessionStorage.removeItem('doctor_code');
  sessionStorage.removeItem('department');
  sessionStorage.removeItem(CURRENT_USER_STORAGE_KEY);
}

export default function Login({ onLoginSuccess, onSwitchToRegister }: LoginProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // State modal gửi yêu cầu hỗ trợ quên mật khẩu tới Admin
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotFullName, setForgotFullName] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotContact, setForgotContact] = useState('');
  const [forgotReason, setForgotReason] = useState('Quên mật khẩu đăng nhập hệ thống Cadiocare');
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);

  const completeAuthenticatedSession = (
    token: string,
    roleInput: string,
    accountUsername: string,
    managedUser: any | null,
    extraUserInfo?: {
      fullName?: string;
      email?: string;
      department?: string;
      staffCode?: string;
      patientCode?: string;
    }
  ) => {
    clearSessionStorage();

    const finalRole = String(roleInput || managedUser?.role || 'DOCTOR').toUpperCase();
    const resolvedFullName = extraUserInfo?.fullName || managedUser?.fullName || accountUsername;
    const resolvedDepartment =
      extraUserInfo?.department ||
      managedUser?.department ||
      managedUser?.departmentOrCode ||
      (finalRole === 'DOCTOR'
        ? 'Khoa Tim mạch'
        : finalRole === 'ADMIN'
        ? 'Phòng Quản trị Hệ thống'
        : 'Điều trị ngoại trú Suy tim');

    sessionStorage.setItem('access_token', token);
    sessionStorage.setItem('user_role', finalRole);
    sessionStorage.setItem('username', accountUsername);
    sessionStorage.setItem('full_name', resolvedFullName);
    sessionStorage.setItem('department', resolvedDepartment);

    let resolvedPatientCode: string | undefined;
    let resolvedDoctorCode: string | undefined;

    if (finalRole === 'PATIENT') {
      resolvedPatientCode = String(
        extraUserInfo?.patientCode || resolvePatientCodeForAccount(managedUser, accountUsername)
      )
        .trim()
        .toUpperCase();
      sessionStorage.setItem('patient_code', resolvedPatientCode);
      localStorage.setItem(
        `cadiocare_user_patient_code_${accountUsername.trim().toLowerCase()}`,
        resolvedPatientCode
      );
    } else if (finalRole === 'DOCTOR') {
      resolvedDoctorCode =
        extraUserInfo?.staffCode || resolveDoctorCodeForAccount(managedUser, accountUsername);
      sessionStorage.setItem('doctor_code', resolvedDoctorCode);
    }

    const sessionUser = {
      id: managedUser?.id || `session-${accountUsername}`,
      username: accountUsername,
      fullName: resolvedFullName,
      email: extraUserInfo?.email || managedUser?.email || '',
      role: finalRole,
      department: resolvedDepartment,
      patientCode: resolvedPatientCode,
      staffCode: resolvedDoctorCode,
    };

    sessionStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(sessionUser));
    emitStorageUpdated();

    onLoginSuccess(token, finalRole, accountUsername);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    const trimmedUsername = username.trim();
    const managedUser = findAdminManagedUser(trimmedUsername);
    const effectiveCheckName = managedUser?.username || trimmedUsername;

    // 1. Chặn tài khoản đang chờ Admin duyệt / cấp quyền
    if (isUserPendingApproval(trimmedUsername) || isUserPendingApproval(effectiveCheckName)) {
      clearSessionStorage();
      setErrorMessage(
        'Tài khoản đang chờ Quản trị viên cấp quyền & kích hoạt. Vui lòng chờ Admin phê duyệt trước khi đăng nhập.'
      );
      setLoading(false);
      return;
    }

    // 2. Chặn tài khoản bị khóa hoặc tạm ngưng
    if (isUserLockedInAdmin(trimmedUsername) || isUserLockedInAdmin(effectiveCheckName)) {
      clearSessionStorage();
      setErrorMessage(
        'Tài khoản này đang bị khóa hoặc tạm ngưng bởi Quản trị viên hệ thống. Vui lòng liên hệ Phòng IT.'
      );
      setLoading(false);
      return;
    }

    // 3. Thử xác thực qua Backend trước để luôn lấy tài khoản & mật khẩu mới nhất trên server
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username: trimmedUsername, password }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        const payload = data?.user || data?.data || data;
        const effectiveUsername = payload.username || managedUser?.username || trimmedUsername;
        const activeManagedUser = findAdminManagedUser(effectiveUsername) || managedUser;

        if (
          isUserPendingApproval(effectiveUsername) ||
          isUserPendingApproval(trimmedUsername)
        ) {
          clearSessionStorage();
          setErrorMessage(
            'Tài khoản đang chờ Quản trị viên cấp quyền & kích hoạt trước khi đăng nhập.'
          );
          setLoading(false);
          return;
        }

        if (isUserLockedInAdmin(effectiveUsername) || isUserLockedInAdmin(trimmedUsername)) {
          clearSessionStorage();
          setErrorMessage(
            'Tài khoản này đang bị khóa bởi Quản trị viên hệ thống. Vui lòng liên hệ Phòng IT.'
          );
          setLoading(false);
          return;
        }

        const finalRole = payload.role || activeManagedUser?.role || 'DOCTOR';
        completeAuthenticatedSession(
          data.access_token || payload.token || `backend_session_${Date.now()}`,
          finalRole,
          effectiveUsername,
          activeManagedUser,
          {
            fullName: payload.full_name || payload.fullName,
            email: payload.email,
            department: payload.department || payload.departmentOrCode,
            staffCode: payload.staff_code || payload.staffCode,
            patientCode: payload.patient_code || payload.patientCode,
          }
        );
        setLoading(false);
        return;
      }

      // Nếu server trả lỗi xác thực (400/401/403/404), kiểm tra mật khẩu ghi đè cục bộ trước khi báo lỗi
      const overriddenPass =
        getPasswordOverride(trimmedUsername) ?? getPasswordOverride(effectiveCheckName);
      if (overriddenPass !== null && password === overriddenPass) {
        const finalUsername = managedUser?.username || trimmedUsername;
        const finalRole =
          managedUser?.role ||
          sessionStorage.getItem('user_role') ||
          localStorage.getItem('user_role') ||
          'DOCTOR';
        completeAuthenticatedSession(
          `admin_reset_session_${Date.now()}`,
          finalRole,
          finalUsername,
          managedUser
        );
        setLoading(false);
        return;
      }

      throw new Error(
        data.detail || data.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.'
      );
    } catch (err: any) {
      // Fallback khi mất kết nối tới server hoặc route chưa tồn tại
      const overriddenPass =
        getPasswordOverride(trimmedUsername) ?? getPasswordOverride(effectiveCheckName);

      if (managedUser) {
        const expectedPass = overriddenPass !== null ? overriddenPass : managedUser.password;
        if (typeof expectedPass === 'string' && expectedPass.length > 0 && password !== expectedPass) {
          setErrorMessage('Mật khẩu không chính xác. Vui lòng kiểm tra lại.');
          setLoading(false);
          return;
        }
        const finalUsername = managedUser.username || trimmedUsername;
        const finalRole = managedUser.role || 'DOCTOR';
        completeAuthenticatedSession(
          `admin_session_${Date.now()}`,
          finalRole,
          finalUsername,
          managedUser
        );
        setLoading(false);
        return;
      }

      if (overriddenPass !== null) {
        if (password !== overriddenPass) {
          setErrorMessage(
            'Mật khẩu không chính xác (tài khoản này đã được Admin cập nhật mật khẩu mới).'
          );
          setLoading(false);
          return;
        }
        const finalRole =
          sessionStorage.getItem('user_role') || localStorage.getItem('user_role') || 'DOCTOR';
        completeAuthenticatedSession(
          `admin_reset_session_${Date.now()}`,
          finalRole,
          trimmedUsername,
          null
        );
        setLoading(false);
        return;
      }

      if (trimmedUsername === 'demo') {
        const mockToken = 'mock_jwt_token_cadiocare_2026';
        completeAuthenticatedSession(mockToken, 'DOCTOR', 'demo', null, {
          fullName: 'Bác sĩ Demo',
          department: 'Khoa Tim mạch',
          staffCode: 'BS-DEMO',
        });
        setLoading(false);
        return;
      }

      setErrorMessage(
        err.message || 'Không thể kết nối đến máy chủ Backend hoặc tài khoản chưa được duyệt.'
      );
      setLoading(false);
    }
  };

  const handleSubmitForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotUsername.trim()) return;

    const now = new Date();
    const formattedTime = `${String(now.getDate()).padStart(2, '0')}/${String(
      now.getMonth() + 1
    ).padStart(2, '0')}/${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const matched = findAdminManagedUser(forgotUsername.trim());
    const newReq = {
      id: `rst-${Date.now()}`,
      username: forgotUsername.trim(),
      fullName: forgotFullName.trim() || matched?.fullName || forgotUsername.trim(),
      email:
        forgotEmail.trim() ||
        matched?.email ||
        `${forgotUsername.trim().toLowerCase()}@cadiocare.local`,
      contactInfo: forgotContact.trim() || undefined,
      reason: forgotReason.trim() || 'Quên mật khẩu đăng nhập hệ thống',
      requestedAt: formattedTime,
      status: 'PENDING',
    };

    try {
      const raw = localStorage.getItem(PASSWORD_RESET_REQUESTS_STORAGE_KEY);
      const existing = raw ? JSON.parse(raw) : [];
      const next = [newReq, ...(Array.isArray(existing) ? existing : [])];
      localStorage.setItem(PASSWORD_RESET_REQUESTS_STORAGE_KEY, JSON.stringify(next));
      emitStorageUpdated();
    } catch (err) {
      console.error('Lỗi gửi yêu cầu quên mật khẩu:', err);
    }

    for (const path of ['/api/auth/forgot-password', '/api/password-reset-requests']) {
      try {
        const res = await fetch(`${API_BASE_URL}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newReq),
        });
        if (res.ok) break;
      } catch {
        // Bỏ qua nếu backend chưa bật route này
      }
    }

    setForgotSuccess(
      `Đã gửi yêu cầu hỗ trợ quên mật khẩu cho tài khoản "${newReq.username}" tới Quản trị viên.`
    );
    setTimeout(() => {
      setShowForgotModal(false);
      setForgotSuccess(null);
      setForgotUsername('');
      setForgotFullName('');
      setForgotEmail('');
      setForgotContact('');
    }, 1200);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 font-sans text-slate-100">
      <div className="w-full max-w-md space-y-6 rounded-3xl bg-slate-900 p-8 shadow-2xl border border-slate-800">
        {/* Header Logo */}
        <div className="text-center space-y-2">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-red-600 text-white shadow-xl shadow-red-600/30 animate-pulse">
            <HeartPulse className="h-9 w-9" />
          </div>
          <h2 className="text-2xl font-extrabold tracking-wider text-white">CADIOCARE</h2>
          <p className="text-xs text-slate-400">
            Hệ thống Quản lý & Giám sát Bệnh nhân Suy tim • BV Hữu Nghị
          </p>
        </div>

        {/* Thông báo lỗi nếu có */}
        {errorMessage && (
          <div className="flex items-center space-x-3 rounded-xl bg-rose-950/80 p-3.5 text-xs text-rose-300 border border-rose-800">
            <ShieldAlert className="h-5 w-5 flex-shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Form Đăng nhập */}
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">
              Tên đăng nhập / Mã nhân viên
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập username của bạn..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">
              Mật khẩu hệ thống
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <label className="flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-slate-700 bg-slate-950 text-blue-600 focus:ring-0"
              />
              <span>Ghi nhớ phiên đăng nhập</span>
            </label>
            <button
              type="button"
              onClick={() => {
                setForgotUsername(username);
                setForgotSuccess(null);
                setShowForgotModal(true);
              }}
              className="text-blue-400 hover:underline cursor-pointer"
            >
              Quên mật khẩu?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center space-x-2 rounded-xl bg-blue-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-600/30 hover:bg-blue-700 active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
          >
            <span>{loading ? 'Đang xác thực bảo mật...' : 'Đăng nhập hệ thống'}</span>
            {!loading && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        {/* Nút chuyển sang form đăng ký */}
        <div className="mt-2 text-center border-t border-slate-800 pt-4">
          <p className="text-xs text-slate-400">
            Chưa có tài khoản trên hệ thống?{' '}
            <button
              type="button"
              onClick={() => onSwitchToRegister?.()}
              className="text-blue-400 font-semibold hover:underline cursor-pointer"
            >
              Đăng ký ngay
            </button>
          </p>
        </div>

        {/* Footer ghi chú đồ án */}
        <div className="border-t border-slate-800 pt-3 text-center text-[11px] text-slate-500">
          <p>Bảo mật đường truyền TLS 1.3 • Phân quyền RBAC 4 nhóm đối tượng</p>
          <p className="mt-1 font-mono text-slate-600">
            Đồ án Tốt nghiệp Kỹ thuật Điện tử - Viễn thông
          </p>
        </div>
      </div>

      {/* Modal Gửi yêu cầu hỗ trợ quên mật khẩu tới Admin */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-amber-400" />
                <h3 className="text-sm font-bold text-white">Gửi Yêu Cầu Hỗ Trợ Quên Mật Khẩu</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {forgotSuccess ? (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-emerald-300 font-semibold">
                <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                <span>{forgotSuccess}</span>
              </div>
            ) : (
              <form onSubmit={handleSubmitForgotPassword} className="space-y-3">
                <p className="text-slate-400">
                  Yêu cầu sẽ được chuyển trực tiếp tới khu vực <strong>Quản trị Người dùng (Admin)</strong> để xác minh và cấp lại mật khẩu mới.
                </p>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Tên đăng nhập / Mã BN *
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotUsername}
                    onChange={(e) => setForgotUsername(e.target.value)}
                    placeholder="VD: minhquantran06 hoặc BN-2026-0891"
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Họ và tên</label>
                  <input
                    type="text"
                    value={forgotFullName}
                    onChange={(e) => setForgotFullName(e.target.value)}
                    placeholder="Nhập họ tên của bạn..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Email</label>
                    <input
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="email@cadiocare.local"
                      className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Số điện thoại</label>
                    <input
                      type="text"
                      value={forgotContact}
                      onChange={(e) => setForgotContact(e.target.value)}
                      placeholder="0912 345 678"
                      className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Lý do hỗ trợ</label>
                  <input
                    type="text"
                    value={forgotReason}
                    onChange={(e) => setForgotReason(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500 cursor-pointer"
                  >
                    Gửi yêu cầu tới Admin
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}