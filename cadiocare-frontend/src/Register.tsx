import React, { useState } from 'react';
import { HeartPulse, Lock, User, Mail, ShieldCheck, ArrowRight, ArrowLeft } from 'lucide-react';
import { notifyStorageUpdated } from './utils/cadiocareStorage';
import {
  ManagedUser,
  PendingRegistrationItem,
  STORAGE_ADMIN_USERS,
  STORAGE_PENDING_REGISTRATIONS,
} from './AdminDashboard/AdminUserManagement';

interface RegisterProps {
  onRegisterSuccess: () => void;
  onSwitchToLogin: () => void;
}

const API_BASE_URL = 'https://cadiocare-2.onrender.com';

const generateUniquePatientCode = (existingCodes: string[]) => {
  const normalizedSet = new Set(
    ['BN-2026-0891', ...existingCodes].map((c) => (c || '').trim().toUpperCase())
  );
  let code = '';
  do {
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    code = `BN-2026-${randomNum}`;
  } while (normalizedSet.has(code));
  return code;
};

export default function Register({ onRegisterSuccess, onSwitchToLogin }: RegisterProps) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<'PATIENT' | 'DOCTOR' | 'ADMIN'>('PATIENT');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const savePendingRegistrationToStorage = (assignedPatientCode?: string) => {
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();
    const normalizedLower = trimmedUsername.toLowerCase();

    const rawUsers = localStorage.getItem(STORAGE_ADMIN_USERS);
    const existingUsers: ManagedUser[] = rawUsers ? JSON.parse(rawUsers) : [];

    const rawPending = localStorage.getItem(STORAGE_PENDING_REGISTRATIONS);
    const existingPending: PendingRegistrationItem[] = rawPending ? JSON.parse(rawPending) : [];

    const isDuplicate =
      existingUsers.some((u) => String(u.username || '').toLowerCase() === normalizedLower) ||
      existingPending.some((u) => String(u.username || '').toLowerCase() === normalizedLower);

    if (isDuplicate) {
      throw new Error(`Tên đăng nhập "${trimmedUsername}" đã tồn tại hoặc đang chờ duyệt.`);
    }

    const newPendingItem: PendingRegistrationItem = {
      id: `reg-${Date.now()}`,
      fullName: trimmedUsername,
      username: trimmedUsername,
      email: trimmedEmail,
      password,
      role,
      requestedRole: role,
      requestedDeptOrCode:
        role === 'PATIENT' && assignedPatientCode
          ? `Mã BN: ${assignedPatientCode}`
          : role === 'DOCTOR'
          ? 'Khoa Tim Mạch'
          : 'Phòng Quản trị Hệ thống',
      patientCode: role === 'PATIENT' ? assignedPatientCode : undefined,
      createdAt: new Date().toLocaleString('vi-VN'),
      note:
        role === 'PATIENT'
          ? 'Đăng ký tài khoản bệnh nhân theo dõi suy tim ngoại trú'
          : role === 'DOCTOR'
          ? 'Đăng ký tài khoản bác sĩ khám chuyên khoa suy tim'
          : 'Đăng ký tài khoản quản trị hệ thống',
    };

    localStorage.setItem(
      STORAGE_PENDING_REGISTRATIONS,
      JSON.stringify([newPendingItem, ...existingPending])
    );
    notifyStorageUpdated();
    return newPendingItem;
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setErrorMessage('Vui lòng nhập tên đăng nhập hợp lệ.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Mật khẩu xác nhận không khớp. Vui lòng kiểm tra lại.');
      return;
    }

    setLoading(true);

    try {
      const rawUsers = localStorage.getItem(STORAGE_ADMIN_USERS);
      const existingUsers: ManagedUser[] = rawUsers ? JSON.parse(rawUsers) : [];
      const rawPending = localStorage.getItem(STORAGE_PENDING_REGISTRATIONS);
      const existingPending: PendingRegistrationItem[] = rawPending ? JSON.parse(rawPending) : [];

      const existingCodes = [...existingUsers, ...existingPending]
        .map((u) => u.patientCode)
        .filter((c): c is string => Boolean(c));

      const assignedPatientCode =
        role === 'PATIENT' ? generateUniquePatientCode(existingCodes) : undefined;

      const createdPending = savePendingRegistrationToStorage(assignedPatientCode);

      try {
        await fetch(`${API_BASE_URL}/api/auth/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            id: createdPending.id,
            username: trimmedUsername,
            fullName: trimmedUsername,
            email: email.trim(),
            password,
            role,
            requestedRole: role,
            patientCode: assignedPatientCode,
            status: 'Chờ duyệt',
            isActive: false,
          }),
        });
      } catch {
        // Bỏ qua nếu backend chưa bật hoặc chưa có route lưu pending
      }

      setSuccessMessage(
        role === 'PATIENT'
          ? `Đăng ký thành công (Mã BN dự kiến: ${assignedPatientCode}). Tài khoản đang chờ Admin cấp quyền trước khi đăng nhập...`
          : 'Đăng ký thành công! Tài khoản đang chờ Admin cấp quyền trước khi đăng nhập...'
      );

      setTimeout(() => {
        onRegisterSuccess();
      }, 1500);
    } catch (err: any) {
      setErrorMessage(err.message || 'Đăng ký tài khoản thất bại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 font-sans text-slate-100 py-6">
      <div className="w-full max-w-md space-y-6 rounded-3xl bg-slate-900 p-8 shadow-2xl border border-slate-800">
        <div className="text-center space-y-2">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-xl shadow-blue-600/30">
            <HeartPulse className="h-8 w-8" />
          </div>
          <h2 className="text-2xl font-extrabold tracking-wider text-white">CADIOCARE</h2>
          <p className="text-xs text-slate-400">Đăng ký tài khoản hệ thống • Phân quyền RBAC</p>
        </div>

        {errorMessage && (
          <div className="flex items-center space-x-3 rounded-xl bg-rose-950/80 p-3.5 text-xs text-rose-300 border border-rose-800">
            <ShieldCheck className="h-5 w-5 flex-shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="flex items-center space-x-3 rounded-xl bg-emerald-950/80 p-3.5 text-xs text-emerald-300 border border-emerald-800">
            <ShieldCheck className="h-5 w-5 flex-shrink-0 text-emerald-400" />
            <span>{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
              Chọn vai trò hệ thống (RBAC):
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setRole('PATIENT')}
                className={`py-2 px-3 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                  role === 'PATIENT'
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800'
                }`}
              >
                Bệnh nhân
              </button>
              <button
                type="button"
                onClick={() => setRole('DOCTOR')}
                className={`py-2 px-3 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                  role === 'DOCTOR'
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800'
                }`}
              >
                Bác sĩ
              </button>
              <button
                type="button"
                onClick={() => setRole('ADMIN')}
                className={`py-2 px-3 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                  role === 'ADMIN'
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:bg-slate-800'
                }`}
              >
                Admin
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1 uppercase tracking-wider">
              Tên đăng nhập
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập tên đăng nhập..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1 uppercase tracking-wider">
              Địa chỉ Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nguyenvanA@example.com"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1 uppercase tracking-wider">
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
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1 uppercase tracking-wider">
              Xác nhận mật khẩu
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center space-x-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/30 hover:bg-blue-700 active:scale-[0.99] transition-all disabled:opacity-50 mt-2 cursor-pointer"
          >
            <span>{loading ? 'Đang tạo tài khoản...' : 'Đăng ký tài khoản'}</span>
            {!loading && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        <div className="border-t border-slate-800 pt-4 text-center">
          <button
            onClick={onSwitchToLogin}
            className="inline-flex items-center space-x-2 text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Đã có tài khoản? Quay lại đăng nhập</span>
          </button>
        </div>
      </div>
    </div>
  );
}