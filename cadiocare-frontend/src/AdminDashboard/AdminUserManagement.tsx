import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope,
  Unlock,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  appendAuditLog,
  getAssignedDoctorForPatient,
  notifyStorageUpdated,
  setAssignedDoctorForPatient,
} from '../utils/cadiocareStorage';

export type UserRole = 'ADMIN' | 'DOCTOR' | 'NURSE' | 'PATIENT';
export type AccountStatus = 'Hoạt động' | 'Bị khóa' | 'Chờ duyệt';

export interface ManagedUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  departmentOrCode: string; // Khoa/Đơn vị hoặc Mã BN (VD: BN-2026-0891)
  status: AccountStatus;
  source?: 'LOCAL' | 'BACKEND_PATIENT';
  password?: string; // Dùng cho bản demo local/mock; thực tế nên hash ở backend
  patientCode?: string; // Mã bệnh nhân riêng nếu role === 'PATIENT'
  assignedDoctor?: string; // Bác sĩ được Admin phân công theo dõi/khám cho bệnh nhân
}

export interface PendingRegistrationItem {
  id: string;
  username: string;
  fullName: string;
  email: string;
  password?: string;
  role?: UserRole;
  requestedRole?: UserRole;
  requestedDeptOrCode?: string;
  patientCode?: string;
  createdAt: string;
  note?: string;
}

export interface PasswordResetRequestItem {
  id: string;
  username: string;
  fullName: string;
  email: string;
  contactInfo?: string;
  reason?: string;
  requestedAt: string;
  status: 'PENDING' | 'RESOLVED';
}

export const STORAGE_ADMIN_USERS = 'cadiocare_admin_users';
export const STORAGE_PENDING_REGISTRATIONS = 'cadiocare_pending_registrations';
export const STORAGE_PASSWORD_RESET_REQUESTS = 'cadiocare_password_reset_requests';
export const STORAGE_LOCKED_USERS = 'cadiocare_locked_users';
export const STORAGE_PASSWORD_OVERRIDES = 'cadiocare_password_overrides';

const API_BASE_URL = 'https://cadiocare-2.onrender.com';

const FALLBACK_DOCTORS = [
  'BS.CKII Nguyễn Văn An',
  'ThS.BS Trần Thị Mai',
  'BS.CKI Lê Hoàng Nam',
];

const INITIAL_USERS: ManagedUser[] = [
  {
    id: 'usr-admin-1',
    username: 'minhquantran2006',
    fullName: 'minhquantran2006',
    email: 'minhquantran2006@cadiocare.local',
    role: 'ADMIN',
    departmentOrCode: 'Phòng Công nghệ Thông tin',
    status: 'Hoạt động',
    source: 'LOCAL',
  },
  {
    id: 'usr-doc-1',
    username: 'minhquantran06',
    fullName: 'BS.CKII Nguyễn Văn An',
    email: 'minhquantran06@cadiocare.local',
    role: 'DOCTOR',
    departmentOrCode: 'Khoa Tim Mạch',
    status: 'Hoạt động',
    source: 'LOCAL',
  },
];

const INITIAL_PENDING_REGS: PendingRegistrationItem[] = [
  {
    id: 'reg-101',
    username: 'bs.nguyenthilan',
    fullName: 'BS.CKI Nguyễn Thị Lan',
    email: 'lan.nt@cadiocare.local',
    requestedRole: 'DOCTOR',
    requestedDeptOrCode: 'Khoa Tim Mạch',
    createdAt: '26/11/2026 09:40',
    note: 'Đăng ký tài khoản bác sĩ khám chuyên khoa suy tim',
  },
];

const INITIAL_RESET_REQUESTS: PasswordResetRequestItem[] = [
  {
    id: 'rst-201',
    username: 'BN-2026-0891',
    fullName: 'Trần Văn Mạnh',
    email: 'manh.tv@cadiocare.local',
    contactInfo: '0912 345 678',
    reason: 'Quên mật khẩu đăng nhập cổng theo dõi ngoại trú',
    requestedAt: '26/11/2026 10:15',
    status: 'PENDING',
  },
];

function extractPatientCodeFromUser(user: Partial<ManagedUser>): string | undefined {
  if (user.patientCode && user.patientCode.trim()) {
    return user.patientCode.trim().toUpperCase();
  }
  const matchDept = String(user.departmentOrCode || '').match(/BN-\d{4}-\d+/i);
  if (matchDept) return matchDept[0].toUpperCase();
  const matchUser = String(user.username || '').match(/^BN-\d{4}-\d+$/i);
  if (matchUser) return matchUser[0].toUpperCase();
  return undefined;
}

function generateUniquePatientCodeFromUsers(
  usersList: ManagedUser[],
  pendingList: PendingRegistrationItem[]
): string {
  const used = new Set<string>(['BN-2026-0891']);
  for (const u of usersList) {
    const code = extractPatientCodeFromUser(u);
    if (code) used.add(code);
  }
  for (const p of pendingList) {
    if (p.patientCode) used.add(p.patientCode.trim().toUpperCase());
  }

  let code = '';
  do {
    const num = Math.floor(1000 + Math.random() * 9000);
    code = `BN-2026-${num}`;
  } while (used.has(code));
  return code;
}

function getLockedSetFromStorage(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_LOCKED_USERS);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.map((x) => String(x).trim().toLowerCase()) : []);
  } catch {
    return new Set();
  }
}

function writeLockedUsersList(userList: ManagedUser[]) {
  try {
    const lockedUsernames = userList
      .filter((u) => u.status === 'Bị khóa')
      .map((u) => u.username.trim().toLowerCase());
    localStorage.setItem(STORAGE_LOCKED_USERS, JSON.stringify(lockedUsernames));
  } catch (err) {
    console.error('Lỗi lưu danh sách tài khoản bị khóa:', err);
  }
}

function normalizeRole(rawRole: unknown): UserRole {
  const upper = String(rawRole || 'PATIENT').toUpperCase();
  if (upper === 'ADMIN') return 'ADMIN';
  if (upper === 'DOCTOR') return 'DOCTOR';
  if (upper === 'NURSE' || upper === 'STAFF') return 'NURSE';
  return 'PATIENT';
}

function mapRawUserToManagedUser(
  p: any,
  idx: number,
  lockedSet: Set<string>,
  defaultSource: 'LOCAL' | 'BACKEND_PATIENT' = 'BACKEND_PATIENT'
): ManagedUser | null {
  if (!p || typeof p !== 'object') return null;
  const patientCode = String(p.patientCode ?? p.patient_code ?? p.code ?? '')
    .trim()
    .toUpperCase();
  const username = String(p.username ?? p.user_name ?? patientCode ?? p.email ?? '').trim();
  if (!username && !patientCode) return null;

  const finalUsername = username || patientCode;
  const fullName = String(p.fullName ?? p.full_name ?? p.name ?? finalUsername).trim();
  const statusUpper = String(p.status ?? '').toUpperCase();
  const isLocked =
    lockedSet.has(finalUsername.toLowerCase()) ||
    Boolean(p.isLocked ?? p.is_locked) ||
    statusUpper === 'LOCKED' ||
    statusUpper === 'BỊ KHÓA';

  const role = normalizeRole(p.role || 'PATIENT');
  const resolvedCode = patientCode || extractPatientCodeFromUser({ username: finalUsername });
  const assignedDoctor =
    role === 'PATIENT'
      ? String(p.assignedDoctor ?? p.assigned_doctor ?? '').trim() ||
        getAssignedDoctorForPatient(resolvedCode)
      : undefined;

  return {
    id: String(p.id ?? p._id ?? `${defaultSource.toLowerCase()}-${idx}-${finalUsername}`),
    username: finalUsername,
    fullName,
    email: String(
      p.email ?? `${(resolvedCode || finalUsername).toString().toLowerCase()}@cadiocare.local`
    ),
    role,
    departmentOrCode: String(
      p.departmentOrCode ??
        p.department_or_code ??
        (resolvedCode
          ? `Mã BN: ${resolvedCode}`
          : p.department || (role === 'PATIENT' ? 'Theo dõi ngoại trú Suy tim' : 'Khoa Tim Mạch'))
    ),
    patientCode: resolvedCode,
    assignedDoctor,
    status: isLocked ? 'Bị khóa' : 'Hoạt động',
    source: p.source === 'LOCAL' ? 'LOCAL' : defaultSource,
  };
}

// Lấy toàn bộ danh sách tài khoản từ Backend nếu có route /api/admin/users hoặc /api/users
async function fetchAllBackendUsers(lockedSet: Set<string>): Promise<ManagedUser[]> {
  const token = localStorage.getItem('access_token');
  const headers: HeadersInit = {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  for (const path of ['/api/admin/users', '/api/users']) {
    try {
      const res = await fetch(`${API_BASE_URL}${path}`, { headers });
      if (!res.ok) continue;
      const data = await res.json();
      const rawList = Array.isArray(data)
        ? data
        : Array.isArray(data?.users)
        ? data.users
        : Array.isArray(data?.data)
        ? data.data
        : [];

      const mapped = rawList
        .map((item: any, idx: number) => mapRawUserToManagedUser(item, idx, lockedSet, 'LOCAL'))
        .filter((u: ManagedUser | null): u is ManagedUser => Boolean(u));

      if (mapped.length > 0) {
        return mapped;
      }
    } catch {
      // Thử endpoint kế tiếp
    }
  }

  return [];
}

// Hàm lấy tài khoản bệnh nhân từ Backend (có fallback nếu endpoint chưa bật hoặc offline)
async function fetchBackendPatientAccounts(lockedSet: Set<string>): Promise<ManagedUser[]> {
  const token = localStorage.getItem('access_token');
  const headers: HeadersInit = {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const endpoints = ['/api/patients', '/api/users?role=PATIENT', '/api/auth/users'];

  for (const path of endpoints) {
    try {
      const res = await fetch(`${API_BASE_URL}${path}`, { headers });
      if (!res.ok) continue;
      const data = await res.json();
      const rawList = Array.isArray(data)
        ? data
        : Array.isArray(data?.patients)
        ? data.patients
        : Array.isArray(data?.users)
        ? data.users
        : Array.isArray(data?.data)
        ? data.data
        : [];

      const mapped = rawList
        .map((item: any, idx: number) =>
          mapRawUserToManagedUser(item, idx, lockedSet, 'BACKEND_PATIENT')
        )
        .filter((u: ManagedUser | null): u is ManagedUser => {
          if (!u) return false;
          if (path === '/api/auth/users') return u.role === 'PATIENT';
          return true;
        });

      if (mapped.length > 0) {
        return mapped;
      }
    } catch {
      // Thử endpoint kế tiếp
    }
  }

  return [
    {
      id: 'be-pt-0891',
      username: 'BN-2026-0891',
      fullName: 'Trần Văn Mạnh',
      email: 'bn.0891@cadiocare.local',
      role: 'PATIENT',
      departmentOrCode: 'Mã BN: BN-2026-0891',
      patientCode: 'BN-2026-0891',
      assignedDoctor: getAssignedDoctorForPatient('BN-2026-0891'),
      status: lockedSet.has('bn-2026-0891') ? 'Bị khóa' : 'Hoạt động',
      source: 'BACKEND_PATIENT',
    },
    {
      id: 'be-pt-0642',
      username: 'BN-2026-0642',
      fullName: 'Lê Thị Hòa',
      email: 'bn.0642@cadiocare.local',
      role: 'PATIENT',
      departmentOrCode: 'Mã BN: BN-2026-0642',
      patientCode: 'BN-2026-0642',
      assignedDoctor: getAssignedDoctorForPatient('BN-2026-0642'),
      status: lockedSet.has('bn-2026-0642') ? 'Bị khóa' : 'Hoạt động',
      source: 'BACKEND_PATIENT',
    },
  ];
}

export default function AdminUserManagement() {
  const [users, setUsers] = useState<ManagedUser[]>(() => {
    const lockedSet = getLockedSetFromStorage();
    try {
      const raw = localStorage.getItem(STORAGE_ADMIN_USERS);
      if (raw) {
        const parsed: ManagedUser[] = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((u) => {
            const code = extractPatientCodeFromUser(u);
            return {
              ...u,
              patientCode: code || u.patientCode,
              assignedDoctor:
                u.role === 'PATIENT'
                  ? u.assignedDoctor || getAssignedDoctorForPatient(code)
                  : undefined,
              status: lockedSet.has(u.username.trim().toLowerCase()) ? 'Bị khóa' : u.status,
            };
          });
        }
      }
    } catch (e) {
      console.error('Lỗi đọc danh sách người dùng:', e);
    }
    const seeded = INITIAL_USERS.map((u) =>
      lockedSet.has(u.username.trim().toLowerCase())
        ? { ...u, status: 'Bị khóa' as AccountStatus }
        : u
    );
    localStorage.setItem(STORAGE_ADMIN_USERS, JSON.stringify(seeded));
    return seeded;
  });

  const [pendingRegs, setPendingRegs] = useState<PendingRegistrationItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PENDING_REGISTRATIONS);
      if (raw) return JSON.parse(raw);
    } catch {}
    localStorage.setItem(STORAGE_PENDING_REGISTRATIONS, JSON.stringify(INITIAL_PENDING_REGS));
    return INITIAL_PENDING_REGS;
  });

  const [resetRequests, setResetRequests] = useState<PasswordResetRequestItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PASSWORD_RESET_REQUESTS);
      if (raw) return JSON.parse(raw);
    } catch {}
    localStorage.setItem(STORAGE_PASSWORD_RESET_REQUESTS, JSON.stringify(INITIAL_RESET_REQUESTS));
    return INITIAL_RESET_REQUESTS;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [loadingPatients, setLoadingPatients] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const doctorOptions = useMemo(() => {
    const names = new Set<string>(FALLBACK_DOCTORS);
    for (const u of users) {
      if (u.role === 'DOCTOR') {
        const label = (u.fullName || u.username || '').trim();
        if (label) names.add(label);
      }
    }
    return Array.from(names);
  }, [users]);

  // Modal cấp quyền cho yêu cầu đăng ký mới
  const [approvingReg, setApprovingReg] = useState<PendingRegistrationItem | null>(null);
  const [grantRole, setGrantRole] = useState<UserRole>('DOCTOR');
  const [grantDeptOrCode, setGrantDeptOrCode] = useState('Khoa Tim Mạch');
  const [grantDoctor, setGrantDoctor] = useState<string>(FALLBACK_DOCTORS[0]);

  // Modal đổi mật khẩu (quên mật khẩu / Admin đặt lại)
  const [passwordTargetUser, setPasswordTargetUser] = useState<ManagedUser | null>(null);
  const [activeResetReqId, setActiveResetReqId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const syncStorage = useCallback(
    (
      nextUsers: ManagedUser[],
      nextRegs: PendingRegistrationItem[],
      nextResets: PasswordResetRequestItem[]
    ) => {
      localStorage.setItem(STORAGE_ADMIN_USERS, JSON.stringify(nextUsers));
      writeLockedUsersList(nextUsers);
      localStorage.setItem(STORAGE_PENDING_REGISTRATIONS, JSON.stringify(nextRegs));
      localStorage.setItem(STORAGE_PASSWORD_RESET_REQUESTS, JSON.stringify(nextResets));
      notifyStorageUpdated();
    },
    []
  );

  // Đồng bộ tài khoản từ Backend (cả danh sách user nếu có và danh sách bệnh nhân)
  const loadBackendPatients = useCallback(async () => {
    setLoadingPatients(true);
    const lockedSet = getLockedSetFromStorage();
    const [backendAllUsers, backendPatients] = await Promise.all([
      fetchAllBackendUsers(lockedSet),
      fetchBackendPatientAccounts(lockedSet),
    ]);

    setUsers((prev) => {
      const mergedMap = new Map<string, ManagedUser>();

      for (const u of prev) {
        const key = u.username.trim().toLowerCase();
        if (!key) continue;
        const code = extractPatientCodeFromUser(u);
        mergedMap.set(key, {
          ...u,
          patientCode: code || u.patientCode,
          assignedDoctor:
            u.role === 'PATIENT'
              ? getAssignedDoctorForPatient(code) || u.assignedDoctor
              : undefined,
          status: lockedSet.has(key) ? ('Bị khóa' as AccountStatus) : u.status,
        });
      }

      for (const bu of backendAllUsers) {
        const key = bu.username.trim().toLowerCase();
        if (!key) continue;
        const prevItem = mergedMap.get(key);
        const code = extractPatientCodeFromUser(bu) || prevItem?.patientCode;
        mergedMap.set(key, {
          ...prevItem,
          ...bu,
          patientCode: code,
          assignedDoctor:
            bu.role === 'PATIENT'
              ? bu.assignedDoctor || prevItem?.assignedDoctor || getAssignedDoctorForPatient(code)
              : undefined,
          status: lockedSet.has(key) ? ('Bị khóa' as AccountStatus) : bu.status,
        });
      }

      for (const bp of backendPatients) {
        const key = bp.username.trim().toLowerCase();
        if (!key || mergedMap.has(key)) continue;
        mergedMap.set(key, bp);
      }

      const next = Array.from(mergedMap.values());
      localStorage.setItem(STORAGE_ADMIN_USERS, JSON.stringify(next));
      writeLockedUsersList(next);
      notifyStorageUpdated();
      return next;
    });

    setLoadingPatients(false);
  }, []);

  useEffect(() => {
    loadBackendPatients();
    const handleStorageSync = () => {
      const lockedSet = getLockedSetFromStorage();
      try {
        const rUsers = localStorage.getItem(STORAGE_ADMIN_USERS);
        const rRegs = localStorage.getItem(STORAGE_PENDING_REGISTRATIONS);
        const rResets = localStorage.getItem(STORAGE_PASSWORD_RESET_REQUESTS);
        if (rUsers) {
          const parsedUsers: ManagedUser[] = JSON.parse(rUsers);
          setUsers(
            parsedUsers.map((u) => {
              const code = extractPatientCodeFromUser(u);
              return {
                ...u,
                patientCode: code || u.patientCode,
                assignedDoctor:
                  u.role === 'PATIENT'
                    ? getAssignedDoctorForPatient(code) || u.assignedDoctor
                    : undefined,
                status: lockedSet.has(u.username.trim().toLowerCase()) ? 'Bị khóa' : u.status,
              };
            })
          );
        }
        if (rRegs) setPendingRegs(JSON.parse(rRegs));
        if (rResets) setResetRequests(JSON.parse(rResets));
      } catch {}
    };
    window.addEventListener('cadiocare-storage-updated', handleStorageSync);
    window.addEventListener('storage', handleStorageSync);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', handleStorageSync);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, [loadBackendPatients]);

  const prepareGrantModal = (reg: PendingRegistrationItem) => {
    const resolvedRole = normalizeRole(reg.requestedRole || reg.role || 'DOCTOR');
    setApprovingReg(reg);
    setGrantRole(resolvedRole);
    setGrantDoctor(doctorOptions[0] || FALLBACK_DOCTORS[0]);

    if (resolvedRole === 'PATIENT') {
      const candidateCode =
        reg.patientCode && reg.patientCode.trim().toUpperCase() !== 'BN-2026-0891'
          ? reg.patientCode.trim().toUpperCase()
          : generateUniquePatientCodeFromUsers(users, pendingRegs);
      setGrantDeptOrCode(`Mã BN: ${candidateCode}`);
      setGrantDoctor(getAssignedDoctorForPatient(candidateCode) || doctorOptions[0]);
    } else {
      setGrantDeptOrCode(
        reg.requestedDeptOrCode ||
          (resolvedRole === 'ADMIN' ? 'Phòng Quản trị Hệ thống' : 'Khoa Tim Mạch')
      );
    }
  };

  // Cấp quyền & tạo tài khoản chính thức từ yêu cầu đăng ký
  const handleConfirmGrantPermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingReg) return;

    let finalPatientCode: string | undefined;
    let finalDeptOrCode = grantDeptOrCode.trim() || 'Chưa phân công';
    const chosenDoctor = grantDoctor || doctorOptions[0] || FALLBACK_DOCTORS[0];

    if (grantRole === 'PATIENT') {
      const extracted =
        grantDeptOrCode.match(/BN-\d{4}-\d+/i)?.[0]?.toUpperCase() ||
        (approvingReg.patientCode &&
        approvingReg.patientCode.trim().toUpperCase() !== 'BN-2026-0891'
          ? approvingReg.patientCode.trim().toUpperCase()
          : generateUniquePatientCodeFromUsers(users, pendingRegs));

      finalPatientCode = extracted;
      finalDeptOrCode = `Mã BN: ${extracted}`;
      localStorage.setItem(
        `cadiocare_user_patient_code_${approvingReg.username.trim().toLowerCase()}`,
        extracted
      );
      setAssignedDoctorForPatient(extracted, chosenDoctor, 'Kỹ sư Quản trị (Admin)');
    }

    const token = localStorage.getItem('access_token');
    let syncedToServer = false;
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/users/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          registrationId: approvingReg.id,
          username: approvingReg.username,
          fullName: approvingReg.fullName,
          email: approvingReg.email,
          password: approvingReg.password,
          role: grantRole,
          departmentOrCode: finalDeptOrCode,
          patientCode: finalPatientCode,
          assignedDoctor: grantRole === 'PATIENT' ? chosenDoctor : undefined,
        }),
      });
      syncedToServer = res.ok;
    } catch {
      syncedToServer = false;
    }

    const createdUser: ManagedUser = {
      id: `usr-${Date.now()}`,
      username: approvingReg.username,
      fullName: approvingReg.fullName,
      email: approvingReg.email,
      password: approvingReg.password,
      role: grantRole,
      departmentOrCode: finalDeptOrCode,
      patientCode: finalPatientCode,
      assignedDoctor: grantRole === 'PATIENT' ? chosenDoctor : undefined,
      status: 'Hoạt động',
      source: 'LOCAL',
    };

    const nextUsers = [createdUser, ...users];
    const nextRegs = pendingRegs.filter((item) => item.id !== approvingReg.id);

    setUsers(nextUsers);
    setPendingRegs(nextRegs);
    syncStorage(nextUsers, nextRegs, resetRequests);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.1 / 6.2',
      action: 'Cấp quyền & kích hoạt tài khoản đăng ký mới',
      detail: `${createdUser.username} (${createdUser.fullName}) • Role: ${grantRole} • ${createdUser.departmentOrCode}${
        grantRole === 'PATIENT' ? ` • BS khám: ${chosenDoctor}` : ''
      }`,
    });

    const baseMsg = finalPatientCode
      ? `Đã cấp quyền PATIENT (${finalPatientCode}) cho ${createdUser.fullName} — Bác sĩ phụ trách: ${chosenDoctor}.`
      : `Đã cấp quyền ${grantRole} và kích hoạt tài khoản cho ${createdUser.fullName}.`;

    setBannerMsg(
      syncedToServer
        ? baseMsg
        : `${baseMsg} (Lưu trên trình duyệt hiện tại; Backend chưa bật API duyệt tài khoản nên máy khác có thể chưa tự thấy).`
    );
    setApprovingReg(null);
  };

  // Đổi bác sĩ phụ trách cho tài khoản bệnh nhân hiện có ngay tại bảng Admin
  const handleChangePatientDoctor = (user: ManagedUser, nextDoctor: string) => {
    const code = extractPatientCodeFromUser(user);
    if (code) {
      setAssignedDoctorForPatient(code, nextDoctor, 'Kỹ sư Quản trị (Admin)');
    }

    const nextUsers = users.map((u) =>
      u.id === user.id ? { ...u, assignedDoctor: nextDoctor } : u
    );
    setUsers(nextUsers);
    syncStorage(nextUsers, pendingRegs, resetRequests);

    setBannerMsg(
      `Đã cập nhật bác sĩ khám cho ${user.fullName}${code ? ` (${code})` : ''} thành ${nextDoctor}.`
    );
  };

  // Từ chối yêu cầu đăng ký
  const handleRejectRegistration = (reg: PendingRegistrationItem) => {
    const nextRegs = pendingRegs.filter((item) => item.id !== reg.id);
    setPendingRegs(nextRegs);
    syncStorage(users, nextRegs, resetRequests);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.1',
      action: 'Từ chối yêu cầu đăng ký tài khoản',
      detail: `${reg.username} (${reg.email})`,
    });

    setBannerMsg(`Đã từ chối yêu cầu đăng ký của ${reg.fullName}.`);
  };

  // Mở modal đổi mật khẩu cho tài khoản (hoặc xử lý yêu cầu quên mật khẩu)
  const openPasswordModal = (user: ManagedUser, resetReqId: string | null = null) => {
    setPasswordTargetUser(user);
    setActiveResetReqId(resetReqId);
    setNewPassword('');
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTargetUser || newPassword.trim().length < 6) return;

    const cleanPassword = newPassword.trim();
    const unameKey = passwordTargetUser.username.trim().toLowerCase();

    try {
      const rawOverrides = localStorage.getItem(STORAGE_PASSWORD_OVERRIDES);
      const overrides = rawOverrides ? JSON.parse(rawOverrides) : {};
      overrides[unameKey] = cleanPassword;
      if (passwordTargetUser.id) overrides[passwordTargetUser.id] = cleanPassword;
      localStorage.setItem(STORAGE_PASSWORD_OVERRIDES, JSON.stringify(overrides));
    } catch (err) {
      console.error('Lỗi lưu mật khẩu ghi đè:', err);
    }

    const token = localStorage.getItem('access_token');
    let syncedWithServer = false;

    const endpoints = [
      {
        url: `${API_BASE_URL}/api/admin/users/${encodeURIComponent(passwordTargetUser.id)}/reset-password`,
        method: 'POST',
      },
      {
        url: `${API_BASE_URL}/api/admin/users/reset-password`,
        method: 'POST',
      },
      {
        url: `${API_BASE_URL}/api/users/${encodeURIComponent(passwordTargetUser.id)}/password`,
        method: 'PUT',
      },
    ];

    for (const ep of endpoints) {
      try {
        const res = await fetch(ep.url, {
          method: ep.method,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            userId: passwordTargetUser.id,
            username: passwordTargetUser.username,
            newPassword: cleanPassword,
            password: cleanPassword,
          }),
        });
        if (res.ok) {
          syncedWithServer = true;
          break;
        }
      } catch {
        // Thử endpoint kế tiếp
      }
    }

    const nextUsers = users.map((u) =>
      u.id === passwordTargetUser.id || u.username.trim().toLowerCase() === unameKey
        ? { ...u, password: cleanPassword }
        : u
    );
    const nextResets = activeResetReqId
      ? resetRequests.map((r) =>
          r.id === activeResetReqId ? { ...r, status: 'RESOLVED' as const } : r
        )
      : resetRequests;

    setUsers(nextUsers);
    setResetRequests(nextResets);
    syncStorage(nextUsers, pendingRegs, nextResets);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.1',
      action: 'Admin đổi / đặt lại mật khẩu tài khoản',
      detail: `Tài khoản ${passwordTargetUser.username} (${passwordTargetUser.fullName})`,
    });

    setBannerMsg(
      syncedWithServer
        ? `Đã cập nhật mật khẩu mới cho tài khoản ${passwordTargetUser.username} và đồng bộ lên server.`
        : `Đã cập nhật mật khẩu mới cho ${passwordTargetUser.username} trên trình duyệt này. Lưu ý: Backend chưa phản hồi API đổi mật khẩu nên máy khác vẫn đang dùng mật khẩu cũ.`
    );
    setPasswordTargetUser(null);
    setActiveResetReqId(null);
    setNewPassword('');
  };

  // Khóa / mở khóa tài khoản + ghi đồng bộ STORAGE_LOCKED_USERS + gọi API backend nếu có
  const handleToggleLock = async (user: ManagedUser) => {
    const nextStatus: AccountStatus = user.status === 'Hoạt động' ? 'Bị khóa' : 'Hoạt động';
    const nextUsers = users.map((u) => (u.id === user.id ? { ...u, status: nextStatus } : u));

    setUsers(nextUsers);
    syncStorage(nextUsers, pendingRegs, resetRequests);

    const token = localStorage.getItem('access_token');
    try {
      await fetch(`${API_BASE_URL}/api/admin/users/${encodeURIComponent(user.username)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          isActive: nextStatus === 'Hoạt động',
          status: nextStatus,
        }),
      });
    } catch {
      // Bỏ qua nếu backend chưa có route này
    }

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.1',
      action: nextStatus === 'Bị khóa' ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
      detail: `${user.username} (${user.role})`,
    });

    setBannerMsg(
      `Đã ${nextStatus === 'Bị khóa' ? 'khóa' : 'mở khóa'} tài khoản ${user.username}.`
    );
  };

  const pendingResetCount = resetRequests.filter((r) => r.status === 'PENDING').length;

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
      const matchQuery =
        !q ||
        u.username.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.departmentOrCode.toLowerCase().includes(q) ||
        (u.patientCode || '').toLowerCase().includes(q) ||
        (u.assignedDoctor || '').toLowerCase().includes(q);
      return matchRole && matchQuery;
    });
  }, [users, searchQuery, roleFilter]);

  return (
    <div className="space-y-5 text-slate-100">
      {bannerMsg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          <span>{bannerMsg}</span>
          <button type="button" onClick={() => setBannerMsg(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 1. Hàng chờ cấp quyền cho tài khoản mới đăng ký */}
      {pendingRegs.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <UserPlus className="h-4 w-4" />
              <span>Tài khoản mới đăng ký chờ Admin cấp quyền ({pendingRegs.length})</span>
            </div>
            <span className="text-[11px] text-slate-400">Chỉ kích hoạt sau khi Admin cấp quyền</span>
          </div>

          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/80">
            {pendingRegs.map((reg) => {
              const displayRole = reg.requestedRole || reg.role || 'PATIENT';
              return (
                <div
                  key={reg.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-white">
                      {reg.fullName}{' '}
                      <span className="font-mono text-indigo-400">({reg.username})</span>
                      {reg.patientCode && (
                        <span className="ml-2 rounded bg-teal-500/15 px-2 py-0.5 font-mono text-[11px] text-teal-300 border border-teal-500/30">
                          {reg.patientCode}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {reg.email} • Đề xuất vai trò: <strong>{displayRole}</strong> • {reg.createdAt}
                    </div>
                    {reg.note && (
                      <div className="text-[11px] text-amber-200/80 mt-0.5">{reg.note}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => prepareGrantModal(reg)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Cấp quyền & Tạo tài khoản</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectRegistration(reg)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Từ chối</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Yêu cầu hỗ trợ quên mật khẩu cần Admin đổi */}
      {pendingResetCount > 0 && (
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
            <KeyRound className="h-4 w-4" />
            <span>Yêu cầu hỗ trợ quên mật khẩu ({pendingResetCount} chờ xử lý tại Admin)</span>
          </div>

          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/80">
            {resetRequests
              .filter((r) => r.status === 'PENDING')
              .map((req) => {
                const matchedUser =
                  users.find(
                    (u) =>
                      u.username.toLowerCase() === req.username.toLowerCase() ||
                      u.email.toLowerCase() === req.email.toLowerCase()
                  ) || {
                    id: `usr-reset-${req.id}`,
                    username: req.username,
                    fullName: req.fullName,
                    email: req.email,
                    role: 'PATIENT' as UserRole,
                    departmentOrCode: req.username,
                    status: 'Hoạt động' as AccountStatus,
                  };

                return (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                  >
                    <div>
                      <div className="font-bold text-white">
                        {req.fullName}{' '}
                        <span className="font-mono text-indigo-400">({req.username})</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {req.email} {req.contactInfo ? `• SĐT: ${req.contactInfo}` : ''} •{' '}
                        {req.requestedAt}
                      </div>
                      {req.reason && (
                        <div className="text-[11px] text-slate-300 mt-0.5">{req.reason}</div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openPasswordModal(matchedUser, req.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Đổi mật khẩu ngay</span>
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* 3. Thanh tìm kiếm, lọc vai trò (bao gồm PATIENT từ backend) & nút đồng bộ */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px]">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm tài khoản, họ tên, mã BN, bác sĩ khám, email..."
            className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadBackendPatients}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
            title="Đồng bộ tài khoản bệnh nhân từ Backend"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingPatients ? 'animate-spin' : ''}`} />
            <span>Tải BN từ Backend</span>
          </button>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
            className="rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-xs font-semibold text-white focus:border-indigo-500 focus:outline-none cursor-pointer"
          >
            <option value="ALL">Tất cả vai trò</option>
            <option value="ADMIN">ADMIN</option>
            <option value="DOCTOR">DOCTOR</option>
            <option value="NURSE">NURSE</option>
            <option value="PATIENT">PATIENT (Bệnh nhân)</option>
          </select>
        </div>
      </div>

      {/* 4. Bảng danh sách tài khoản (gồm ADMIN, DOCTOR, NURSE và PATIENT từ backend) */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3.5">Tài khoản & Họ tên</th>
                <th className="px-4 py-3.5">Vai trò (Role)</th>
                <th className="px-4 py-3.5">Khoa / Đơn vị / Mã BN</th>
                <th className="px-4 py-3.5">Bác sĩ khám (BN)</th>
                <th className="px-4 py-3.5">Trạng thái</th>
                <th className="px-5 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredUsers.map((u) => {
                const ptCode = extractPatientCodeFromUser(u);
                const currentDoc =
                  u.role === 'PATIENT'
                    ? u.assignedDoctor || getAssignedDoctorForPatient(ptCode)
                    : undefined;

                return (
                  <tr key={u.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-4">
                      <div className="font-bold text-sm text-white flex items-center gap-2">
                        <span>{u.fullName}</span>
                        {u.source === 'BACKEND_PATIENT' && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 border border-sky-500/30">
                            Backend BN
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {u.username} • {u.email}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${
                          u.role === 'ADMIN'
                            ? 'bg-purple-600/30 text-purple-300 border border-purple-500/40'
                            : u.role === 'DOCTOR'
                            ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40'
                            : u.role === 'NURSE'
                            ? 'bg-amber-600/30 text-amber-300 border border-amber-500/40'
                            : 'bg-teal-600/30 text-teal-300 border border-teal-500/40'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-slate-300">{u.departmentOrCode}</td>
                    <td className="px-4 py-4">
                      {u.role === 'PATIENT' ? (
                        <select
                          value={currentDoc || doctorOptions[0]}
                          onChange={(e) => handleChangePatientDoctor(u, e.target.value)}
                          className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-teal-200 focus:border-teal-400 focus:outline-none cursor-pointer"
                        >
                          {doctorOptions.map((docName) => (
                            <option key={docName} value={docName}>
                              {docName}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[11px] text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          u.status === 'Hoạt động'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPasswordModal(u, null)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-slate-700 cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Đổi mật khẩu</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleLock(u)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${
                            u.status === 'Hoạt động'
                              ? 'bg-rose-600 text-white hover:bg-rose-500'
                              : 'bg-emerald-600 text-white hover:bg-emerald-500'
                          }`}
                        >
                          {u.status === 'Hoạt động' ? (
                            <>
                              <Lock className="h-3.5 w-3.5" />
                              <span>Khóa tài khoản</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="h-3.5 w-3.5" />
                              <span>Mở khóa</span>
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Cấp quyền & Tạo tài khoản từ yêu cầu đăng ký */}
      {approvingReg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">Cấp Quyền & Tạo Tài Khoản</h3>
              </div>
              <button
                type="button"
                onClick={() => setApprovingReg(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmGrantPermission} className="space-y-3">
              <div className="rounded-xl bg-slate-800/70 p-3 text-slate-300 space-y-1">
                <div>
                  <strong>Họ tên:</strong> {approvingReg.fullName}
                </div>
                <div>
                  <strong>Tên đăng nhập:</strong> {approvingReg.username}
                </div>
                <div>
                  <strong>Email:</strong> {approvingReg.email}
                </div>
                {approvingReg.patientCode && (
                  <div>
                    <strong>Mã BN cấp riêng:</strong>{' '}
                    <span className="font-mono text-teal-300">{approvingReg.patientCode}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Cấp vai trò (Role)</label>
                <select
                  value={grantRole}
                  onChange={(e) => {
                    const nextR = e.target.value as UserRole;
                    setGrantRole(nextR);
                    if (nextR === 'PATIENT') {
                      const code =
                        approvingReg.patientCode &&
                        approvingReg.patientCode.trim().toUpperCase() !== 'BN-2026-0891'
                          ? approvingReg.patientCode.trim().toUpperCase()
                          : generateUniquePatientCodeFromUsers(users, pendingRegs);
                      setGrantDeptOrCode(`Mã BN: ${code}`);
                      setGrantDoctor(getAssignedDoctorForPatient(code) || doctorOptions[0]);
                    } else {
                      setGrantDeptOrCode(
                        nextR === 'ADMIN' ? 'Phòng Quản trị Hệ thống' : 'Khoa Tim Mạch'
                      );
                    }
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                >
                  <option value="DOCTOR">DOCTOR (Bác sĩ)</option>
                  <option value="NURSE">NURSE (Y tá / Tiếp đón)</option>
                  <option value="PATIENT">PATIENT (Bệnh nhân)</option>
                  <option value="ADMIN">ADMIN (Quản trị hệ thống)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  {grantRole === 'PATIENT' ? 'Mã bệnh nhân liên kết' : 'Khoa / Đơn vị'}
                </label>
                <input
                  type="text"
                  value={grantDeptOrCode}
                  onChange={(e) => setGrantDeptOrCode(e.target.value)}
                  placeholder={grantRole === 'PATIENT' ? 'VD: Mã BN: BN-2026-1234' : 'VD: Khoa Tim Mạch'}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                />
              </div>

              {grantRole === 'PATIENT' && (
                <div>
                  <label className="flex items-center gap-1.5 font-semibold text-teal-300 mb-1">
                    <Stethoscope className="h-3.5 w-3.5" />
                    <span>Chọn bác sĩ theo dõi & khám</span>
                  </label>
                  <select
                    value={grantDoctor}
                    onChange={(e) => setGrantDoctor(e.target.value)}
                    className="w-full rounded-xl border border-teal-500/40 bg-slate-800 px-3 py-2 text-white font-semibold"
                  >
                    {doctorOptions.map((docName) => (
                      <option key={docName} value={docName}>
                        {docName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setApprovingReg(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 cursor-pointer"
                >
                  Xác nhận cấp quyền
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Đổi mật khẩu cho người dùng khi quên mật khẩu */}
      {passwordTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-amber-400" />
                <h3 className="text-sm font-bold text-white">
                  Đổi Mật Khẩu — {passwordTargetUser.username}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTargetUser(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNewPassword} className="space-y-3">
              <p className="text-slate-400">
                Đặt lại mật khẩu cho tài khoản <strong>{passwordTargetUser.fullName}</strong> (
                {passwordTargetUser.email}) sau khi xác minh yêu cầu quên mật khẩu.
              </p>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Mật khẩu mới (tối thiểu 6 ký tự) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nhập mật khẩu mới..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setPasswordTargetUser(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500 cursor-pointer"
                >
                  Lưu mật khẩu mới
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}