import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Search,
  UserPlus,
  X,
  Stethoscope,
  Calendar,
  Clock,
} from 'lucide-react';
import {
  AppointmentItem,
  appendAuditLog,
  getAssignedDoctorForPatient,
  getStoredPatients,
  HeartFailurePatientRecord,
  notifyStorageUpdated,
  PatientVitalSubmission,
  pushDoctorNotificationToPatient,
  saveStoredPatients,
  STORAGE_KEYS,
} from '../utils/cadiocareStorage';

const API_BASE_URL = 'https://cadiocare-2.onrender.com';

// --- ĐỊNH NGHĨA KIỂU DỮ LIỆU ---
export type HeartFailureType = 'HFrEF' | 'HFmrEF' | 'HFpEF';
export type NYHALevel = 'I' | 'II' | 'III' | 'IV';
export type VisitStatus = 'Chờ khám' | 'Đang khám' | 'Đã hoàn tất' | 'Cấp cứu';

export interface PatientRecord {
  id: string;
  patientCode: string;
  fullName: string;
  age: number;
  gender: 'Nam' | 'Nữ';
  cccd: string;
  hfType: HeartFailureType;
  lvefValue: number; // %
  nyha: NYHALevel;
  status: VisitStatus;
  doctorInCharge: string;
  doctorUsername?: string;
  lastUpdated: string;
  appointmentTime?: string;
  appointments?: AppointmentItem[];
  latestVitals?: string;
}

interface CurrentDoctorContext {
  username: string;
  fullName: string;
  staffCode: string;
  role: string;
}

const CURRENT_USER_STORAGE_KEY = 'cadiocare_current_user';

function getCurrentDoctorContext(): CurrentDoctorContext {
  try {
    const rawSession = sessionStorage.getItem(CURRENT_USER_STORAGE_KEY);
    const rawLocal = localStorage.getItem(CURRENT_USER_STORAGE_KEY);
    const parsed = rawSession ? JSON.parse(rawSession) : rawLocal ? JSON.parse(rawLocal) : null;

    const username = String(
      parsed?.username ||
        sessionStorage.getItem('username') ||
        localStorage.getItem('username') ||
        ''
    ).trim();
    const fullName = String(
      parsed?.fullName ||
        parsed?.full_name ||
        sessionStorage.getItem('full_name') ||
        localStorage.getItem('full_name') ||
        username ||
        'Bác sĩ điều trị'
    ).trim();
    const staffCode = String(
      parsed?.staffCode ||
        parsed?.employeeCode ||
        parsed?.doctorCode ||
        sessionStorage.getItem('doctor_code') ||
        localStorage.getItem('doctor_code') ||
        ''
    ).trim();
    const role = String(
      parsed?.role ||
        sessionStorage.getItem('user_role') ||
        localStorage.getItem('user_role') ||
        'DOCTOR'
    )
      .trim()
      .toUpperCase();

    return {
      username,
      fullName: fullName || 'Bác sĩ điều trị',
      staffCode,
      role,
    };
  } catch {
    const fallbackUser = String(
      sessionStorage.getItem('username') || localStorage.getItem('username') || ''
    ).trim();
    return {
      username: fallbackUser,
      fullName: fallbackUser || 'Bác sĩ điều trị',
      staffCode: '',
      role: String(
        sessionStorage.getItem('user_role') || localStorage.getItem('user_role') || 'DOCTOR'
      ).toUpperCase(),
    };
  }
}

function normalizeText(val?: string): string {
  return String(val || '').trim().toLowerCase();
}

function isPatientAssignedToDoctor(
  patient: PatientRecord,
  doctor: CurrentDoctorContext
): boolean {
  if (doctor.role === 'ADMIN') return true;

  const docUser = normalizeText(doctor.username);
  const docName = normalizeText(doctor.fullName);
  const docCode = normalizeText(doctor.staffCode);
  const pDocUser = normalizeText(patient.doctorUsername);
  const pDocName = normalizeText(patient.doctorInCharge);

  if (docUser && pDocUser && pDocUser === docUser) return true;
  if (docUser && pDocName && (pDocName === docUser || pDocName.includes(docUser))) return true;
  if (docName && pDocName && (pDocName === docName || pDocName.includes(docName))) return true;
  if (docName && pDocUser && pDocUser === docName) return true;
  if (docCode && pDocName && pDocName.includes(docCode)) return true;

  return false;
}

function normalizeBackendAppointment(raw: any): AppointmentItem {
  const rawStatus = String(raw?.status || 'Chờ xác nhận').trim();
  const normalizedStatus: AppointmentItem['status'] =
    rawStatus === 'Đã xác nhận' || rawStatus === 'Đã hủy'
      ? rawStatus
      : 'Chờ xác nhận';

  return {
    id: String(raw?.id ?? `apt-${Date.now()}`),
    patientCode: String(raw?.patientCode || raw?.patient_code || '')
      .trim()
      .toUpperCase(),
    patientName: String(raw?.patientName || raw?.patient_name || '').trim(),
    doctorName: String(
      raw?.doctorName ||
        raw?.doctor_name ||
        raw?.doctorUsername ||
        raw?.doctor_username ||
        raw?.assignedDoctor ||
        'Bác sĩ điều trị'
    ).trim(),
    date: String(raw?.appointmentDate || raw?.appointment_date || raw?.date || '').trim(),
    timeSlot: String(raw?.timeSlot || raw?.time_slot || '').trim(),
    reason: String(
      raw?.reason || 'Tái khám đánh giá triệu chứng & đơn thuốc'
    ).trim(),
    status: normalizedStatus,
  };
}

function normalizeBackendPatient(raw: any): PatientRecord {
  const codeUpper = String(raw?.patientCode || raw?.patient_code || '')
    .trim()
    .toUpperCase();
  const nyhaRaw = String(raw?.nyha || 'II').replace(/^NYHA\s*/i, '').trim();
  const normalizedNyha: NYHALevel =
    nyhaRaw === 'I' || nyhaRaw === 'II' || nyhaRaw === 'III' || nyhaRaw === 'IV'
      ? nyhaRaw
      : 'II';

  const statusRaw = String(raw?.status || raw?.visitStatus || 'Chờ khám').trim();
  const normalizedStatus: VisitStatus =
    statusRaw === 'Đang khám' ||
    statusRaw === 'Đã hoàn tất' ||
    statusRaw === 'Cấp cứu'
      ? statusRaw
      : 'Chờ khám';

  const hfRaw = String(raw?.hfType || raw?.hf_type || 'HFrEF').trim();
  const normalizedHf: HeartFailureType =
    hfRaw === 'HFmrEF' || hfRaw === 'HFpEF' ? hfRaw : 'HFrEF';

  const lvefNum =
    Number(raw?.lvefValue ?? raw?.lvef_value) ||
    parseInt(String(raw?.lvef || '35').replace('%', ''), 10) ||
    35;

  const explicitDoctor = String(
    raw?.doctorInCharge ||
      raw?.assignedDoctor ||
      raw?.doctorUsername ||
      raw?.doctor_username ||
      ''
  ).trim();

  return {
    id: String(raw?.id ?? `p-${codeUpper}`),
    patientCode: codeUpper,
    fullName: String(raw?.fullName || raw?.full_name || codeUpper).trim(),
    age: Number(raw?.age) || 60,
    gender: raw?.gender === 'Nữ' ? 'Nữ' : 'Nam',
    cccd: String(raw?.cccd || 'Đang cập nhật').trim(),
    hfType: normalizedHf,
    lvefValue: lvefNum,
    nyha: normalizedNyha,
    status: normalizedStatus,
    doctorInCharge: explicitDoctor || getAssignedDoctorForPatient(codeUpper),
    doctorUsername:
      String(raw?.doctorUsername || raw?.doctor_username || '').trim() || undefined,
    lastUpdated: String(raw?.updatedAt || raw?.updated_at || 'Vừa cập nhật').trim(),
    appointmentTime: 'Chưa đặt lịch',
    appointments: [],
  };
}

function mapStoredRecordToPatientRecord(rec: HeartFailurePatientRecord): PatientRecord {
  const codeUpper = rec.patientCode.toUpperCase();
  const nyhaRaw = String(rec.nyha || 'II').replace(/^NYHA\s*/i, '').trim();
  const normalizedNyha: NYHALevel =
    nyhaRaw === 'I' || nyhaRaw === 'II' || nyhaRaw === 'III' || nyhaRaw === 'IV'
      ? nyhaRaw
      : 'II';

  const normalizedVisitStatus: VisitStatus =
    rec.visitStatus === 'Đang khám' || rec.visitStatus === 'Đã hoàn tất'
      ? rec.visitStatus
      : 'Chờ khám';

  const vitalsText = rec.latestVitals
    ? `Cân nặng: ${rec.latestVitals.weightKg} kg, HA: ${rec.latestVitals.systolicBp}/${rec.latestVitals.diastolicBp} mmHg | ${
        rec.latestVitals.symptoms && rec.latestVitals.symptoms.length > 0
          ? rec.latestVitals.symptoms.join(', ')
          : `Phù mức ${rec.latestVitals.edemaLevel}/5`
      }`
    : undefined;

  const rawRec = rec as HeartFailurePatientRecord & { assignedDoctorUsername?: string };

  return {
    id: rec.id,
    patientCode: codeUpper,
    fullName: rec.fullName || rec.username || codeUpper,
    age: rec.age || 58,
    gender: rec.gender === 'Nữ' ? 'Nữ' : 'Nam',
    cccd: rec.cccd || 'Đang cập nhật',
    hfType: rec.hfType || 'HFrEF',
    lvefValue: parseInt(String(rec.lvef || '35').replace('%', ''), 10) || 35,
    nyha: normalizedNyha,
    status: normalizedVisitStatus,
    doctorInCharge: rec.assignedDoctor || getAssignedDoctorForPatient(codeUpper),
    doctorUsername: rawRec.assignedDoctorUsername,
    lastUpdated: rec.updatedAt || 'Vừa cập nhật',
    appointmentTime: 'Chưa đặt lịch',
    appointments: [],
    latestVitals: vitalsText,
  };
}

interface Props {
  onOpenDoctorDashboard: (patientCode: string) => void;
}

export default function PatientRecordManagement({ onOpenDoctorDashboard }: Props) {
  const [currentDoctor, setCurrentDoctor] = useState<CurrentDoctorContext>(() =>
    getCurrentDoctorContext()
  );
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [onlyMyPatients, setOnlyMyPatients] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [appointmentFilterOnly, setAppointmentFilterOnly] = useState<boolean>(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newAge, setNewAge] = useState('');
  const [newGender, setNewGender] = useState<'Nam' | 'Nữ'>('Nam');
  const [newCccd, setNewCccd] = useState('');
  const [newHfType, setNewHfType] = useState<HeartFailureType>('HFrEF');
  const [newLvef, setNewLvef] = useState('');
  const [newNyha, setNewNyha] = useState<NYHALevel>('II');

  const syncSharedPatientData = useCallback(async () => {
    try {
      const doctor = getCurrentDoctorContext();
      setCurrentDoctor((prevDoctor) => {
        const changed =
          normalizeText(prevDoctor.username) !== normalizeText(doctor.username) ||
          normalizeText(prevDoctor.fullName) !== normalizeText(doctor.fullName);
        if (changed) {
          setPatients([]);
        }
        return doctor;
      });

      const latestVitalsByCode = new Map<string, PatientVitalSubmission>();
      const sharedVitalsRaw = localStorage.getItem(STORAGE_KEYS.VITALS);
      if (sharedVitalsRaw) {
        const sharedVitals: PatientVitalSubmission[] = JSON.parse(sharedVitalsRaw);
        if (Array.isArray(sharedVitals)) {
          sharedVitals.forEach((item) => {
            const codeKey = String(item.patientCode || '').trim().toUpperCase();
            if (codeKey && !latestVitalsByCode.has(codeKey)) {
              latestVitalsByCode.set(codeKey, item);
            }
          });
        }
      }

      const apptsByCode = new Map<string, AppointmentItem[]>();
      const seenApptKeys = new Map<string, Set<string>>();

      const addAppointmentToMap = (apt: AppointmentItem) => {
        const codeKey = String(apt.patientCode || '').trim().toUpperCase();
        if (!codeKey) return;
        const dedupKey = `${codeKey}|${apt.date}|${apt.timeSlot}|${apt.reason}`;
        const existingSet = seenApptKeys.get(codeKey) || new Set<string>();
        if (existingSet.has(dedupKey)) return;
        existingSet.add(dedupKey);
        seenApptKeys.set(codeKey, existingSet);

        const existingList = apptsByCode.get(codeKey) || [];
        existingList.push(apt);
        apptsByCode.set(codeKey, existingList);
      };

      // 1. Lấy hồ sơ bệnh nhân theo đúng tài khoản bác sĩ từ Backend
      let backendPatients: PatientRecord[] = [];
      try {
        const patientsQuery =
          doctor.role !== 'ADMIN' && doctor.username
            ? `?doctor_username=${encodeURIComponent(doctor.username)}`
            : '';
        const patientsRes = await fetch(`${API_BASE_URL}/api/patients${patientsQuery}`);
        if (patientsRes.ok) {
          const pData = await patientsRes.json();
          const rawPatients = Array.isArray(pData?.patients)
            ? pData.patients
            : Array.isArray(pData?.data)
            ? pData.data
            : [];
          backendPatients = rawPatients
            .map(normalizeBackendPatient)
            .filter((item: PatientRecord) => Boolean(item.patientCode));
        }
      } catch (pErr) {
        console.warn('Không thể tải hồ sơ bệnh nhân từ backend:', pErr);
      }

      // 2. Lấy lịch hẹn theo đúng tài khoản bác sĩ từ Backend
      let loadedBackendAppts = false;
      try {
        const query =
          doctor.role !== 'ADMIN' && doctor.username
            ? `?doctor_username=${encodeURIComponent(doctor.username)}`
            : '';
        const res = await fetch(`${API_BASE_URL}/api/appointments${query}`);
        if (res.ok) {
          const data = await res.json();
          const backendList = Array.isArray(data?.appointments)
            ? data.appointments
            : Array.isArray(data?.data)
            ? data.data
            : [];
          const normalizedBackendAppts = backendList.map(normalizeBackendAppointment);
          normalizedBackendAppts.forEach(addAppointmentToMap);
          if (doctor.role === 'ADMIN' || !doctor.username) {
            localStorage.setItem(
              STORAGE_KEYS.APPOINTMENTS,
              JSON.stringify(normalizedBackendAppts)
            );
          }
          loadedBackendAppts = true;
        }
      } catch (apiErr) {
        console.warn('Không thể tải lịch hẹn từ backend, dùng dữ liệu local:', apiErr);
      }

      // 3. Lịch hẹn từ localStorage (chỉ lấy lịch hẹn thuộc bác sĩ hiện tại nếu không phải ADMIN)
      const sharedApptsRaw = localStorage.getItem(STORAGE_KEYS.APPOINTMENTS);
      if (!loadedBackendAppts && sharedApptsRaw) {
        const sharedAppts: AppointmentItem[] = JSON.parse(sharedApptsRaw);
        if (Array.isArray(sharedAppts)) {
          sharedAppts
            .map(normalizeBackendAppointment)
            .filter((apt) => {
              if (doctor.role === 'ADMIN') return true;
              const docUser = normalizeText(doctor.username);
              const docName = normalizeText(doctor.fullName);
              const aptDoc = normalizeText(apt.doctorName);
              return (
                (docUser && (aptDoc === docUser || aptDoc.includes(docUser))) ||
                (docName && (aptDoc === docName || aptDoc.includes(docName)))
              );
            })
            .forEach(addAppointmentToMap);
        }
      }

      const storedPortalPatients = getStoredPatients()
        .map(mapStoredRecordToPatientRecord)
        .filter((p) => isPatientAssignedToDoctor(p, doctor));

      setPatients((prev) => {
        const baseMap = new Map<string, PatientRecord>();
        const validPrev = prev.filter((p) => isPatientAssignedToDoctor(p, doctor));

        // Không tự động đổ DEFAULT_SEED_PATIENTS cho bác sĩ mới
        [...backendPatients, ...storedPortalPatients, ...validPrev].forEach((p) => {
          const codeKey = String(p.patientCode || '').trim().toUpperCase();
          if (!codeKey) return;
          const assignedDoc =
            p.doctorInCharge || doctor.fullName || getAssignedDoctorForPatient(codeKey);

          if (!baseMap.has(codeKey)) {
            baseMap.set(codeKey, {
              ...p,
              patientCode: codeKey,
              doctorInCharge: assignedDoc,
            });
          } else {
            const existing = baseMap.get(codeKey)!;
            baseMap.set(codeKey, {
              ...existing,
              fullName:
                p.fullName && p.fullName !== codeKey ? p.fullName : existing.fullName,
              doctorInCharge: p.doctorInCharge || existing.doctorInCharge,
              doctorUsername: p.doctorUsername || existing.doctorUsername,
              latestVitals: p.latestVitals || existing.latestVitals,
              lastUpdated: p.lastUpdated || existing.lastUpdated,
            });
          }
        });

        apptsByCode.forEach((apptList, codeKey) => {
          if (!baseMap.has(codeKey)) {
            const firstAppt = apptList[0];
            baseMap.set(codeKey, {
              id: `p-apt-${codeKey}`,
              patientCode: codeKey,
              fullName: firstAppt?.patientName || `Bệnh nhân ${codeKey}`,
              age: 60,
              gender: 'Nam',
              cccd: 'Đang cập nhật',
              hfType: 'HFrEF',
              lvefValue: 35,
              nyha: 'II',
              status: 'Chờ khám',
              doctorInCharge:
                doctor.fullName ||
                firstAppt?.doctorName ||
                getAssignedDoctorForPatient(codeKey),
              doctorUsername: doctor.username,
              lastUpdated: 'Vừa đồng bộ lịch hẹn',
              appointmentTime: 'Chưa đặt lịch',
              appointments: apptList,
            });
          }
        });

        return Array.from(baseMap.values()).map((p) => {
          const codeKey = p.patientCode.toUpperCase();
          const matchedVital = latestVitalsByCode.get(codeKey);
          const matchedAppts = apptsByCode.get(codeKey);

          let nextVitals = p.latestVitals;
          let nextLastUpdated = p.lastUpdated;
          let nextAppointmentTime = p.appointmentTime;
          let nextFullName = p.fullName;
          const nextDoctor =
            p.doctorInCharge || doctor.fullName || getAssignedDoctorForPatient(codeKey);

          if (matchedVital) {
            if (
              matchedVital.patientName &&
              matchedVital.patientName.trim() &&
              (nextFullName === codeKey || nextFullName === 'Bệnh nhân')
            ) {
              nextFullName = matchedVital.patientName.trim();
            }
            const symptomText =
              matchedVital.symptoms && matchedVital.symptoms.length > 0
                ? matchedVital.symptoms.join(', ')
                : `Phù mức ${matchedVital.edemaLevel}/5`;
            nextLastUpdated = matchedVital.recordedAt;
            nextVitals = `Cân nặng: ${matchedVital.weightKg} kg, HA: ${matchedVital.systolicBp}/${matchedVital.diastolicBp} mmHg | ${symptomText}`;
          } else if (!sharedVitalsRaw) {
            nextVitals = undefined;
          }

          if (matchedAppts && matchedAppts.length > 0) {
            const latestAppt = matchedAppts[0];
            const pendingCount = matchedAppts.filter(
              (a) => a.status === 'Chờ xác nhận'
            ).length;
            nextAppointmentTime = `${latestAppt.date} • ${latestAppt.timeSlot} (${latestAppt.status})${
              pendingCount > 0 ? ` • ${pendingCount} chờ xác nhận` : ''
            }`;
          } else if (loadedBackendAppts || sharedApptsRaw) {
            nextAppointmentTime = 'Chưa đặt lịch';
          }

          return {
            ...p,
            fullName: nextFullName,
            doctorInCharge: nextDoctor,
            lastUpdated: nextLastUpdated,
            latestVitals: nextVitals,
            appointmentTime: nextAppointmentTime,
            appointments: matchedAppts || p.appointments || [],
          };
        });
      });
    } catch (err) {
      console.error('Lỗi đồng bộ dữ liệu bệnh nhân:', err);
    }
  }, []);

  useEffect(() => {
    syncSharedPatientData();
    window.addEventListener('cadiocare-storage-updated', syncSharedPatientData);
    window.addEventListener('storage', syncSharedPatientData);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', syncSharedPatientData);
      window.removeEventListener('storage', syncSharedPatientData);
    };
  }, [syncSharedPatientData]);

  const handleConfirmSingleAppointment = async (
    patientCode: string,
    appointmentId: string
  ) => {
    try {
      const codeUpper = String(patientCode || '').trim().toUpperCase();
      const rawAppts = localStorage.getItem(STORAGE_KEYS.APPOINTMENTS);
      const apptList: AppointmentItem[] = rawAppts ? JSON.parse(rawAppts) : [];
      let confirmedAppt: AppointmentItem | undefined = apptList.find(
        (apt) =>
          String(apt.id) === String(appointmentId) &&
          String(apt.patientCode || '').trim().toUpperCase() === codeUpper
      );

      if (/^\d+$/.test(String(appointmentId).trim())) {
        try {
          const res = await fetch(
            `${API_BASE_URL}/api/appointments/${encodeURIComponent(
              String(appointmentId).trim()
            )}/confirm`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
            }
          );
          if (res.ok) {
            const data = await res.json();
            const serverAppt = data?.appointment || data?.data;
            if (serverAppt) {
              confirmedAppt = normalizeBackendAppointment(serverAppt);
            }
          }
        } catch (apiErr) {
          console.warn('Không thể gọi API xác nhận lịch hẹn:', apiErr);
        }
      }

      if (!confirmedAppt) return;
      const finalizedAppt: AppointmentItem = {
        ...confirmedAppt,
        status: 'Đã xác nhận',
      };

      const updatedAppts = apptList.map((apt) =>
        String(apt.id) === String(appointmentId) &&
        String(apt.patientCode || '').trim().toUpperCase() === codeUpper
          ? finalizedAppt
          : apt
      );

      const doctorLabel =
        currentDoctor.fullName ||
        finalizedAppt.doctorName ||
        getAssignedDoctorForPatient(codeUpper);

      localStorage.setItem(STORAGE_KEYS.APPOINTMENTS, JSON.stringify(updatedAppts));

      appendAuditLog({
        actor: doctorLabel,
        role: 'DOCTOR',
        bpcCode: '1.2 / 5.1',
        action: 'Xác nhận lịch khám của bệnh nhân',
        detail: `${finalizedAppt.patientCode} • Ngày ${finalizedAppt.date} (${finalizedAppt.timeSlot})`,
      });

      pushDoctorNotificationToPatient({
        patientCode: finalizedAppt.patientCode,
        category: 'NHẮC LỊCH',
        title: `${doctorLabel} đã xác nhận lịch khám ${finalizedAppt.date} (${finalizedAppt.timeSlot})`,
        detail: `Lý do: ${finalizedAppt.reason}. Vui lòng đến đúng giờ khám.`,
        doctorName: doctorLabel,
      });

      notifyStorageUpdated();
      await syncSharedPatientData();
    } catch (err) {
      console.error('Lỗi xác nhận lịch hẹn:', err);
    }
  };

  const filteredPatients = patients.filter((p) => {
    const matchDoctor =
      !onlyMyPatients ||
      currentDoctor.role === 'ADMIN' ||
      isPatientAssignedToDoctor(p, currentDoctor);

    const matchSearch =
      p.patientCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.cccd.includes(searchTerm);
    const matchStatus = statusFilter === 'ALL' || p.status === statusFilter;
    const hasPendingOrTodayInList =
      p.appointments &&
      p.appointments.some(
        (a) => a.status === 'Chờ xác nhận' || a.status === 'Đã xác nhận'
      );
    const matchAppointment =
      !appointmentFilterOnly ||
      Boolean(hasPendingOrTodayInList) ||
      Boolean(
        p.appointmentTime &&
          (p.appointmentTime.includes('Lịch hẹn hôm nay') ||
            p.appointmentTime.includes('Chờ xác nhận') ||
            p.appointmentTime.includes('Đã xác nhận'))
      );
    return matchDoctor && matchSearch && matchStatus && matchAppointment;
  });

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFullName || !newAge || !newCccd) {
      alert('Vui lòng điền đầy đủ thông tin bắt buộc!');
      return;
    }

    const activeDoctor = getCurrentDoctorContext();
    const generatedCode = `BN-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const assignedDoc =
      activeDoctor.fullName || activeDoctor.username || 'Bác sĩ điều trị';

    let newRecord: PatientRecord = {
      id: `p-${Date.now()}`,
      patientCode: generatedCode,
      fullName: newFullName,
      age: parseInt(newAge, 10),
      gender: newGender,
      cccd: newCccd,
      hfType: newHfType,
      lvefValue: parseInt(newLvef, 10) || 50,
      nyha: newNyha,
      status: 'Chờ khám',
      doctorInCharge: assignedDoc,
      doctorUsername: activeDoctor.username,
      lastUpdated: 'Vừa tạo',
      appointmentTime: 'Chưa đặt lịch',
      appointments: [],
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/patients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientCode: newRecord.patientCode,
          fullName: newRecord.fullName,
          age: newRecord.age,
          gender: newRecord.gender,
          cccd: newRecord.cccd,
          hfType: newRecord.hfType,
          lvefValue: newRecord.lvefValue,
          nyha: newRecord.nyha,
          status: newRecord.status,
          doctorInCharge: newRecord.doctorInCharge,
          doctorUsername: newRecord.doctorUsername,
          updatedAt: newRecord.lastUpdated,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const saved = data?.patient || data?.data;
        if (saved) {
          newRecord = {
            ...normalizeBackendPatient(saved),
            doctorInCharge: saved?.doctorInCharge || saved?.assignedDoctor || assignedDoc,
            doctorUsername: saved?.doctorUsername || saved?.doctor_username || activeDoctor.username,
            appointmentTime: newRecord.appointmentTime,
            appointments: [],
          };
        }
      }
    } catch (apiErr) {
      console.warn('Không thể lưu hồ sơ bệnh nhân lên backend:', apiErr);
    }

    const existingAll = getStoredPatients();
    const nextAllStored: Array<
      HeartFailurePatientRecord & { assignedDoctorUsername?: string }
    > = [
      {
        id: newRecord.id,
        patientCode: newRecord.patientCode,
        fullName: newRecord.fullName,
        age: newRecord.age,
        gender: newRecord.gender,
        cccd: newRecord.cccd,
        hfType: newRecord.hfType,
        lvef: `${newRecord.lvefValue}%`,
        nyha: `NYHA ${newRecord.nyha}`,
        visitStatus: 'Chờ khám',
        assignedDoctor: newRecord.doctorInCharge,
        assignedDoctorUsername: newRecord.doctorUsername,
        updatedAt: newRecord.lastUpdated,
      },
      ...existingAll,
    ];

    saveStoredPatients(nextAllStored);
    setPatients((prev) => [newRecord, ...prev]);

    appendAuditLog({
      actor: assignedDoc,
      role: 'DOCTOR',
      bpcCode: '1.1',
      action: 'Tạo hồ sơ bệnh án mới',
      detail: `${newRecord.patientCode} - ${newRecord.fullName} (${newRecord.hfType}, LVEF ${newRecord.lvefValue}%, NYHA ${newRecord.nyha})`,
    });

    notifyStorageUpdated();
    setIsModalOpen(false);
    setNewFullName('');
    setNewAge('');
    setNewCccd('');
    setNewLvef('');
  };

  return (
    <div className="space-y-6 font-sans text-slate-800 antialiased">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100 text-blue-700 font-bold text-xs">
              01
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Quản lý Hồ sơ Bệnh án & Lượt Khám
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Tra cứu thông tin hành chính, theo dõi chỉ số phân loại suy tim và mở lượt khám lâm sàng tại Bệnh viện Hữu Nghị.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 transition-colors cursor-pointer"
        >
          <UserPlus className="mr-2 h-4 w-4" />
          + Tạo hồ sơ bệnh án mới
        </button>
      </div>

      {/* THANH TÌM KIẾM VÀ BỘ LỌC */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
          <div className="relative w-full md:w-96">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm kiếm theo Mã BN, Họ tên hoặc CCCD..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-4 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <button
              type="button"
              onClick={() => setOnlyMyPatients((prev) => !prev)}
              className={`inline-flex items-center space-x-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer border ${
                onlyMyPatients
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>{onlyMyPatients ? 'Bệnh nhân của tôi' : 'Tất cả hồ sơ'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAppointmentFilterOnly(!appointmentFilterOnly)}
              className={`inline-flex items-center space-x-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer border ${
                appointmentFilterOnly
                  ? 'bg-purple-600 text-white border-purple-600 shadow-md'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>Lịch hẹn hôm nay (1.2)</span>
            </button>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Tất cả trạng thái khám</option>
              <option value="Chờ khám">Chờ khám</option>
              <option value="Đang khám">Đang khám</option>
              <option value="Đã hoàn tất">Đã hoàn tất</option>
            </select>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Users className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-800">
              Danh sách bệnh nhân suy tim ({filteredPatients.length} hồ sơ)
            </h2>
          </div>
          <span className="text-xs text-slate-500 font-medium">
            BS: {currentDoctor.fullName} • Khoa Tim mạch Can thiệp
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-100/70 text-xs font-bold uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-6 py-3.5">Mã BN & Họ Tên</th>
                <th className="px-4 py-3.5">Tuổi / Giới</th>
                <th
                  className="px-4 py-3.5"
                  title="HFrEF: Suy tim phân suất tống máu giảm (≤40%) | HFpEF: Suy tim phân suất tống máu bảo tồn (≥50%)"
                >
                  Phân loại Suy tim <span className="text-[10px] text-blue-600 lowercase">(?)</span>
                </th>
                <th
                  className="px-4 py-3.5"
                  title="Phân suất tống máu thất trái (LVEF Bình thường: 50-70%)"
                >
                  Chỉ số LVEF <span className="text-[10px] text-blue-600 lowercase">(?)</span>
                </th>
                <th
                  className="px-4 py-3.5"
                  title="Phân độ triệu chứng suy tim theo Hiệp hội Tim mạch New York (NYHA I đến IV)"
                >
                  Phân độ NYHA <span className="text-[10px] text-blue-600 lowercase">(?)</span>
                </th>
                <th className="px-4 py-3.5">Khung giờ hẹn (1.2)</th>
                <th className="px-4 py-3.5 text-center">Trạng thái khám</th>
                <th className="px-6 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredPatients.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Tài khoản {currentDoctor.fullName} hiện chưa có hồ sơ bệnh nhân nào được phân công. Hãy bấm <strong>+ Tạo hồ sơ bệnh án mới</strong> hoặc chuyển sang <strong>Tất cả hồ sơ</strong>.
                  </td>
                </tr>
              ) : (
                filteredPatients.map((patient) => (
                  <tr key={patient.id} className="hover:bg-slate-50/80 transition-colors align-top">
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-900 text-sm">{patient.fullName}</div>
                      <div className="font-mono text-blue-600 font-semibold mt-0.5">
                        {patient.patientCode}
                      </div>
                      <div className="text-[10px] text-slate-400">CCCD: {patient.cccd}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        BS phụ trách: <strong>{patient.doctorInCharge}</strong>
                      </div>
                      {patient.latestVitals && (
                        <div className="mt-1.5 inline-flex items-center px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold shadow-sm animate-pulse">
                          🚨 Sinh hiệu mới: {patient.latestVitals}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 font-medium text-slate-700">
                      {patient.age} tuổi • {patient.gender}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold ${
                          patient.hfType === 'HFrEF'
                            ? 'bg-rose-100 text-rose-700 border border-rose-200'
                            : patient.hfType === 'HFpEF'
                            ? 'bg-blue-100 text-blue-700 border border-blue-200'
                            : 'bg-amber-100 text-amber-700 border border-amber-200'
                        }`}
                        title={`Kiểu hình suy tim: ${patient.hfType}`}
                      >
                        {patient.hfType}
                      </span>
                    </td>
                    <td className="px-4 py-4 font-mono font-bold text-slate-800">
                      <span
                        className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200"
                        title="Chỉ số phân suất tống máu thất trái (LVEF)"
                      >
                        {patient.lvefValue}%
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className="font-bold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200"
                        title={`Phân độ suy tim NYHA ${patient.nyha}`}
                      >
                        NYHA {patient.nyha}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-slate-600 font-medium min-w-[240px]">
                      {patient.appointments && patient.appointments.length > 0 ? (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                          {patient.appointments.map((apt) => (
                            <div
                              key={apt.id}
                              className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-[11px] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                                  <Clock className="w-3 h-3 text-purple-600 flex-shrink-0" />
                                  <span>
                                    {apt.date} • {apt.timeSlot}
                                  </span>
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                                    apt.status === 'Đã xác nhận'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : apt.status === 'Chờ xác nhận'
                                      ? 'bg-amber-100 text-amber-700'
                                      : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {apt.status}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">{apt.reason}</div>
                              {apt.status === 'Chờ xác nhận' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmSingleAppointment(patient.patientCode, apt.id)
                                  }
                                  className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                                >
                                  ✓ Xác nhận lịch này
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center space-x-1">
                          <Clock className="w-3 h-3 text-purple-600 flex-shrink-0" />
                          <span className="text-[11px]">
                            {patient.appointmentTime || 'Chưa đặt lịch'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          patient.status === 'Đang khám'
                            ? 'bg-purple-100 text-purple-700 animate-pulse'
                            : patient.status === 'Chờ khám'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {patient.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => onOpenDoctorDashboard(patient.patientCode)}
                        className="inline-flex items-center rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 transition-colors cursor-pointer"
                      >
                        <Stethoscope className="mr-1 h-3.5 w-3.5" />
                        <span>Mở lượt khám</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center space-x-2">
                <UserPlus className="h-5 w-5 text-blue-600" />
                <h3 className="text-base font-bold text-slate-900">Tạo Hồ Sơ Bệnh Án Mới</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePatient} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Họ và Tên Bệnh Nhân <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="VD: Nguyễn Văn A"
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-sm font-semibold focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Tuổi <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    value={newAge}
                    onChange={(e) => setNewAge(e.target.value)}
                    placeholder="70"
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Giới tính</label>
                  <select
                    value={newGender}
                    onChange={(e) => setNewGender(e.target.value as 'Nam' | 'Nữ')}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none cursor-pointer"
                  >
                    <option value="Nam">Nam</option>
                    <option value="Nữ">Nữ</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Số CCCD / Định danh <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCccd}
                  onChange={(e) => setNewCccd(e.target.value)}
                  placeholder="001054xxxxxx"
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kiểu hình EF</label>
                  <select
                    value={newHfType}
                    onChange={(e) => setNewHfType(e.target.value as HeartFailureType)}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none cursor-pointer"
                  >
                    <option value="HFrEF">HFrEF</option>
                    <option value="HFmrEF">HFmrEF</option>
                    <option value="HFpEF">HFpEF</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Chỉ số LVEF (%)</label>
                  <input
                    type="number"
                    value={newLvef}
                    onChange={(e) => setNewLvef(e.target.value)}
                    placeholder="35"
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phân độ NYHA</label>
                  <select
                    value={newNyha}
                    onChange={(e) => setNewNyha(e.target.value as NYHALevel)}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none cursor-pointer"
                  >
                    <option value="I">I</option>
                    <option value="II">II</option>
                    <option value="III">III</option>
                    <option value="IV">IV</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 cursor-pointer"
                >
                  Lưu & Cấp Mã Bệnh Án
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}