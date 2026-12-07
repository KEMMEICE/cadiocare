import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShieldCheck,
  Users,
  KeyRound,
  FileText,
  Filter,
  History,
  CheckCircle2,
  UserPlus,
  Database,
  Download,
  Check,
  LogOut,
  Shield,
  Activity,
  X,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import {
  AuditLogEntry,
  appendAuditLog,
  notifyStorageUpdated,
  STORAGE_KEYS,
} from '../utils/cadiocareStorage';
import AdminUserManagement, {
  ManagedUser,
  STORAGE_ADMIN_USERS,
  STORAGE_PENDING_REGISTRATIONS,
  STORAGE_PASSWORD_RESET_REQUESTS,
} from './AdminUserManagement';

// --- ĐỊNH NGHĨA KIỂU DỮ LIỆU ---
export type RoleType = 'DOCTOR' | 'NURSE' | 'PATIENT' | 'ADMIN';

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: RoleType;
  actionType: string;
  description: string;
  ipAddress: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
}

export interface TemplateFieldItem {
  id: string;
  label: string;
  keyName: string;
  type: 'number' | 'select' | 'boolean' | 'multiselect' | 'text';
  required: boolean;
  unit?: string;
  options?: string[];
}

export interface MedicalTemplate {
  id: string;
  code: string;
  name: string;
  version: string;
  updated: string;
  status: 'Đang áp dụng' | 'Bản nháp' | 'Lưu trữ';
  targetGroup?: string;
  aiModelsLinked?: ('Diagnosis' | 'Lab/Test' | 'Treatment' | 'MedSafety')[];
  fields?: TemplateFieldItem[];
}

export interface RbacPermissionRow {
  id: string;
  module: string;
  doctor: boolean;
  doctorSelectable: boolean; // Chỉ 4 chức năng của Bác sĩ được phép tích chọn bật/tắt
  nurse: boolean;
  patient: boolean;
  admin: boolean;
  note: string;
}

interface BackupHistoryItem {
  id: string;
  fileName: string;
  createdAtText: string;
  sizeText: string;
  status: 'Thành công';
}

export const MEDICAL_TEMPLATES_STORAGE_KEY = 'cadiocare_medical_templates';
export const RBAC_PERMISSIONS_STORAGE_KEY = 'cadiocare_rbac_permissions_v2';
const BACKUP_HISTORY_STORAGE_KEY = 'cadiocare_backup_history';

const INITIAL_BACKUP_HISTORY: BackupHistoryItem[] = [
  {
    id: 'bkp-init-1',
    fileName: 'Cadiocare_Full_Backup_20261028_0200.sql.gz',
    createdAtText: 'Hôm nay, 02:00 AM • Tự động hóa hệ thống',
    sizeText: '4.8 GB',
    status: 'Thành công',
  },
  {
    id: 'bkp-init-2',
    fileName: 'Cadiocare_Full_Backup_20261027_0200.sql.gz',
    createdAtText: 'Hôm qua, 02:00 AM • Tự động hóa hệ thống',
    sizeText: '4.7 GB',
    status: 'Thành công',
  },
];

// Ma trận phân quyền RBAC:
// - Quản trị viên (ADMIN) có đầy đủ tất cả các chức năng
// - Bác sĩ (DOCTOR) chỉ có 4 chức năng được phép tích chọn để hoạt động
const INITIAL_RBAC_MATRIX: RbacPermissionRow[] = [
  {
    id: 'rbac-user-mgmt',
    module: 'Quản lý tài khoản & Phân quyền hệ thống',
    doctor: false,
    doctorSelectable: false,
    nurse: false,
    patient: false,
    admin: true,
    note: 'Chỉ Quản trị viên quản lý',
  },
  {
    id: 'rbac-ehr-view',
    module: 'Tra cứu & Xem hồ sơ bệnh án chi tiết',
    doctor: true,
    doctorSelectable: true,
    nurse: true,
    patient: false,
    admin: true,
    note: '1/4 chức năng tích chọn cho Bác sĩ',
  },
  {
    id: 'rbac-visit-open',
    module: 'Tiếp đón & Mở lượt khám ban đầu',
    doctor: true,
    doctorSelectable: true,
    nurse: true,
    patient: false,
    admin: true,
    note: '2/4 chức năng tích chọn cho Bác sĩ',
  },
  {
    id: 'rbac-ai-view',
    module: 'Xem gợi ý chẩn đoán & phác đồ AI-CDSS',
    doctor: true,
    doctorSelectable: true,
    nurse: false,
    patient: false,
    admin: true,
    note: '3/4 chức năng tích chọn cho Bác sĩ',
  },
  {
    id: 'rbac-ai-override',
    module: 'Phê duyệt / Ghi đè (Override) khuyến nghị AI',
    doctor: true,
    doctorSelectable: true,
    nurse: false,
    patient: false,
    admin: true,
    note: '4/4 chức năng tích chọn cho Bác sĩ',
  },
  {
    id: 'rbac-home-vitals',
    module: 'Nhập sinh hiệu hàng ngày tại nhà',
    doctor: false,
    doctorSelectable: false,
    nurse: false,
    patient: true,
    admin: true,
    note: 'Dành cho Bệnh nhân & Quản trị viên giám sát',
  },
  {
    id: 'rbac-audit-logs',
    module: 'Xem nhật ký kiểm toán hệ thống (Audit Logs)',
    doctor: false,
    doctorSelectable: false,
    nurse: false,
    patient: false,
    admin: true,
    note: 'Quản trị viên giám sát toàn bộ hệ thống',
  },
];

function normalizeRbacRows(rawList: unknown[]): RbacPermissionRow[] {
  return INITIAL_RBAC_MATRIX.map((defRow) => {
    const matched = Array.isArray(rawList)
      ? (rawList.find(
          (r) =>
            r &&
            typeof r === 'object' &&
            ((r as RbacPermissionRow).id === defRow.id ||
              (r as RbacPermissionRow).module === defRow.module)
        ) as Partial<RbacPermissionRow> | undefined)
      : undefined;

    const doctorAllowed = defRow.doctorSelectable
      ? typeof matched?.doctor === 'boolean'
        ? matched.doctor
        : defRow.doctor
      : defRow.doctor;

    return {
      ...defRow,
      doctor: doctorAllowed,
      doctorSelectable: defRow.doctorSelectable,
      nurse: typeof matched?.nurse === 'boolean' ? matched.nurse : defRow.nurse,
      patient: typeof matched?.patient === 'boolean' ? matched.patient : defRow.patient,
      admin: true,
    };
  });
}

// Danh sách mẫu bệnh án mặc định (Tiểu mục 6.3)
const INITIAL_MEDICAL_TEMPLATES: MedicalTemplate[] = [
  {
    id: 'tpl-01',
    code: 'HF-OUTPATIENT-V2',
    name: 'Mẫu Bệnh Án Ngoại Trú Suy Tim Chuyên Sâu',
    version: 'v2.4',
    updated: '15/10/2026',
    status: 'Đang áp dụng',
    targetGroup: 'Bệnh nhân suy tim ngoại trú & người cao tuổi',
    aiModelsLinked: ['Diagnosis', 'Lab/Test', 'Treatment', 'MedSafety'],
    fields: [
      { id: 'f1', label: 'Chỉ số LVEF', keyName: 'lvef_percent', type: 'number', required: true, unit: '%' },
      { id: 'f2', label: 'Phân độ NYHA', keyName: 'nyha_class', type: 'select', required: true, options: ['NYHA I', 'NYHA II', 'NYHA III', 'NYHA IV'] },
      { id: 'f3', label: 'Huyết áp tư thế (Nằm/Ngồi -> Đứng)', keyName: 'orthostatic_bp', type: 'text', required: true, unit: 'mmHg' },
      { id: 'f4', label: 'Đánh giá hội chứng Frailty', keyName: 'frailty_status', type: 'select', required: true, options: ['Không Frailty', 'Tiền Frailty', 'Frailty vừa', 'Frailty nặng'] },
      { id: 'f5', label: 'NT-proBNP / BNP', keyName: 'nt_probnp', type: 'number', required: false, unit: 'pg/mL' },
      { id: 'f6', label: 'Creatinine / eGFR', keyName: 'egfr_value', type: 'number', required: true, unit: 'mL/min/1.73m²' },
    ],
  },
  {
    id: 'tpl-02',
    code: 'HF-DISCHARGE-SUMMARY',
    name: 'Mẫu Tóm Tắt Hồ Sơ Ra Viện & Hướng Dẫn Điều Trị',
    version: 'v1.8',
    updated: '10/09/2026',
    status: 'Đang áp dụng',
    targetGroup: 'Bệnh nhân sau đợt suy tim cấp / nhập viện',
    aiModelsLinked: ['Treatment', 'MedSafety'],
    fields: [
      { id: 'd1', label: 'Kiểu hình suy tim', keyName: 'hf_phenotype', type: 'select', required: true, options: ['HFrEF (EF ≤40%)', 'HFmrEF (EF 41–49%)', 'HFpEF (EF ≥50%)'] },
      { id: 'd2', label: 'Cân nặng ổn định lúc ra viện', keyName: 'discharge_weight_kg', type: 'number', required: true, unit: 'kg' },
      { id: 'd3', label: 'Phác đồ 4 trụ cột & Lợi tiểu', keyName: 'gdmt_regimen_notes', type: 'text', required: true },
    ],
  },
  {
    id: 'tpl-03',
    code: 'AI-CDSS-REC-FORM',
    name: 'Mẫu Ghi Nhận Quyết Định Phê Duyệt / Ghi Đè AI',
    version: 'v3.0',
    updated: '20/10/2026',
    status: 'Bản nháp',
    targetGroup: 'Kiểm duyệt lâm sàng Human-in-the-Loop của Bác sĩ',
    aiModelsLinked: ['Diagnosis', 'Lab/Test', 'Treatment', 'MedSafety'],
    fields: [
      { id: 'a1', label: 'Quyết định của Bác sĩ', keyName: 'doctor_decision', type: 'select', required: true, options: ['Đồng ý (Accept)', 'Ghi đè / Từ chối (Override)'] },
      { id: 'a2', label: 'Lý do ghi đè lâm sàng', keyName: 'override_reason', type: 'text', required: false },
    ],
  },
];

const PRESET_FIELD_SUGGESTIONS: Omit<TemplateFieldItem, 'id'>[] = [
  { label: 'Mức độ phù ngoại biên (1–5)', keyName: 'edema_level', type: 'select', required: true, options: ['1', '2', '3', '4', '5'] },
  { label: 'Biểu hiện không điển hình người cao tuổi', keyName: 'atypical_geriatric_symptoms', type: 'multiselect', required: false, options: ['Lú lẫn / Sảng', 'Té ngã', 'Chán ăn / Sụt cân', 'Mất ngủ', 'Giảm vận động'] },
  { label: 'Bệnh đồng mắc (THA, ĐTĐ, CKD, Rung nhĩ, COPD)', keyName: 'comorbidities', type: 'multiselect', required: true, options: ['Tăng huyết áp', 'Đái tháo đường', 'Bệnh thận mạn (CKD)', 'Rung nhĩ', 'COPD', 'Thiếu máu / Thiếu sắt'] },
  { label: 'Ferritin & TSAT', keyName: 'iron_panel_ferritin_tsat', type: 'text', required: false },
  { label: 'Điện giải đồ (Na+ / K+)', keyName: 'electrolytes_na_k', type: 'text', required: true, unit: 'mmol/L' },
];

function mapStoredLogToAdminItem(entry: AuditLogEntry): AuditLogItem {
  const normalizedRole: RoleType =
    entry.role === 'STAFF' ? 'NURSE' : (entry.role as RoleType);

  let actionType = `BPC_${entry.bpcCode.replace(/[^a-zA-Z0-9]/g, '_')}`;
  if (entry.action.includes('sinh hiệu')) actionType = 'UPDATE_VITALS';
  else if (entry.action.includes('Mở Doctor Dashboard')) actionType = 'OPEN_VISIT';
  else if (entry.action.includes('xác nhận cảnh báo')) actionType = 'ACK_ALERT';
  else if (entry.action.includes('nhận định khám')) actionType = 'CLINICAL_NOTE';
  else if (entry.action.includes('Đặt lịch')) actionType = 'BOOK_APPOINTMENT';

  const textLower = `${entry.action} ${entry.detail}`.toLowerCase();
  const severity: 'INFO' | 'WARN' | 'CRITICAL' =
    textLower.includes('nguy cơ cao') || textLower.includes('cảnh báo đỏ') || textLower.includes('khẩn')
      ? 'CRITICAL'
      : textLower.includes('cảnh báo') || textLower.includes('từ chối') || textLower.includes('override')
      ? 'WARN'
      : 'INFO';

  return {
    id: entry.id,
    timestamp: entry.timestamp,
    actorName: entry.actor,
    actorRole: normalizedRole,
    actionType,
    description: `${entry.action} — ${entry.detail}`,
    ipAddress:
      normalizedRole === 'PATIENT'
        ? '14.232.118.45 (Cổng Bệnh nhân)'
        : '192.168.1.104 (Máy trạm Khoa Tim mạch)',
    severity,
  };
}

function readUserStatsFromStorage() {
  try {
    const rawUsers = localStorage.getItem(STORAGE_ADMIN_USERS);
    const list: ManagedUser[] = rawUsers ? JSON.parse(rawUsers) : [];
    const total = Array.isArray(list) ? list.length : 0;
    const active = Array.isArray(list)
      ? list.filter((u) => u.status === 'Hoạt động').length
      : 0;

    const rawRegs = localStorage.getItem(STORAGE_PENDING_REGISTRATIONS);
    const regs = rawRegs ? JSON.parse(rawRegs) : [];
    const pendingRegsCount = Array.isArray(regs) ? regs.length : 0;

    const rawResets = localStorage.getItem(STORAGE_PASSWORD_RESET_REQUESTS);
    const resets = rawResets ? JSON.parse(rawResets) : [];
    const pendingResetsCount = Array.isArray(resets)
      ? resets.filter((r: { status?: string }) => r.status === 'PENDING').length
      : 0;

    return { total, active, pendingActionCount: pendingRegsCount + pendingResetsCount };
  } catch {
    return { total: 0, active: 0, pendingActionCount: 0 };
  }
}

export default function AdminSystemDashboard() {
  const [activeTab, setActiveTab] = useState<'users' | 'rbac' | 'audit' | 'templates' | 'backup'>('users');
  const [userStats, setUserStats] = useState(() => readUserStatsFromStorage());
  const [storedLogs, setStoredLogs] = useState<AuditLogItem[]>([]);

  // State 6.2 Phân quyền RBAC
  const [rbacMatrix, setRbacMatrix] = useState<RbacPermissionRow[]>(() => {
    try {
      const saved = localStorage.getItem(RBAC_PERMISSIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return normalizeRbacRows(parsed);
        }
      }
    } catch (e) {
      console.error('Lỗi đọc cấu hình RBAC:', e);
    }
    const seeded = normalizeRbacRows(INITIAL_RBAC_MATRIX);
    try {
      localStorage.setItem(RBAC_PERMISSIONS_STORAGE_KEY, JSON.stringify(seeded));
    } catch {
      // Bỏ qua nếu storage không khả dụng
    }
    return seeded;
  });

  // State 6.5 Backup
  const [backupHistory, setBackupHistory] = useState<BackupHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem(BACKUP_HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error('Lỗi đọc lịch sử backup:', e);
    }
    return INITIAL_BACKUP_HISTORY;
  });
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);

  // State 6.3 Mẫu Bệnh Án
  const [medicalTemplates, setMedicalTemplates] = useState<MedicalTemplate[]>(() => {
    try {
      const saved = localStorage.getItem(MEDICAL_TEMPLATES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error('Lỗi đọc mẫu bệnh án:', e);
    }
    localStorage.setItem(MEDICAL_TEMPLATES_STORAGE_KEY, JSON.stringify(INITIAL_MEDICAL_TEMPLATES));
    return INITIAL_MEDICAL_TEMPLATES;
  });

  const [isCreateTemplateOpen, setIsCreateTemplateOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<MedicalTemplate | null>(null);
  const [tplCode, setTplCode] = useState('HF-GERIATRIC-V1');
  const [tplName, setTplName] = useState('');
  const [tplVersion, setTplVersion] = useState('v1.0');
  const [tplStatus, setTplStatus] = useState<'Đang áp dụng' | 'Bản nháp'>('Đang áp dụng');
  const [tplTargetGroup, setTplTargetGroup] = useState('Bệnh nhân suy tim cao tuổi (≥70 tuổi)');
  const [tplAiModels, setTplAiModels] = useState<('Diagnosis' | 'Lab/Test' | 'Treatment' | 'MedSafety')[]>([
    'Diagnosis',
    'Treatment',
    'MedSafety',
  ]);
  const [tplFields, setTplFields] = useState<TemplateFieldItem[]>([
    { id: 'init-1', label: 'Chỉ số LVEF', keyName: 'lvef_percent', type: 'number', required: true, unit: '%' },
    { id: 'init-2', label: 'Phân độ NYHA', keyName: 'nyha_class', type: 'select', required: true, options: ['I', 'II', 'III', 'IV'] },
    { id: 'init-3', label: 'Đánh giá Frailty', keyName: 'frailty_level', type: 'select', required: true, options: ['Nhẹ', 'Vừa', 'Nặng'] },
  ]);
  const [customFieldLabel, setCustomFieldLabel] = useState('');
  const [customFieldKey, setCustomFieldKey] = useState('');
  const [customFieldUnit, setCustomFieldUnit] = useState('');

  const [logSeverityFilter, setLogSeverityFilter] = useState<string>('ALL');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const saveTemplatesToStorage = useCallback((list: MedicalTemplate[]) => {
    try {
      localStorage.setItem(MEDICAL_TEMPLATES_STORAGE_KEY, JSON.stringify(list));
      notifyStorageUpdated();
    } catch (e) {
      console.error('Lỗi lưu mẫu bệnh án:', e);
    }
  }, []);

  const refreshUserStats = useCallback(() => {
    setUserStats(readUserStatsFromStorage());
  }, []);

  const loadAuditLogsFromStorage = useCallback(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      const parsed: AuditLogEntry[] = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        setStoredLogs(parsed.map(mapStoredLogToAdminItem));
      }
    } catch (err) {
      console.error('Lỗi đọc Nhật ký Audit từ localStorage:', err);
    }
  }, []);

  useEffect(() => {
    refreshUserStats();
    loadAuditLogsFromStorage();

    const handleStorageSync = () => {
      refreshUserStats();
      loadAuditLogsFromStorage();
      try {
        const savedRbac = localStorage.getItem(RBAC_PERMISSIONS_STORAGE_KEY);
        if (savedRbac) {
          const parsed = JSON.parse(savedRbac);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setRbacMatrix(normalizeRbacRows(parsed));
          }
        }
      } catch {
        // Bỏ qua lỗi đồng bộ storage
      }
    };

    window.addEventListener('cadiocare-storage-updated', handleStorageSync);
    window.addEventListener('storage', handleStorageSync);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', handleStorageSync);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, [refreshUserStats, loadAuditLogsFromStorage]);

  const logs = useMemo(() => storedLogs, [storedLogs]);

  const selectableDoctorRows = useMemo(
    () => rbacMatrix.filter((row) => row.doctorSelectable),
    [rbacMatrix]
  );

  const enabledDoctorCount = useMemo(
    () => selectableDoctorRows.filter((row) => row.doctor).length,
    [selectableDoctorRows]
  );

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleLogout = () => {
    sessionStorage.removeItem('access_token');
    sessionStorage.removeItem('user_role');
    sessionStorage.removeItem('username');
    sessionStorage.removeItem('patient_code');
    sessionStorage.removeItem('full_name');
    sessionStorage.removeItem('doctor_code');
    sessionStorage.removeItem('department');
    sessionStorage.removeItem('cadiocare_current_user');
    window.location.reload();
  };

  // --- XỬ LÝ TÍCH CHỌN 4 CHỨC NĂNG CỦA BÁC SĨ (6.2) ---
  const handleToggleDoctorPermission = (rowId: string) => {
    const targetRow = rbacMatrix.find((r) => r.id === rowId);
    if (!targetRow || !targetRow.doctorSelectable) return;

    const nextDoctorAllowed = !targetRow.doctor;
    const nextMatrix = normalizeRbacRows(
      rbacMatrix.map((row) =>
        row.id === rowId
          ? { ...row, doctor: nextDoctorAllowed, admin: true }
          : { ...row, admin: true }
      )
    );

    setRbacMatrix(nextMatrix);
    try {
      localStorage.setItem(RBAC_PERMISSIONS_STORAGE_KEY, JSON.stringify(nextMatrix));
    } catch (e) {
      console.error('Lỗi lưu phân quyền RBAC:', e);
    }

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.2',
      action: nextDoctorAllowed
        ? 'Cấp quyền chức năng cho Bác sĩ'
        : 'Thu hồi quyền chức năng của Bác sĩ',
      detail: `${targetRow.module} • Bác sĩ: ${nextDoctorAllowed ? 'Được phép' : 'Không được phép'}`,
    });

    notifyStorageUpdated();
    showToast(
      nextDoctorAllowed
        ? `Đã CHO PHÉP Bác sĩ thực hiện: "${targetRow.module}"`
        : `Đã TẮT quyền của Bác sĩ đối với: "${targetRow.module}"`
    );
  };

  const handleSetSelectableDoctorPermissions = (allowed: boolean) => {
    const nextMatrix = normalizeRbacRows(
      rbacMatrix.map((row) =>
        row.doctorSelectable
          ? { ...row, doctor: allowed, admin: true }
          : { ...row, admin: true }
      )
    );
    setRbacMatrix(nextMatrix);
    try {
      localStorage.setItem(RBAC_PERMISSIONS_STORAGE_KEY, JSON.stringify(nextMatrix));
    } catch (e) {
      console.error('Lỗi lưu phân quyền RBAC:', e);
    }

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.2',
      action: allowed
        ? 'Bật 4 chức năng có thể chọn cho Bác sĩ'
        : 'Bỏ chọn 4 chức năng có thể chọn của Bác sĩ',
      detail: 'Áp dụng trên 4 chức năng của Bác sĩ',
    });

    notifyStorageUpdated();
    showToast(
      allowed
        ? 'Đã tích chọn đủ 4/4 chức năng cho Bác sĩ.'
        : 'Đã bỏ chọn cả 4 chức năng của Bác sĩ.'
    );
  };

  const handleResetRbacDefault = () => {
    const resetMatrix = normalizeRbacRows(INITIAL_RBAC_MATRIX);
    setRbacMatrix(resetMatrix);
    try {
      localStorage.setItem(RBAC_PERMISSIONS_STORAGE_KEY, JSON.stringify(resetMatrix));
    } catch (e) {
      console.error('Lỗi khôi phục RBAC mặc định:', e);
    }

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.2',
      action: 'Khôi phục ma trận RBAC mặc định',
      detail: 'Quản trị viên giữ toàn quyền; 4 chức năng Bác sĩ về cấu hình mặc định',
    });

    notifyStorageUpdated();
    showToast('Đã khôi phục cấu hình ma trận phân quyền RBAC mặc định.');
  };

  // --- XỬ LÝ SAO LƯU BACKUP THỦ CÔNG (6.5) ---
  const handleCreateBackupNow = () => {
    if (isCreatingBackup) return;
    setIsCreatingBackup(true);

    try {
      const snapshot: Record<string, unknown> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const rawVal = localStorage.getItem(key);
        try {
          snapshot[key] = rawVal ? JSON.parse(rawVal) : null;
        } catch {
          snapshot[key] = rawVal;
        }
      }

      const jsonContent = JSON.stringify(
        {
          system: 'CADIOCARE - Bệnh viện Hữu Nghị',
          exportedAt: new Date().toISOString(),
          keysCount: Object.keys(snapshot).length,
          data: snapshot,
        },
        null,
        2
      );

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const fileName = `Cadiocare_Manual_Backup_${stamp}.json`;

      const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const bytes = new Blob([jsonContent]).size;
      const sizeText =
        bytes >= 1024 * 1024
          ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
          : `${Math.max(1, Math.round(bytes / 1024))} KB`;

      const newEntry: BackupHistoryItem = {
        id: `bkp-${Date.now()}`,
        fileName,
        createdAtText: `${now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ${now.toLocaleDateString('vi-VN')} • Thao tác thủ công`,
        sizeText,
        status: 'Thành công',
      };

      const nextHistory = [newEntry, ...backupHistory];
      setBackupHistory(nextHistory);
      localStorage.setItem(BACKUP_HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));

      appendAuditLog({
        actor: 'Kỹ sư Quản trị (Admin)',
        role: 'ADMIN',
        bpcCode: '6.5',
        action: 'Tạo bản Backup thủ công',
        detail: `Đã xuất file ${fileName} (${sizeText})`,
      });

      notifyStorageUpdated();
      showToast(`Đã tạo bản backup "${fileName}" và lưu vào lịch sử!`);
    } catch (err) {
      console.error('Lỗi tạo bản backup:', err);
      showToast('Không thể tạo bản backup. Vui lòng thử lại!');
    } finally {
      setIsCreatingBackup(false);
    }
  };

  // --- XỬ LÝ TẠO & CẤU HÌNH MẪU BỆNH ÁN (6.3) ---
  const toggleTemplateAiModel = (model: 'Diagnosis' | 'Lab/Test' | 'Treatment' | 'MedSafety') => {
    setTplAiModels((prev) =>
      prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model]
    );
  };

  const addPresetFieldToNewTemplate = (preset: Omit<TemplateFieldItem, 'id'>) => {
    if (tplFields.some((f) => f.keyName === preset.keyName)) return;
    setTplFields((prev) => [
      ...prev,
      { ...preset, id: `tf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
    ]);
  };

  const handleAddCustomFieldToNewTemplate = () => {
    if (!customFieldLabel.trim()) return;
    const normalizedKey =
      customFieldKey.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') ||
      `field_${Date.now()}`;

    setTplFields((prev) => [
      ...prev,
      {
        id: `tf-${Date.now()}`,
        label: customFieldLabel.trim(),
        keyName: normalizedKey,
        type: 'text',
        required: false,
        unit: customFieldUnit.trim() || undefined,
      },
    ]);
    setCustomFieldLabel('');
    setCustomFieldKey('');
    setCustomFieldUnit('');
  };

  const handleCreateMedicalTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplCode.trim()) return;

    const today = new Date().toLocaleDateString('vi-VN');
    const created: MedicalTemplate = {
      id: `tpl-${Date.now()}`,
      code: tplCode.trim().toUpperCase(),
      name: tplName.trim(),
      version: tplVersion.trim() || 'v1.0',
      updated: today,
      status: tplStatus,
      targetGroup: tplTargetGroup.trim() || 'Bệnh nhân suy tim',
      aiModelsLinked: tplAiModels,
      fields: tplFields,
    };

    const nextList = [created, ...medicalTemplates];
    setMedicalTemplates(nextList);
    saveTemplatesToStorage(nextList);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.3',
      action: 'Tạo mẫu bệnh án chuẩn mới',
      detail: `${created.code} - ${created.name} (${created.version}, ${created.status})`,
    });

    setTplName('');
    setIsCreateTemplateOpen(false);
    showToast(`Đã tạo mẫu bệnh án ${created.code} và đồng bộ sang hệ thống!`);
  };

  const handleSaveTemplateConfig = () => {
    if (!editingTemplate) return;
    const today = new Date().toLocaleDateString('vi-VN');
    const updatedTpl: MedicalTemplate = { ...editingTemplate, updated: today };
    const nextList = medicalTemplates.map((t) => (t.id === updatedTpl.id ? updatedTpl : t));

    setMedicalTemplates(nextList);
    saveTemplatesToStorage(nextList);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.3',
      action: 'Cập nhật cấu hình mẫu bệnh án',
      detail: `${updatedTpl.code} - ${updatedTpl.name} (${updatedTpl.status})`,
    });

    setEditingTemplate(null);
    showToast(`Đã cập nhật cấu hình mẫu ${updatedTpl.code}!`);
  };

  const filteredLogs = logs.filter((l) => {
    return logSeverityFilter === 'ALL' || l.severity === logSeverityFilter;
  });

  return (
    <div className="space-y-6 font-sans text-slate-800 antialiased p-6 bg-slate-900 min-h-screen">
      {/* Toast thông báo */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center space-x-3 rounded-2xl bg-slate-900 px-5 py-3.5 text-sm text-white shadow-2xl border border-slate-700">
          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* HEADER CHUẨN ADMIN */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-3xl bg-slate-800 p-6 border border-slate-700 shadow-xl">
        <div className="flex items-center space-x-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/30">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              CADIOCARE • Trung tâm Quản trị Hệ thống (Admin)
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Xin chào, Kỹ sư Quản trị • Phân quyền RBAC & Bảo mật hệ thống dữ liệu dùng chung
            </p>
          </div>
        </div>

        <button
          onClick={handleLogout}
          className="inline-flex items-center space-x-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors shadow-md cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>Đăng xuất hệ thống</span>
        </button>
      </div>

      {/* THÔNG SỐ TỔNG QUAN (METRICS CARDS) */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-slate-800 p-4 border border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400 font-semibold uppercase">Tổng tài khoản thực</p>
            <p className="text-lg font-bold text-white mt-1">
              {userStats.active} / {userStats.total} hoạt động
            </p>
          </div>
          <Users className="h-8 w-8 text-indigo-400" />
        </div>

        <div className="rounded-2xl bg-slate-800 p-4 border border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400 font-semibold uppercase">HL7/FHIR Gateway</p>
            <p className="text-lg font-bold text-emerald-400 mt-1">Online (42ms)</p>
          </div>
          <Activity className="h-8 w-8 text-emerald-400" />
        </div>

        <div className="rounded-2xl bg-slate-800 p-4 border border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400 font-semibold uppercase">Cơ chế bảo mật</p>
            <p className="text-lg font-bold text-purple-400 mt-1">RBAC + JWT</p>
          </div>
          <ShieldCheck className="h-8 w-8 text-purple-400" />
        </div>

        <div className="rounded-2xl bg-slate-800 p-4 border border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400 font-semibold uppercase">Audit Logs</p>
            <p className="text-lg font-bold text-amber-400 mt-1">Đang ghi vết ({logs.length})</p>
          </div>
          <History className="h-8 w-8 text-amber-400" />
        </div>
      </div>

      {/* THANH CHUYỂN ĐỔI TABS CHÍNH (5 TABS KHỚP SƠ ĐỒ 6.1 - 6.5) */}
      <div className="flex flex-wrap gap-2 border-b border-slate-700 pb-3">
        <button
          onClick={() => setActiveTab('users')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold transition-all rounded-xl cursor-pointer ${
            activeTab === 'users'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>6.1 Người Dùng ({userStats.total})</span>
          {userStats.pendingActionCount > 0 && (
            <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950">
              {userStats.pendingActionCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('rbac')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold transition-all rounded-xl cursor-pointer ${
            activeTab === 'rbac'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <KeyRound className="h-4 w-4" />
          <span>6.2 Phân Quyền RBAC</span>
        </button>

        <button
          onClick={() => setActiveTab('templates')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold transition-all rounded-xl cursor-pointer ${
            activeTab === 'templates'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>6.3 Mẫu Bệnh Án ({medicalTemplates.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('audit')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold transition-all rounded-xl cursor-pointer ${
            activeTab === 'audit'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <History className="h-4 w-4" />
          <span>6.4 Nhật Ký Audit ({logs.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('backup')}
          className={`flex items-center space-x-2 px-4 py-2.5 text-xs font-bold transition-all rounded-xl cursor-pointer ${
            activeTab === 'backup'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <Database className="h-4 w-4" />
          <span>6.5 Sao Lưu / Backup</span>
        </button>
      </div>

      {/* ================= TAB 1: QUẢN LÝ NGƯỜI DÙNG (6.1) ================= */}
      {activeTab === 'users' && <AdminUserManagement />}

      {/* ================= TAB 2: PHÂN QUYỀN RBAC (6.2) ================= */}
      {activeTab === 'rbac' && (
        <div className="rounded-2xl border border-slate-700 bg-slate-800 p-6 shadow-sm space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-700 pb-4">
            <div>
              <h3 className="text-sm font-bold text-white">
                Ma Trận Phân Quyền Truy Cập (RBAC Matrix)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Quản trị viên có <strong className="text-purple-400">đầy đủ tất cả chức năng</strong>. Cột <strong className="text-emerald-400">Bác sĩ</strong> chỉ cho phép tích chọn bật/tắt trên <strong className="text-white">4 chức năng chuyên môn</strong> để Bác sĩ hoạt động.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-1.5 text-slate-300 font-semibold">
                Chức năng Bác sĩ bật:{' '}
                <strong className="text-emerald-400">
                  {enabledDoctorCount}/{selectableDoctorRows.length}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => handleSetSelectableDoctorPermissions(true)}
                className="rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 px-3 py-1.5 font-bold text-emerald-300 cursor-pointer"
              >
                Bật 4 chức năng BS
              </button>
              <button
                type="button"
                onClick={() => handleSetSelectableDoctorPermissions(false)}
                className="rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 px-3 py-1.5 font-bold text-rose-300 cursor-pointer"
              >
                Tắt 4 chức năng BS
              </button>
              <button
                type="button"
                onClick={handleResetRbacDefault}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 hover:bg-slate-700 border border-slate-600 px-3 py-1.5 font-semibold text-slate-300 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Mặc định</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse text-slate-300">
              <thead className="bg-slate-900 text-slate-400 font-bold uppercase border-b border-slate-700">
                <tr>
                  <th className="p-3.5">Chức Năng / Phân Hệ Hệ Thống</th>
                  <th className="p-3.5 text-center">
                    <div className="text-emerald-400">Bác Sĩ</div>
                    <div className="text-[10px] font-normal normal-case text-slate-400">
                      (Chỉ 4 chức năng tích chọn)
                    </div>
                  </th>
                  <th className="p-3.5 text-center">Y Tế</th>
                  <th className="p-3.5 text-center">Bệnh Nhân</th>
                  <th className="p-3.5 text-center">
                    <div className="text-purple-400">Quản Trị Viên</div>
                    <div className="text-[10px] font-normal normal-case text-slate-400">
                      (Tất cả chức năng)
                    </div>
                  </th>
                  <th className="p-3.5">Ghi Chú Nghiệp Vụ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700">
                {rbacMatrix.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-700/50 transition-colors">
                    <td className="p-3.5 font-semibold text-white">{item.module}</td>

                    <td className="p-3.5 text-center">
                      {item.doctorSelectable ? (
                        <label className="inline-flex items-center justify-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={item.doctor}
                            onChange={() => handleToggleDoctorPermission(item.id)}
                            aria-label={`Cho phép bác sĩ: ${item.module}`}
                            className="h-4 w-4 rounded border-slate-500 bg-slate-900 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                          />
                          <span
                            className={`text-[11px] font-bold ${
                              item.doctor ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {item.doctor ? 'Cho phép' : 'Không cho phép'}
                          </span>
                        </label>
                      ) : (
                        <span
                          className="text-slate-600 font-bold"
                          title="Không nằm trong 4 chức năng tích chọn của Bác sĩ"
                        >
                          -
                        </span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      {item.nurse ? (
                        <span className="text-emerald-400 font-bold text-base">✓</span>
                      ) : (
                        <span className="text-slate-600">-</span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      {item.patient ? (
                        <span className="text-emerald-400 font-bold text-base">✓</span>
                      ) : (
                        <span className="text-slate-600">-</span>
                      )}
                    </td>

                    <td className="p-3.5 text-center">
                      <span
                        title="Quản trị viên có toàn quyền quản lý"
                        className="inline-flex items-center gap-1 rounded-full bg-purple-950/80 border border-purple-700/60 px-2.5 py-0.5 text-[11px] font-bold text-purple-300"
                      >
                        <span>✓</span>
                        <span>Toàn quyền</span>
                      </span>
                    </td>

                    <td className="p-3.5 text-slate-400 italic">{item.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: QUẢN LÝ MẪU BỆNH ÁN (6.3) ================= */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-700 bg-slate-800 p-4 shadow-sm flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">Quản Lý Các Mẫu Bệnh Án Chuẩn (Medical Record Templates)</h3>
              <p className="text-xs text-slate-400">
                Cấu hình form nhập liệu chuyên khoa suy tim chuẩn hóa theo Bộ Y tế, khuyến cáo lão khoa và định dạng AI-CDSS.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCreateTemplateOpen(true)}
              className="inline-flex items-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-indigo-700 cursor-pointer shrink-0"
            >
              <UserPlus className="mr-1.5 h-3.5 w-3.5" />
              Tạo mẫu mới
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-700 bg-slate-800 shadow-sm">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-900/60 text-xs font-bold uppercase text-slate-400 border-b border-slate-700">
                <tr>
                  <th className="px-6 py-3.5">Mã Mẫu & Tên Biểu Mẫu</th>
                  <th className="px-4 py-3.5">Phiên Bản</th>
                  <th className="px-4 py-3.5">Cập Nhật Gần Nhất</th>
                  <th className="px-4 py-3.5 text-center">Trạng Thái</th>
                  <th className="px-6 py-3.5 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700 text-xs">
                {medicalTemplates.map((tpl) => (
                  <tr key={tpl.id} className="hover:bg-slate-700/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="font-bold text-white text-sm">{tpl.name}</div>
                      <div className="font-mono text-indigo-400 font-medium mt-0.5">
                        {tpl.code} {tpl.fields ? `• ${tpl.fields.length} trường` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-4 font-mono font-bold text-slate-300">{tpl.version}</td>
                    <td className="px-4 py-4 text-slate-400">{tpl.updated}</td>
                    <td className="px-4 py-4 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          tpl.status === 'Đang áp dụng'
                            ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                            : tpl.status === 'Bản nháp'
                            ? 'bg-amber-950 text-amber-300 border-amber-800'
                            : 'bg-slate-700 text-slate-300 border-slate-600'
                        }`}
                      >
                        {tpl.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => setEditingTemplate({ ...tpl, fields: tpl.fields ? [...tpl.fields] : [] })}
                        className="rounded-xl border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
                      >
                        Cấu hình
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Modal Tạo mẫu bệnh án mới */}
          {isCreateTemplateOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
              <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-indigo-400" />
                    <h4 className="text-base font-bold text-white">Tạo Mẫu Bệnh Án Suy Tim Mới</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCreateTemplateOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <form onSubmit={handleCreateMedicalTemplate} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">Mã mẫu *</label>
                      <input
                        type="text"
                        required
                        value={tplCode}
                        onChange={(e) => setTplCode(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">Phiên bản *</label>
                      <input
                        type="text"
                        required
                        value={tplVersion}
                        onChange={(e) => setTplVersion(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">Trạng thái</label>
                      <select
                        value={tplStatus}
                        onChange={(e) => setTplStatus(e.target.value as 'Đang áp dụng' | 'Bản nháp')}
                        className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                      >
                        <option value="Đang áp dụng">Đang áp dụng (Hiện cho Bác sĩ)</option>
                        <option value="Bản nháp">Bản nháp</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Tên biểu mẫu bệnh án *</label>
                    <input
                      type="text"
                      required
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="VD: Mẫu Đánh Giá Suy Tim Cao Tuổi & Frailty - BV Hữu Nghị"
                      className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Đối tượng áp dụng</label>
                    <input
                      type="text"
                      value={tplTargetGroup}
                      onChange={(e) => setTplTargetGroup(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-300 mb-1.5">
                      Liên kết động cơ AI-CDSS
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(['Diagnosis', 'Lab/Test', 'Treatment', 'MedSafety'] as const).map((m) => {
                        const active = tplAiModels.includes(m);
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => toggleTemplateAiModel(m)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                              active
                                ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                                : 'bg-slate-800 border-slate-700 text-slate-400'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}
                            {m}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-amber-300 font-semibold">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Thêm nhanh trường chuẩn suy tim người cao tuổi</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_FIELD_SUGGESTIONS.map((p) => (
                        <button
                          key={p.keyName}
                          type="button"
                          onClick={() => addPresetFieldToNewTemplate(p)}
                          className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
                        >
                          + {p.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800">
                      <input
                        type="text"
                        value={customFieldLabel}
                        onChange={(e) => setCustomFieldLabel(e.target.value)}
                        placeholder="Tên trường (VD: Kali máu)"
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                      />
                      <input
                        type="text"
                        value={customFieldKey}
                        onChange={(e) => setCustomFieldKey(e.target.value)}
                        placeholder="Biến snake_case"
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-mono text-white"
                      />
                      <input
                        type="text"
                        value={customFieldUnit}
                        onChange={(e) => setCustomFieldUnit(e.target.value)}
                        placeholder="Đơn vị"
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomFieldToNewTemplate}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                      >
                        + Thêm trường
                      </button>
                    </div>

                    <div className="space-y-1.5 pt-2">
                      {tplFields.map((f, idx) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-1.5 border border-slate-800"
                        >
                          <div>
                            <span className="font-semibold text-white">
                              {idx + 1}. {f.label}
                            </span>
                            <span className="ml-2 font-mono text-[10px] text-indigo-400">
                              [{f.keyName}]
                            </span>
                            {f.unit && (
                              <span className="ml-2 text-[10px] text-slate-400">({f.unit})</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setTplFields((prev) => prev.filter((item) => item.id !== f.id))}
                            className="text-rose-400 hover:text-rose-300 text-[11px] cursor-pointer"
                          >
                            Xóa
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setIsCreateTemplateOpen(false)}
                      className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-indigo-600 px-5 py-2 font-bold text-white hover:bg-indigo-500 cursor-pointer"
                    >
                      Lưu & Xuất bản mẫu
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Modal Cấu hình mẫu */}
          {editingTemplate && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
              <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4 text-xs">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h4 className="text-base font-bold text-white">
                    Cấu hình mẫu: {editingTemplate.code}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Tên biểu mẫu</label>
                  <input
                    type="text"
                    value={editingTemplate.name}
                    onChange={(e) =>
                      setEditingTemplate({ ...editingTemplate, name: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Phiên bản</label>
                    <input
                      type="text"
                      value={editingTemplate.version}
                      onChange={(e) =>
                        setEditingTemplate({ ...editingTemplate, version: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Trạng thái áp dụng</label>
                    <select
                      value={editingTemplate.status}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          status: e.target.value as MedicalTemplate['status'],
                        })
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white"
                    >
                      <option value="Đang áp dụng">Đang áp dụng</option>
                      <option value="Bản nháp">Bản nháp</option>
                      <option value="Lưu trữ">Lưu trữ</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(null)}
                    className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Đóng
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTemplateConfig}
                    className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 cursor-pointer"
                  >
                    Lưu thay đổi
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 4: NHẬT KÝ KIỂM TOÁN / AUDIT LOGS (6.4) ================= */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-700 bg-slate-800 p-4 shadow-sm flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">Nhật Ký Kiểm Toán Y Tế (Audit Logs)</h3>
              <p className="text-xs text-slate-400">Lưu vết 100% các thao tác quan trọng nhằm đảm bảo tính pháp lý và an toàn thông tin.</p>
            </div>

            <div className="flex items-center space-x-2">
              <Filter className="h-4 w-4 text-slate-400" />
              <select
                value={logSeverityFilter}
                onChange={(e) => setLogSeverityFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 focus:outline-none cursor-pointer"
              >
                <option value="ALL">Mọi mức độ cảnh báo</option>
                <option value="INFO">INFO (Thông tin)</option>
                <option value="WARN">WARN (Cảnh báo chỉnh sửa)</option>
                <option value="CRITICAL">CRITICAL (Khẩn cấp)</option>
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-700 bg-slate-800 shadow-sm">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-900/60 text-xs font-bold uppercase text-slate-400 border-b border-slate-700">
                <tr>
                  <th className="px-4 py-3.5">Thời Gian & IP</th>
                  <th className="px-4 py-3.5">Người Thực Hiện</th>
                  <th className="px-4 py-3.5">Hành Động</th>
                  <th className="px-6 py-3.5">Mô Tả Chi Tiết Thao Tác</th>
                  <th className="px-4 py-3.5 text-center">Mức Độ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700 text-xs">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-slate-400">
                      Chưa có nhật ký hoạt động nào được ghi nhận.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-700/50 transition-colors">
                      <td className="px-4 py-3.5 font-mono">
                        <div className="font-bold text-white">{log.timestamp}</div>
                        <div className="text-[10px] text-slate-500">{log.ipAddress}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-bold text-white">{log.actorName}</div>
                        <span className="text-[10px] text-indigo-400 font-bold">{log.actorRole}</span>
                      </td>
                      <td className="px-4 py-3.5 font-mono font-bold text-slate-300">
                        {log.actionType}
                      </td>
                      <td className="px-6 py-3.5 text-slate-200 font-medium max-w-md">
                        {log.description}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            log.severity === 'CRITICAL'
                              ? 'bg-rose-950 text-rose-400 border border-rose-800 animate-pulse'
                              : log.severity === 'WARN'
                              ? 'bg-amber-950 text-amber-300 border border-amber-800'
                              : 'bg-blue-950 text-blue-300 border border-blue-800'
                          }`}
                        >
                          {log.severity}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 5: SAO LƯU / BACKUP HỆ THỐNG (6.5) ================= */}
      {activeTab === 'backup' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-700 bg-slate-800 p-6 shadow-sm space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">Quản Lý Sao Lưu & Phục Hồi Dữ Liệu (Backup & Restore)</h3>
              <p className="text-xs text-slate-400 mt-0.5">Cơ chế backup tự động định kỳ cơ sở dữ liệu bệnh án suy tim và lịch sử AI-CDSS tại Bệnh viện Hữu Nghị.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-2">
                <span className="text-xs text-slate-400 font-bold uppercase">Trạng thái tự động</span>
                <div className="text-base font-bold text-emerald-400 flex items-center">
                  <Check className="w-5 h-5 mr-1.5" /> Đang hoạt động (Cron Job)
                </div>
                <p className="text-[11px] text-slate-500">Lịch trình: Tự động backup toàn bộ DB lúc 02:00 AM hàng ngày.</p>
              </div>

              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-2">
                <span className="text-xs text-slate-400 font-bold uppercase">Dung lượng bản backup</span>
                <div className="text-base font-bold text-white">4.8 GB / 50 GB Storage</div>
                <p className="text-[11px] text-slate-500">Lưu trữ an toàn trên Cloud Server mã hóa AES-256.</p>
              </div>

              <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4 flex flex-col justify-between">
                <span className="text-xs text-slate-400 font-bold uppercase">Thao tác thủ công</span>
                <button
                  type="button"
                  onClick={handleCreateBackupNow}
                  disabled={isCreatingBackup}
                  className="mt-2 inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="mr-1.5 h-4 w-4" />
                  <span>{isCreatingBackup ? 'Đang tạo bản Backup...' : 'Tạo bản Backup Ngay'}</span>
                </button>
              </div>
            </div>

            <div className="border-t border-slate-700 pt-4 mt-4">
              <h4 className="text-xs font-bold text-slate-300 uppercase mb-3">
                Lịch sử các bản Backup gần đây ({backupHistory.length})
              </h4>
              <div className="space-y-2">
                {backupHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-300"
                  >
                    <div>
                      <span className="font-bold text-white">{item.fileName}</span>
                      <span className="block text-[10px] text-slate-500">{item.createdAtText}</span>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">
                      {item.status} ({item.sizeText})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}