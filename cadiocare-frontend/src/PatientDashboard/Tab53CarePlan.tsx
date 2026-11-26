import React, { useState, useEffect } from 'react';
import { Plus, CheckCircle2, Pill } from 'lucide-react';
import {
  notifyStorageUpdated,
  pushMedicationConfirmationToDoctorStorage,
  STORAGE_KEYS,
} from '../utils/cadiocareStorage';

interface Tab53Props {
  username: string;
  patientCode: string;
  onFeedback: (msg: string) => void;
}

interface MedicationItem {
  name: string;
  dosage: string;
  note: string;
  prescribedByDoctor?: boolean;
}

interface CarePlanData {
  updatedAt: string;
  medications: MedicationItem[];
  guidance: string[];
}

const DEFAULT_CARE_PLAN: CarePlanData = {
  updatedAt: '10/11/2026',
  medications: [
    {
      name: 'Furosemide 40mg',
      dosage: '1 viên/ngày (07:00)',
      note: 'Lợi tiểu quai • Theo dõi cân nặng và lượng nước tiểu',
      prescribedByDoctor: true,
    },
    {
      name: 'Empagliflozin 10mg',
      dosage: '1 viên/ngày (07:30)',
      note: 'Ức chế SGLT2 (GDMT) • Uống buổi sáng, giữ đủ nước theo hướng dẫn',
      prescribedByDoctor: true,
    },
    {
      name: 'Bisoprolol 2.5mg',
      dosage: '1 viên/ngày (20:00)',
      note: 'Chẹn beta (GDMT) • Theo dõi mạch và huyết áp tư thế',
      prescribedByDoctor: true,
    },
  ],
  guidance: [
    'Cân nặng mỗi sáng sau khi đi vệ sinh và trước khi ăn sáng.',
    'Báo ngay cho bác sĩ nếu tăng cân ≥ 1.5–2 kg trong 2–3 ngày hoặc khó thở tăng lên.',
    'Không tự ý ngừng thuốc khi chưa có trao đổi với bác sĩ điều trị.',
  ],
};

// Danh sách thuốc suy tim chuẩn thường kê (4 trụ cột GDMT & hỗ trợ) để bệnh nhân/bác sĩ thêm nhanh
const PRESCRIBED_HF_MEDICATION_CATALOG: MedicationItem[] = [
  {
    name: 'Sacubitril/Valsartan 24/26mg (ARNI)',
    dosage: '1 viên x 2 lần/ngày (08:00 & 20:00)',
    note: 'Thuốc ức chế thụ thể angiotensin và neprilysin • Theo dõi huyết áp & chức năng thận',
    prescribedByDoctor: true,
  },
  {
    name: 'Spironolactone 25mg (MRA)',
    dosage: '1 viên/ngày (08:00)',
    note: 'Đối kháng thụ thể mineralocorticoid • Theo dõi Kali máu (K+) và Creatinine',
    prescribedByDoctor: true,
  },
  {
    name: 'Dapagliflozin 10mg (SGLT2i)',
    dosage: '1 viên/ngày (07:30)',
    note: 'Ức chế SGLT2 • Bảo vệ tim mạch và thận',
    prescribedByDoctor: true,
  },
  {
    name: 'Ivabradine 5mg',
    dosage: '1 viên x 2 lần/ngày (08:00 & 20:00)',
    note: 'Kiểm soát nhịp tim ở bệnh nhân nhịp xoang • Theo dõi mạch',
    prescribedByDoctor: true,
  },
  {
    name: 'Sắt truyền / Viên bổ sung sắt (Ferritin / TSAT)',
    dosage: 'Theo chỉ định của bác sĩ điều trị',
    note: 'Điều trị thiếu sắt ở bệnh nhân suy tim',
    prescribedByDoctor: true,
  },
];

function loadCarePlanFromStorage(): CarePlanData {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.CARE_PLAN);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.medications) && Array.isArray(parsed.guidance)) {
        return {
          updatedAt: parsed.updatedAt || DEFAULT_CARE_PLAN.updatedAt,
          medications: parsed.medications,
          guidance: parsed.guidance,
        };
      }
    }
  } catch (err) {
    console.error('Lỗi đọc kế hoạch chăm sóc 5.3:', err);
  }
  return DEFAULT_CARE_PLAN;
}

export default function Tab53CarePlan({ username, patientCode, onFeedback }: Tab53Props) {
  const [carePlan, setCarePlan] = useState<CarePlanData>(() => loadCarePlanFromStorage());
  const [medTakenMap, setMedTakenMap] = useState<Record<string, boolean>>({});
  const [selectedPresetName, setSelectedPresetName] = useState<string>(
    PRESCRIBED_HF_MEDICATION_CATALOG[0].name
  );

  useEffect(() => {
    const syncCarePlan = () => {
      setCarePlan(loadCarePlanFromStorage());
    };
    window.addEventListener('cadiocare-storage-updated', syncCarePlan);
    window.addEventListener('storage', syncCarePlan);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', syncCarePlan);
      window.removeEventListener('storage', syncCarePlan);
    };
  }, []);

  const persistCarePlan = (nextPlan: CarePlanData) => {
    setCarePlan(nextPlan);
    try {
      localStorage.setItem(STORAGE_KEYS.CARE_PLAN, JSON.stringify(nextPlan));
      notifyStorageUpdated();
    } catch (err) {
      console.error('Lỗi lưu kế hoạch chăm sóc 5.3:', err);
    }
  };

  const handleAddDoctorMedication = () => {
    const found = PRESCRIBED_HF_MEDICATION_CATALOG.find((m) => m.name === selectedPresetName);
    if (!found) return;

    const alreadyExists = carePlan.medications.some(
      (m) => m.name.toLowerCase() === found.name.toLowerCase()
    );
    if (alreadyExists) {
      onFeedback(`Thuốc "${found.name}" đã có trong danh mục đang áp dụng.`);
      return;
    }

    const updatedPlan: CarePlanData = {
      ...carePlan,
      updatedAt: new Date().toLocaleDateString('vi-VN'),
      medications: [...carePlan.medications, found],
    };
    persistCarePlan(updatedPlan);
    onFeedback(`Đã thêm thuốc suy tim "${found.name}" do bác sĩ kê đơn vào danh mục áp dụng.`);
  };

  const handleConfirmMed = (med: MedicationItem) => {
    const actorLabel = `${username} (${patientCode})`;
    setMedTakenMap((prev) => ({ ...prev, [med.name]: true }));

    pushMedicationConfirmationToDoctorStorage(
      {
        patientCode,
        patientName: username,
        medicationName: med.name,
        schedule: med.dosage,
      },
      actorLabel
    );

    onFeedback(
      `Đã gửi xác nhận uống thuốc "${med.name}" tới Bác sĩ và ghi vào Nhật ký (5.3 / 5.4).`
    );
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <h2 className="text-sm font-bold text-slate-900">
          5.3 • Kế hoạch điều trị, đơn thuốc & hướng dẫn chăm sóc
        </h2>
        <span className="text-[11px] text-slate-500">Cập nhật: {carePlan.updatedAt}</span>
      </div>

      {/* Chọn nhanh thuốc suy tim do bác sĩ kê đơn */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2 text-xs">
        <div className="flex items-center gap-1.5 font-bold text-slate-800">
          <Pill className="h-4 w-4 text-blue-600" />
          <span>Danh sách thuốc suy tim bác sĩ kê đơn (thêm vào đơn đang áp dụng)</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={selectedPresetName}
            onChange={(e) => setSelectedPresetName(e.target.value)}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none cursor-pointer"
          >
            {PRESCRIBED_HF_MEDICATION_CATALOG.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name} — {item.dosage}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddDoctorMedication}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm thuốc kê đơn</span>
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="text-xs font-bold text-slate-700">Danh mục thuốc đang áp dụng</div>
        {carePlan.medications.map((m) => {
          const isConfirmed = Boolean(medTakenMap[m.name]);
          return (
            <div
              key={m.name}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3.5 text-xs"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900">{m.name}</span>
                  {m.prescribedByDoctor && (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200">
                      Bác sĩ kê đơn
                    </span>
                  )}
                </div>
                <div className="text-slate-600 mt-0.5">
                  {m.dosage} • {m.note}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleConfirmMed(m)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  isConfirmed
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {isConfirmed && <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>{isConfirmed ? 'Đã gửi xác nhận ✓' : 'Xác nhận uống thuốc'}</span>
              </button>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-4 space-y-1.5 text-xs">
        <div className="font-bold text-blue-900">Hướng dẫn theo dõi & chăm sóc ngoại trú</div>
        <ul className="list-disc pl-5 space-y-1 text-slate-700">
          {carePlan.guidance.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}