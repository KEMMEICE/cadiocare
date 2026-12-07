export interface AppointmentItem {
  id: string;
  patientCode: string;
  patientName: string;
  date: string;
  timeSlot: string;
  doctorName: string;
  reason: string;
  status: 'Chờ xác nhận' | 'Đã xác nhận' | 'Hoàn tất' | 'Đã hủy';
  createdAt?: string;
}

export interface PatientVitalSubmission {
  id: string;
  patientCode: string;
  patientName: string;
  recordedAt: string;
  weightKg: number;
  systolicBp: number;
  diastolicBp: number;
  heartRate: number;
  edemaLevel: number;
  symptoms: string[];
  alertType: 'NONE' | 'YELLOW_BP_HIGH' | 'RED_FLUID_OVERLOAD' | 'RED_SOS';
  alertMessage?: string;
}

export interface SharedAlertItem {
  id: string;
  patient_code: string;
  patient_name: string;
  assigned_doctor?: string;
  recorded_at: string;
  alert_type:
    | 'YELLOW_BP_HIGH'
    | 'RED_FLUID_OVERLOAD'
    | 'RED_SOS'
    | 'APPOINTMENT_REQUEST'
    | 'MEDICATION_CONFIRMED';
  severity: 'RED' | 'YELLOW';
  status: 'PENDING' | 'ACKNOWLEDGED' | 'RESOLVED';
  summary: string;
  symptoms: string[];
  alert_message?: string;
  appointment_id?: string;
  medication_name?: string;
  medication_schedule?: string;
  handled_by_doctor?: string;
  handled_at?: string;
  doctor_note?: string;
}

export interface PatientNotificationItem {
  id: string;
  patientCode: string;
  category: 'NHẮC LỊCH' | 'NHẮC THUỐC' | 'CẢNH BÁO' | 'PHẢN HỒI BÁC SĨ';
  title: string;
  detail?: string;
  doctorName?: string;
  createdAt: string;
  read: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: 'PATIENT' | 'DOCTOR' | 'ADMIN' | 'NURSE' | 'STAFF' | 'SYSTEM';
  bpcCode: string;
  action: string;
  detail: string;
}

export interface HeartFailurePatientRecord {
  id: string;
  patientCode: string;
  fullName: string;
  username?: string;
  age?: number;
  gender?: 'Nam' | 'Nữ';
  cccd?: string;
  hfType?: 'HFrEF' | 'HFmrEF' | 'HFpEF';
  lvef?: string;
  nyha?: string;
  visitStatus?: 'Đang khám' | 'Chờ khám' | 'Đã hoàn tất' | 'Chưa đặt lịch';
  department?: string;
  assignedDoctor?: string;
  latestVitals?: {
    recordedAt: string;
    weightKg: number;
    systolicBp: number;
    diastolicBp: number;
    heartRate: number;
    edemaLevel: number;
    symptoms: string[];
    alertType: PatientVitalSubmission['alertType'];
    alertMessage?: string;
  };
  alertSeverity?: 'NONE' | 'YELLOW' | 'RED';
  alertBadgeText?: string;
  updatedAt: string;
}

export const STORAGE_KEYS = {
  APPOINTMENTS: 'cadiocare_5_1_appointments',
  VITALS: 'cadiocare_5_1_vitals',
  ALERTS: 'cadiocare_shared_alerts',
  PUBLISHED_RESULTS: 'cadiocare_5_2_published_results',
  CARE_PLAN: 'cadiocare_5_3_care_plan',
  NOTIFICATIONS: 'cadiocare_5_4_notifications',
  AUDIT_LOGS: 'cadiocare_audit_logs',
  PATIENTS: 'cadiocare_heart_failure_patients',
};

const MAX_AUDIT_LOGS = 300;
const MAX_VITALS_RECORDS = 200;
const DEFAULT_DOCTOR_NAME = 'BS.CKII Nguyễn Văn An';

function normalizeStr(val?: string): string {
  return String(val || '').trim().toLowerCase();
}

export function matchesDoctorIdentifier(
  candidateDoctor?: string,
  doctorIdentifiers: Array<string | undefined> = []
): boolean {
  const doc = normalizeStr(candidateDoctor);
  if (!doc) return false;
  const targets = doctorIdentifiers.map(normalizeStr).filter(Boolean);
  if (targets.length === 0) return false;
  return targets.some((t) => doc === t || doc.includes(t) || t.includes(doc));
}

function safeParseArray<T>(key: string, fallback: T[] = []): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (err) {
    console.error(`Lỗi đọc JSON từ localStorage [${key}]:`, err);
    return fallback;
  }
}

function safeWriteJSON(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error(`Lỗi ghi localStorage [${key}]:`, err);
    return false;
  }
}

export function notifyStorageUpdated() {
  try {
    window.dispatchEvent(new Event('cadiocare-storage-updated'));
  } catch (err) {
    console.error('Lỗi phát sự kiện cập nhật storage:', err);
  }
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) {
  const current = safeParseArray<AuditLogEntry>(STORAGE_KEYS.AUDIT_LOGS, []);
  const newItem: AuditLogEntry = {
    id: `AUD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toLocaleString('vi-VN'),
    ...entry,
  };
  const next = [newItem, ...current].slice(0, MAX_AUDIT_LOGS);
  if (safeWriteJSON(STORAGE_KEYS.AUDIT_LOGS, next)) {
    notifyStorageUpdated();
  }
}

function getPatientDoctorStorageKey(patientCode: string): string {
  return `cadiocare_patient_doctor_${patientCode.trim().toUpperCase()}`;
}

export function getAssignedDoctorForPatient(patientCode?: string): string {
  const cleanCode = (patientCode || '').trim().toUpperCase();
  if (!cleanCode) return DEFAULT_DOCTOR_NAME;

  try {
    const direct = localStorage.getItem(getPatientDoctorStorageKey(cleanCode));
    if (direct && direct.trim()) {
      return direct.trim();
    }
  } catch {}

  const storedPatients = safeParseArray<HeartFailurePatientRecord>(STORAGE_KEYS.PATIENTS, []);
  const matched = storedPatients.find(
    (p) => String(p.patientCode || '').trim().toUpperCase() === cleanCode
  );
  if (matched?.assignedDoctor && matched.assignedDoctor.trim()) {
    return matched.assignedDoctor.trim();
  }

  return DEFAULT_DOCTOR_NAME;
}

export function setAssignedDoctorForPatient(
  patientCode: string,
  doctorName: string,
  actorLabel = 'Quản trị viên (Admin)'
) {
  const cleanCode = (patientCode || '').trim().toUpperCase();
  const cleanDoctor = (doctorName || '').trim() || DEFAULT_DOCTOR_NAME;
  if (!cleanCode) return;

  try {
    localStorage.setItem(getPatientDoctorStorageKey(cleanCode), cleanDoctor);
  } catch (err) {
    console.error('Lỗi lưu bác sĩ phụ trách bệnh nhân:', err);
  }

  upsertPatientFromPortal({
    patientCode: cleanCode,
    assignedDoctor: cleanDoctor,
  });

  const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const updatedAlerts = currentAlerts.map((item) => {
    if (
      String(item.patient_code || '').trim().toUpperCase() === cleanCode &&
      item.status === 'PENDING'
    ) {
      return {
        ...item,
        assigned_doctor: cleanDoctor,
      };
    }
    return item;
  });
  safeWriteJSON(STORAGE_KEYS.ALERTS, updatedAlerts);

  appendAuditLog({
    actor: actorLabel,
    role: 'ADMIN',
    bpcCode: 'ADMIN',
    action: 'Phân công bác sĩ theo dõi & khám cho bệnh nhân',
    detail: `${cleanCode} • Bác sĩ phụ trách: ${cleanDoctor}`,
  });

  notifyStorageUpdated();
}

export function getAlertsForDoctor(
  doctorName?: string,
  extraIdentifiers: Array<string | undefined> = []
): SharedAlertItem[] {
  const all = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const identifiers = [doctorName, ...extraIdentifiers].filter(
    (v): v is string => Boolean(v && v.trim())
  );
  if (identifiers.length === 0) return all;

  return all.filter((item) => {
    const doc = item.assigned_doctor || getAssignedDoctorForPatient(item.patient_code);
    return matchesDoctorIdentifier(doc, identifiers);
  });
}

export function getStoredPatients(): HeartFailurePatientRecord[] {
  return safeParseArray<HeartFailurePatientRecord>(STORAGE_KEYS.PATIENTS, []);
}

export function saveStoredPatients(patients: HeartFailurePatientRecord[]): boolean {
  const ok = safeWriteJSON(STORAGE_KEYS.PATIENTS, patients);
  if (ok) {
    notifyStorageUpdated();
  }
  return ok;
}

/**
 * Tạo mới hoặc cập nhật hồ sơ bệnh nhân suy tim theo patientCode riêng biệt
 * để xuất hiện và cập nhật trực tiếp trên bảng của Bác sĩ.
 */
export function upsertPatientFromPortal(payload: {
  patientCode: string;
  patientName?: string;
  username?: string;
  assignedDoctor?: string;
  vitals?: {
    recordedAt: string;
    weightKg: number;
    systolicBp: number;
    diastolicBp: number;
    heartRate: number;
    edemaLevel: number;
    symptoms: string[];
    alertType: PatientVitalSubmission['alertType'];
    alertMessage?: string;
  };
  visitStatus?: HeartFailurePatientRecord['visitStatus'];
}): HeartFailurePatientRecord {
  const cleanCode =
    (payload.patientCode || '').trim().toUpperCase() ||
    `BN-2026-${Math.floor(1000 + Math.random() * 9000)}`;
  const cleanUsername = (payload.username || '').trim();
  const cleanName =
    (payload.patientName || '').trim() || cleanUsername || `Bệnh nhân ${cleanCode}`;

  const currentPatients = safeParseArray<HeartFailurePatientRecord>(STORAGE_KEYS.PATIENTS, []);
  const idx = currentPatients.findIndex(
    (p) => String(p.patientCode || '').trim().toUpperCase() === cleanCode
  );

  let savedDoctorOverride: string | undefined;
  try {
    const rawDoc = localStorage.getItem(getPatientDoctorStorageKey(cleanCode));
    if (rawDoc && rawDoc.trim()) savedDoctorOverride = rawDoc.trim();
  } catch {}

  const nowStr = new Date().toLocaleString('vi-VN');
  const alertType = payload.vitals?.alertType || 'NONE';
  const alertSeverity: HeartFailurePatientRecord['alertSeverity'] =
    alertType === 'NONE' ? 'NONE' : alertType.startsWith('RED') ? 'RED' : 'YELLOW';

  const alertBadgeText =
    alertType === 'NONE'
      ? undefined
      : payload.vitals?.alertMessage ||
        (alertSeverity === 'RED' ? 'Cảnh báo nguy cơ cao' : 'Cảnh báo theo dõi');

  if (idx >= 0) {
    const existing = currentPatients[idx];
    const resolvedDoctor =
      payload.assignedDoctor ||
      savedDoctorOverride ||
      existing.assignedDoctor ||
      DEFAULT_DOCTOR_NAME;

    const updatedRecord: HeartFailurePatientRecord = {
      ...existing,
      patientCode: cleanCode,
      fullName:
        existing.fullName && existing.fullName !== existing.patientCode
          ? existing.fullName
          : cleanName,
      username: cleanUsername || existing.username,
      assignedDoctor: resolvedDoctor,
      latestVitals: payload.vitals || existing.latestVitals,
      visitStatus: payload.visitStatus || existing.visitStatus || 'Chờ khám',
      alertSeverity: payload.vitals ? alertSeverity : existing.alertSeverity || 'NONE',
      alertBadgeText: payload.vitals ? alertBadgeText : existing.alertBadgeText,
      updatedAt: nowStr,
    };
    const next = [...currentPatients];
    next[idx] = updatedRecord;
    safeWriteJSON(STORAGE_KEYS.PATIENTS, next);
    notifyStorageUpdated();
    return updatedRecord;
  }

  const resolvedNewDoctor =
    payload.assignedDoctor || savedDoctorOverride || DEFAULT_DOCTOR_NAME;

  const createdRecord: HeartFailurePatientRecord = {
    id: `PT-${cleanCode}-${Date.now()}`,
    patientCode: cleanCode,
    fullName: cleanName,
    username: cleanUsername || cleanName,
    age: 58,
    gender: 'Nam',
    cccd: 'Đang cập nhật',
    hfType: 'HFrEF',
    lvef: '35%',
    nyha: 'NYHA II',
    visitStatus: payload.visitStatus || 'Chờ khám',
    department: 'Khoa Tim mạch Ngoại trú',
    assignedDoctor: resolvedNewDoctor,
    latestVitals: payload.vitals,
    alertSeverity,
    alertBadgeText,
    updatedAt: nowStr,
  };

  safeWriteJSON(STORAGE_KEYS.PATIENTS, [createdRecord, ...currentPatients]);
  notifyStorageUpdated();
  return createdRecord;
}

/**
 * Bệnh nhân đặt lịch khám (5.1) -> lưu vào danh sách lịch hẹn, cập nhật hồ sơ bệnh nhân, đẩy thông báo sang phía Bác sĩ và ghi Audit Log
 */
export function pushAppointmentToDoctorStorage(
  appointment: AppointmentItem,
  actorLabel: string
) {
  const createdAt = appointment.createdAt || new Date().toLocaleString('vi-VN');
  const resolvedDoctor =
    appointment.doctorName || getAssignedDoctorForPatient(appointment.patientCode);
  const apptWithTime: AppointmentItem = {
    ...appointment,
    doctorName: resolvedDoctor,
    createdAt,
  };

  const currentAppts = safeParseArray<AppointmentItem>(STORAGE_KEYS.APPOINTMENTS, []);
  const apptIndex = currentAppts.findIndex((a) => a.id === apptWithTime.id);
  const nextAppts =
    apptIndex >= 0
      ? currentAppts.map((a, idx) => (idx === apptIndex ? apptWithTime : a))
      : [apptWithTime, ...currentAppts];
  safeWriteJSON(STORAGE_KEYS.APPOINTMENTS, nextAppts);

  upsertPatientFromPortal({
    patientCode: apptWithTime.patientCode,
    patientName: apptWithTime.patientName,
    username: actorLabel,
    assignedDoctor: resolvedDoctor,
    visitStatus: 'Chờ khám',
  });

  const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const alertId = `APT-ALT-${apptWithTime.id}`;
  const appointmentAlert: SharedAlertItem = {
    id: alertId,
    patient_code: apptWithTime.patientCode,
    patient_name: apptWithTime.patientName,
    assigned_doctor: resolvedDoctor,
    recorded_at: createdAt,
    alert_type: 'APPOINTMENT_REQUEST',
    severity: 'YELLOW',
    status: 'PENDING',
    appointment_id: apptWithTime.id,
    summary: `Đặt lịch khám ${apptWithTime.date} (${apptWithTime.timeSlot}) • ${apptWithTime.doctorName}`,
    symptoms: [apptWithTime.reason],
    alert_message: `Yêu cầu lịch khám mới: Ngày ${apptWithTime.date} lúc ${apptWithTime.timeSlot} — Lý do: ${apptWithTime.reason}`,
  };

  const filteredAlerts = currentAlerts.filter(
    (item) => item.id !== alertId && item.appointment_id !== apptWithTime.id
  );
  safeWriteJSON(STORAGE_KEYS.ALERTS, [appointmentAlert, ...filteredAlerts]);

  appendAuditLog({
    actor: actorLabel,
    role: 'PATIENT',
    bpcCode: '5.1',
    action: 'Đặt lịch khám ngoại trú & gửi tới Bác sĩ',
    detail: `${apptWithTime.patientCode} • Ngày ${apptWithTime.date} (${apptWithTime.timeSlot}) • Bác sĩ: ${apptWithTime.doctorName} • Lý do: ${apptWithTime.reason}`,
  });

  notifyStorageUpdated();
}

export function getAppointmentsForPatient(patientCode?: string): AppointmentItem[] {
  const all = safeParseArray<AppointmentItem>(STORAGE_KEYS.APPOINTMENTS, []);
  if (!patientCode) return all;
  const normalized = patientCode.trim().toLowerCase();
  return all.filter((a) => String(a.patientCode || '').trim().toLowerCase() === normalized);
}

/**
 * Gửi thông báo từ Bác sĩ / Hệ thống tới đúng bệnh nhân (lọc theo patientCode ở Cổng Bệnh nhân)
 */
export function pushDoctorNotificationToPatient(payload: {
  patientCode: string;
  category: PatientNotificationItem['category'];
  title: string;
  detail?: string;
  doctorName?: string;
}) {
  const current = safeParseArray<PatientNotificationItem>(
    STORAGE_KEYS.NOTIFICATIONS,
    DEFAULT_PATIENT_NOTIFICATIONS
  );
  const newNotif: PatientNotificationItem = {
    id: `NTF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    patientCode: payload.patientCode.trim(),
    category: payload.category,
    title: payload.title,
    detail: payload.detail,
    doctorName: payload.doctorName,
    createdAt: new Date().toLocaleString('vi-VN'),
    read: false,
  };
  safeWriteJSON(STORAGE_KEYS.NOTIFICATIONS, [newNotif, ...current]);
  notifyStorageUpdated();
}

const DEFAULT_PATIENT_NOTIFICATIONS: PatientNotificationItem[] = [
  {
    id: 'NTF-INIT-1',
    patientCode: 'BN-2026-0891',
    category: 'NHẮC LỊCH',
    title: 'Lịch tái khám sắp tới: 05/12/2026 (08:30 - 09:00)',
    detail: 'Khoa Tim mạch – Bệnh viện Hữu Nghị',
    createdAt: new Date().toLocaleString('vi-VN'),
    read: false,
  },
  {
    id: 'NTF-INIT-2',
    patientCode: 'BN-2026-0891',
    category: 'NHẮC THUỐC',
    title: 'Đừng quên uống thuốc buổi sáng và ghi nhận cân nặng hôm nay',
    detail: 'Cân trước ăn sáng, báo ngay nếu tăng cân nhanh hoặc khó thở tăng.',
    createdAt: new Date().toLocaleString('vi-VN'),
    read: false,
  },
];

/**
 * Lấy danh sách thông báo của riêng một bệnh nhân (kèm khởi tạo mặc định nếu lần đầu)
 */
export function getNotificationsForPatient(patientCode: string): PatientNotificationItem[] {
  const cleanCode = (patientCode || 'BN-2026-0891').trim();
  const raw = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);

  if (!raw) {
    safeWriteJSON(STORAGE_KEYS.NOTIFICATIONS, DEFAULT_PATIENT_NOTIFICATIONS);
    return DEFAULT_PATIENT_NOTIFICATIONS.filter(
      (n) => n.patientCode.toLowerCase() === cleanCode.toLowerCase()
    );
  }

  const parsed = safeParseArray<PatientNotificationItem>(STORAGE_KEYS.NOTIFICATIONS, []);
  const matched = parsed.filter(
    (n) => !n.patientCode || n.patientCode.trim().toLowerCase() === cleanCode.toLowerCase()
  );

  if (matched.length === 0) {
    const defaultsForPatient = DEFAULT_PATIENT_NOTIFICATIONS.map((item, idx) => ({
      ...item,
      id: `${item.id}-${cleanCode}-${idx}`,
      patientCode: cleanCode,
    }));
    safeWriteJSON(STORAGE_KEYS.NOTIFICATIONS, [...defaultsForPatient, ...parsed]);
    return defaultsForPatient;
  }

  return matched;
}

/**
 * Đánh dấu đã đọc 1 thông báo của bệnh nhân & ghi Audit Log 5.4
 */
export function markNotificationReadInStorage(
  notificationId: string,
  actorLabel: string,
  title: string
): PatientNotificationItem[] {
  const current = safeParseArray<PatientNotificationItem>(STORAGE_KEYS.NOTIFICATIONS, []);
  const updatedAll = current.map((n) => (n.id === notificationId ? { ...n, read: true } : n));
  safeWriteJSON(STORAGE_KEYS.NOTIFICATIONS, updatedAll);

  appendAuditLog({
    actor: actorLabel,
    role: 'PATIENT',
    bpcCode: '5.4',
    action: 'Xem & xác nhận thông báo/nhắc nhở',
    detail: title,
  });

  notifyStorageUpdated();
  return updatedAll;
}

export function pushVitalAndAlertToStorage(
  submission: PatientVitalSubmission,
  actorLabel: string
) {
  const assignedDoctor = getAssignedDoctorForPatient(submission.patientCode);

  const currentVitals = safeParseArray<PatientVitalSubmission>(STORAGE_KEYS.VITALS, []);
  const nextVitals = [submission, ...currentVitals].slice(0, MAX_VITALS_RECORDS);
  safeWriteJSON(STORAGE_KEYS.VITALS, nextVitals);

  upsertPatientFromPortal({
    patientCode: submission.patientCode,
    patientName: submission.patientName,
    username: actorLabel,
    assignedDoctor,
    vitals: {
      recordedAt: submission.recordedAt,
      weightKg: submission.weightKg,
      systolicBp: submission.systolicBp,
      diastolicBp: submission.diastolicBp,
      heartRate: submission.heartRate,
      edemaLevel: submission.edemaLevel,
      symptoms: submission.symptoms,
      alertType: submission.alertType,
      alertMessage: submission.alertMessage,
    },
    visitStatus: 'Chờ khám',
  });

  if (submission.alertType !== 'NONE') {
    const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
    const newAlert: SharedAlertItem = {
      id: `ALT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      patient_code: submission.patientCode,
      patient_name: submission.patientName,
      assigned_doctor: assignedDoctor,
      recorded_at: submission.recordedAt,
      alert_type: submission.alertType,
      severity: submission.alertType.startsWith('RED') ? 'RED' : 'YELLOW',
      status: 'PENDING',
      summary: `${submission.weightKg} kg • HA ${submission.systolicBp}/${submission.diastolicBp} mmHg • Mạch ${submission.heartRate} bpm • BS: ${assignedDoctor}`,
      symptoms: submission.symptoms,
      alert_message: submission.alertMessage,
    };
    safeWriteJSON(STORAGE_KEYS.ALERTS, [newAlert, ...currentAlerts]);
  }

  appendAuditLog({
    actor: actorLabel,
    role: 'PATIENT',
    bpcCode: '5.1',
    action: 'Gửi chỉ số theo dõi & triệu chứng ngoại trú',
    detail: `${submission.patientCode} • BS phụ trách: ${assignedDoctor} • Cân nặng: ${submission.weightKg} kg, HA: ${submission.systolicBp}/${submission.diastolicBp} mmHg, Mạch: ${submission.heartRate} bpm${
      submission.alertMessage ? ` [${submission.alertMessage}]` : ''
    }`,
  });

  notifyStorageUpdated();
}

export function getVitalsForPatient(patientCode?: string): PatientVitalSubmission[] {
  const all = safeParseArray<PatientVitalSubmission>(STORAGE_KEYS.VITALS, []);
  if (!patientCode) return all;
  const normalized = patientCode.trim().toLowerCase();
  return all.filter((v) => String(v.patientCode || '').trim().toLowerCase() === normalized);
}

/**
 * Bệnh nhân bấm "Xác nhận uống thuốc" ở tab 5.3 -> đẩy ngay vào hàng đợi/thông báo phía Bác sĩ & ghi Audit Log
 */
export function pushMedicationConfirmationToDoctorStorage(
  payload: {
    patientCode: string;
    patientName: string;
    medicationName: string;
    schedule?: string;
    recordedAt?: string;
  },
  actorLabel: string
) {
  const confirmedAt = payload.recordedAt || new Date().toLocaleString('vi-VN');
  const assignedDoctor = getAssignedDoctorForPatient(payload.patientCode);
  const medScheduleText = payload.schedule ? ` (${payload.schedule})` : '';
  const summaryText = `Xác nhận uống thuốc: ${payload.medicationName}${medScheduleText}`;

  const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const medAlert: SharedAlertItem = {
    id: `MED-CNF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    patient_code: payload.patientCode.trim(),
    patient_name: payload.patientName.trim(),
    assigned_doctor: assignedDoctor,
    recorded_at: confirmedAt,
    alert_type: 'MEDICATION_CONFIRMED',
    severity: 'YELLOW',
    status: 'PENDING',
    medication_name: payload.medicationName,
    medication_schedule: payload.schedule,
    summary: summaryText,
    symptoms: [summaryText],
    alert_message: `Bệnh nhân ${payload.patientName} (${payload.patientCode}) xác nhận đã uống ${payload.medicationName}${medScheduleText} lúc ${confirmedAt}.`,
  };

  safeWriteJSON(STORAGE_KEYS.ALERTS, [medAlert, ...currentAlerts]);

  appendAuditLog({
    actor: actorLabel,
    role: 'PATIENT',
    bpcCode: '5.3',
    action: 'Xác nhận uống thuốc theo đơn',
    detail: `${payload.patientCode} • ${payload.medicationName}${medScheduleText} • Lúc ${confirmedAt}`,
  });

  notifyStorageUpdated();
  return medAlert;
}

/**
 * Bác sĩ bấm "Đã nhận/Xử lý" cảnh báo/xác nhận hoặc xác nhận lịch khám -> cập nhật trạng thái, ghi Audit Log VÀ gửi thông báo phản hồi cho Bệnh nhân
 */
export function acknowledgeAlertInStorage(
  alertId: string,
  doctorName: string,
  doctorNote?: string
) {
  const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const handledAt = new Date().toLocaleString('vi-VN');
  let targetAlert: SharedAlertItem | undefined;

  const updated = currentAlerts.map((item) => {
    if (item.id === alertId) {
      const resolvedDoctor =
        doctorName || item.assigned_doctor || getAssignedDoctorForPatient(item.patient_code);
      targetAlert = {
        ...item,
        status: 'ACKNOWLEDGED',
        handled_by_doctor: resolvedDoctor,
        handled_at: handledAt,
        doctor_note: doctorNote,
      };
      return targetAlert;
    }
    return item;
  });

  safeWriteJSON(STORAGE_KEYS.ALERTS, updated);

  if (targetAlert) {
    const actorDoctor =
      targetAlert.handled_by_doctor ||
      doctorName ||
      getAssignedDoctorForPatient(targetAlert.patient_code);

    if (targetAlert.alert_type === 'APPOINTMENT_REQUEST' && targetAlert.appointment_id) {
      const currentAppts = safeParseArray<AppointmentItem>(STORAGE_KEYS.APPOINTMENTS, []);
      const updatedAppts = currentAppts.map((apt) =>
        apt.id === targetAlert!.appointment_id ? { ...apt, status: 'Đã xác nhận' as const } : apt
      );
      safeWriteJSON(STORAGE_KEYS.APPOINTMENTS, updatedAppts);
    }

    const isAppointment = targetAlert.alert_type === 'APPOINTMENT_REQUEST';
    const isMedication = targetAlert.alert_type === 'MEDICATION_CONFIRMED';

    appendAuditLog({
      actor: actorDoctor,
      role: 'DOCTOR',
      bpcCode: isAppointment ? '1.2 / 5.1' : isMedication ? '5.3' : '3.5 / 4.1',
      action: isAppointment
        ? 'Xác nhận lịch khám của bệnh nhân'
        : isMedication
        ? 'Ghi nhận xác nhận uống thuốc của bệnh nhân'
        : 'Tiếp nhận & xác nhận cảnh báo bệnh nhân',
      detail: `${targetAlert.patient_code} (${targetAlert.patient_name}) • ${targetAlert.summary}${
        doctorNote ? ` • Dặn dò: ${doctorNote}` : ''
      }`,
    });

    pushDoctorNotificationToPatient({
      patientCode: targetAlert.patient_code,
      category: isAppointment
        ? 'NHẮC LỊCH'
        : isMedication
        ? 'NHẮC THUỐC'
        : 'PHẢN HỒI BÁC SĨ',
      title: isAppointment
        ? `${actorDoctor} đã xác nhận lịch khám (${targetAlert.summary})`
        : isMedication
        ? `${actorDoctor} đã ghi nhận việc bạn uống thuốc (${targetAlert.summary})`
        : `${actorDoctor} đã tiếp nhận chỉ số & cảnh báo (${targetAlert.summary})`,
      detail:
        doctorNote ||
        (isAppointment
          ? 'Lịch khám của bạn đã được xác nhận. Vui lòng đến đúng giờ và mang theo sổ theo dõi.'
          : isMedication
          ? 'Bác sĩ đã ghi nhận lịch uống thuốc của bạn. Hãy duy trì đúng liều và giờ theo hướng dẫn.'
          : 'Bác sĩ đã ghi nhận chỉ số bạn gửi. Vui lòng tiếp tục theo dõi cân nặng, huyết áp và liên hệ cơ sở y tế nếu triệu chứng nặng thêm.'),
      doctorName: actorDoctor,
    });
  }

  notifyStorageUpdated();
}