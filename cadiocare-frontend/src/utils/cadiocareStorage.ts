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

export const STORAGE_KEYS = {
  APPOINTMENTS: 'cadiocare_5_1_appointments',
  VITALS: 'cadiocare_5_1_vitals',
  ALERTS: 'cadiocare_shared_alerts',
  PUBLISHED_RESULTS: 'cadiocare_5_2_published_results',
  CARE_PLAN: 'cadiocare_5_3_care_plan',
  NOTIFICATIONS: 'cadiocare_5_4_notifications',
  AUDIT_LOGS: 'cadiocare_audit_logs',
};

const MAX_AUDIT_LOGS = 300;
const MAX_VITALS_RECORDS = 200;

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

/**
 * Bệnh nhân đặt lịch khám (5.1) -> lưu vào danh sách lịch hẹn, đẩy thông báo sang phía Bác sĩ và ghi Audit Log
 */
export function pushAppointmentToDoctorStorage(
  appointment: AppointmentItem,
  actorLabel: string
) {
  const createdAt = appointment.createdAt || new Date().toLocaleString('vi-VN');
  const apptWithTime: AppointmentItem = {
    ...appointment,
    createdAt,
  };

  // 1. Lưu danh sách lịch hẹn chung (5.1)
  const currentAppts = safeParseArray<AppointmentItem>(STORAGE_KEYS.APPOINTMENTS, []);
  const apptIndex = currentAppts.findIndex((a) => a.id === apptWithTime.id);
  const nextAppts =
    apptIndex >= 0
      ? currentAppts.map((a, idx) => (idx === apptIndex ? apptWithTime : a))
      : [apptWithTime, ...currentAppts];
  safeWriteJSON(STORAGE_KEYS.APPOINTMENTS, nextAppts);

  // 2. Tạo thông báo/yêu cầu lịch khám gửi sang hàng đợi Bác sĩ (cadiocare_shared_alerts)
  const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const alertId = `APT-ALT-${apptWithTime.id}`;
  const appointmentAlert: SharedAlertItem = {
    id: alertId,
    patient_code: apptWithTime.patientCode,
    patient_name: apptWithTime.patientName,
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

  // 3. Ghi Nhật ký hoạt động (5.1)
  appendAuditLog({
    actor: actorLabel,
    role: 'PATIENT',
    bpcCode: '5.1',
    action: 'Đặt lịch khám ngoại trú & gửi tới Bác sĩ',
    detail: `${apptWithTime.patientCode} • Ngày ${apptWithTime.date} (${apptWithTime.timeSlot}) • Lý do: ${apptWithTime.reason}`,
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
  // 1. Lưu lịch sử sinh hiệu (BPC 5.1)
  const currentVitals = safeParseArray<PatientVitalSubmission>(STORAGE_KEYS.VITALS, []);
  const nextVitals = [submission, ...currentVitals].slice(0, MAX_VITALS_RECORDS);
  safeWriteJSON(STORAGE_KEYS.VITALS, nextVitals);

  // 2. Nếu có cảnh báo -> đẩy vào kho cảnh báo chung cho Bác sĩ
  if (submission.alertType !== 'NONE') {
    const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
    const newAlert: SharedAlertItem = {
      id: `ALT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      patient_code: submission.patientCode,
      patient_name: submission.patientName,
      recorded_at: submission.recordedAt,
      alert_type: submission.alertType,
      severity: submission.alertType.startsWith('RED') ? 'RED' : 'YELLOW',
      status: 'PENDING',
      summary: `${submission.weightKg} kg • HA ${submission.systolicBp}/${submission.diastolicBp} mmHg • Mạch ${submission.heartRate} bpm`,
      symptoms: submission.symptoms,
      alert_message: submission.alertMessage,
    };
    safeWriteJSON(STORAGE_KEYS.ALERTS, [newAlert, ...currentAlerts]);
  }

  // 3. Ghi vào Nhật ký hoạt động
  appendAuditLog({
    actor: actorLabel,
    role: 'PATIENT',
    bpcCode: '5.1',
    action: 'Gửi chỉ số theo dõi & triệu chứng ngoại trú',
    detail: `${submission.patientCode} • Cân nặng: ${submission.weightKg} kg, HA: ${submission.systolicBp}/${submission.diastolicBp} mmHg, Mạch: ${submission.heartRate} bpm${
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
  const medScheduleText = payload.schedule ? ` (${payload.schedule})` : '';
  const summaryText = `Xác nhận uống thuốc: ${payload.medicationName}${medScheduleText}`;

  const currentAlerts = safeParseArray<SharedAlertItem>(STORAGE_KEYS.ALERTS, []);
  const medAlert: SharedAlertItem = {
    id: `MED-CNF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    patient_code: payload.patientCode.trim(),
    patient_name: payload.patientName.trim(),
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
      targetAlert = {
        ...item,
        status: 'ACKNOWLEDGED',
        handled_by_doctor: doctorName,
        handled_at: handledAt,
        doctor_note: doctorNote,
      };
      return targetAlert;
    }
    return item;
  });

  safeWriteJSON(STORAGE_KEYS.ALERTS, updated);

  if (targetAlert) {
    // Nếu cảnh báo này là yêu cầu đặt lịch khám -> cập nhật luôn trạng thái lịch hẹn thành "Đã xác nhận"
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
      actor: doctorName,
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

    // Đẩy thông báo ngược lại cho Bệnh nhân (Tab 5.4)
    pushDoctorNotificationToPatient({
      patientCode: targetAlert.patient_code,
      category: isAppointment
        ? 'NHẮC LỊCH'
        : isMedication
        ? 'NHẮC THUỐC'
        : 'PHẢN HỒI BÁC SĨ',
      title: isAppointment
        ? `${doctorName} đã xác nhận lịch khám (${targetAlert.summary})`
        : isMedication
        ? `${doctorName} đã ghi nhận việc bạn uống thuốc (${targetAlert.summary})`
        : `${doctorName} đã tiếp nhận chỉ số & cảnh báo (${targetAlert.summary})`,
      detail:
        doctorNote ||
        (isAppointment
          ? 'Lịch khám của bạn đã được xác nhận. Vui lòng đến đúng giờ và mang theo sổ theo dõi.'
          : isMedication
          ? 'Bác sĩ đã ghi nhận lịch uống thuốc của bạn. Hãy duy trì đúng liều và giờ theo hướng dẫn.'
          : 'Bác sĩ đã ghi nhận chỉ số bạn gửi. Vui lòng tiếp tục theo dõi cân nặng, huyết áp và liên hệ cơ sở y tế nếu triệu chứng nặng thêm.'),
      doctorName,
    });
  }

  notifyStorageUpdated();
}