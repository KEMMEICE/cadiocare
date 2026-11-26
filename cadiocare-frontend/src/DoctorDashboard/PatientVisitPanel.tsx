import React, { useEffect, useState, useCallback } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  HeartPulse,
  UserCheck,
} from 'lucide-react';
import {
  acknowledgeAlertInStorage,
  appendAuditLog,
  PatientVitalSubmission,
  SharedAlertItem,
  STORAGE_KEYS,
} from '../utils/cadiocareStorage';

export interface SelectedVisitPatient {
  patientCode: string;
  fullName: string;
  age: number;
  gender: string;
  efType: string;
  lvef: number;
  nyha: string;
  appointmentSlot: string;
  visitStatus: string;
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

export interface AdminMedicalTemplate {
  id: string;
  code: string;
  name: string;
  version: string;
  updated?: string;
  status: 'Đang áp dụng' | 'Bản nháp' | 'Lưu trữ';
  targetGroup?: string;
  aiModelsLinked?: string[];
  fields?: TemplateFieldItem[];
}

interface PatientVisitPanelProps {
  patient: SelectedVisitPatient;
  doctorName?: string;
  onBack: () => void;
}

const TEMPLATES_STORAGE_KEY = 'cadiocare_medical_templates';

const FALLBACK_ACTIVE_TEMPLATES: AdminMedicalTemplate[] = [
  {
    id: 'tpl-01',
    code: 'HF-OUTPATIENT-V2',
    name: 'Mẫu Bệnh Án Ngoại Trú Suy Tim Chuyên Sâu',
    version: 'v2.4',
    status: 'Đang áp dụng',
    fields: [
      { id: 'f1', label: 'Chỉ số LVEF', keyName: 'lvef_percent', type: 'number', required: true, unit: '%' },
      { id: 'f2', label: 'Phân độ NYHA', keyName: 'nyha_class', type: 'select', required: true, options: ['NYHA I', 'NYHA II', 'NYHA III', 'NYHA IV'] },
      { id: 'f3', label: 'Huyết áp tư thế (Nằm/Ngồi -> Đứng)', keyName: 'orthostatic_bp', type: 'text', required: false, unit: 'mmHg' },
      { id: 'f4', label: 'Đánh giá hội chứng Frailty', keyName: 'frailty_status', type: 'select', required: false, options: ['Không Frailty', 'Tiền Frailty', 'Frailty vừa', 'Frailty nặng'] },
    ],
  },
  {
    id: 'tpl-02',
    code: 'HF-DISCHARGE-SUMMARY',
    name: 'Mẫu Tóm Tắt Hồ Sơ Ra Viện & Hướng Dẫn Điều Trị',
    version: 'v1.8',
    status: 'Đang áp dụng',
    fields: [
      { id: 'd1', label: 'Kiểu hình suy tim', keyName: 'hf_phenotype', type: 'select', required: true, options: ['HFrEF (EF ≤40%)', 'HFmrEF (EF 41–49%)', 'HFpEF (EF ≥50%)'] },
      { id: 'd2', label: 'Cân nặng ổn định lúc ra viện', keyName: 'discharge_weight_kg', type: 'number', required: true, unit: 'kg' },
      { id: 'd3', label: 'Phác đồ 4 trụ cột & Lợi tiểu', keyName: 'gdmt_regimen_notes', type: 'text', required: true },
    ],
  },
];

export default function PatientVisitPanel({
  patient,
  doctorName = 'BS.CKII Nguyễn Văn An',
  onBack,
}: PatientVisitPanelProps) {
  const [vitals, setVitals] = useState<PatientVitalSubmission[]>([]);
  const [alerts, setAlerts] = useState<SharedAlertItem[]>([]);
  const [clinicalNote, setClinicalNote] = useState('');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  // Mẫu bệnh án đồng bộ từ Admin (6.3)
  const [activeTemplates, setActiveTemplates] = useState<AdminMedicalTemplate[]>(FALLBACK_ACTIVE_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(FALLBACK_ACTIVE_TEMPLATES[0].id);
  const [templateValues, setTemplateValues] = useState<Record<string, string | string[]>>({});

  const loadTemplatesFromAdmin = useCallback(() => {
    try {
      const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed: AdminMedicalTemplate[] = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const applied = parsed.filter((t) => t.status === 'Đang áp dụng');
          if (applied.length > 0) {
            setActiveTemplates(applied);
            setSelectedTemplateId((prevId) =>
              applied.some((item) => item.id === prevId) ? prevId : applied[0].id
            );
            return;
          }
        }
      }
      setActiveTemplates(FALLBACK_ACTIVE_TEMPLATES);
      setSelectedTemplateId((prevId) =>
        FALLBACK_ACTIVE_TEMPLATES.some((item) => item.id === prevId)
          ? prevId
          : FALLBACK_ACTIVE_TEMPLATES[0].id
      );
    } catch (err) {
      console.error('Lỗi đọc mẫu bệnh án từ Admin:', err);
    }
  }, []);

  const loadSharedData = useCallback(() => {
    try {
      const rawVitals = localStorage.getItem(STORAGE_KEYS.VITALS);
      const allVitals: PatientVitalSubmission[] = rawVitals ? JSON.parse(rawVitals) : [];
      setVitals(allVitals.filter((v) => v.patientCode === patient.patientCode));

      const rawAlerts = localStorage.getItem(STORAGE_KEYS.ALERTS);
      const allAlerts: SharedAlertItem[] = rawAlerts ? JSON.parse(rawAlerts) : [];
      setAlerts(allAlerts.filter((a) => a.patient_code === patient.patientCode));
    } catch (err) {
      console.error('Lỗi đọc dữ liệu từ cadiocareStorage:', err);
    }
  }, [patient.patientCode]);

  useEffect(() => {
    loadSharedData();
    loadTemplatesFromAdmin();

    appendAuditLog({
      actor: doctorName,
      role: 'DOCTOR',
      bpcCode: '1.3 / 1.4',
      action: 'Mở lượt khám lâm sàng',
      detail: `Bệnh nhân ${patient.fullName} (${patient.patientCode}) • ${patient.efType} (LVEF ${patient.lvef}%) • ${patient.nyha}`,
    });

    const handleSync = () => {
      loadSharedData();
      loadTemplatesFromAdmin();
    };

    window.addEventListener('cadiocare-storage-updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [patient.patientCode, doctorName, loadSharedData, loadTemplatesFromAdmin]);

  const currentTemplate =
    activeTemplates.find((t) => t.id === selectedTemplateId) || activeTemplates[0];

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    setTemplateValues({});
  };

  const handleFieldValueChange = (keyName: string, value: string) => {
    setTemplateValues((prev) => ({ ...prev, [keyName]: value }));
  };

  const handleToggleMultiSelect = (keyName: string, option: string) => {
    setTemplateValues((prev) => {
      const currentArr = Array.isArray(prev[keyName]) ? (prev[keyName] as string[]) : [];
      const exists = currentArr.includes(option);
      const nextArr = exists ? currentArr.filter((item) => item !== option) : [...currentArr, option];
      return { ...prev, [keyName]: nextArr };
    });
  };

  const handleAcknowledgeAlert = (alertId: string) => {
    acknowledgeAlertInStorage(alertId, doctorName);
    loadSharedData();
    setSavedBanner('Đã xác nhận tiếp nhận cảnh báo và ghi vào Nhật ký hoạt động.');
  };

  const handleSaveClinicalNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicalNote.trim()) return;

    const filledSummary = (currentTemplate?.fields || [])
      .map((f) => {
        const val = templateValues[f.keyName];
        if (Array.isArray(val) && val.length > 0) return `${f.label}: ${val.join(', ')}`;
        if (typeof val === 'string' && val.trim()) {
          return `${f.label}: ${val.trim()}${f.unit ? ` ${f.unit}` : ''}`;
        }
        return null;
      })
      .filter(Boolean)
      .join(' | ');

    const templateInfo = currentTemplate
      ? `[Mẫu ${currentTemplate.code} ${currentTemplate.version}]`
      : '';

    appendAuditLog({
      actor: doctorName,
      role: 'DOCTOR',
      bpcCode: '1.4 / 4.1',
      action: 'Ghi nhận nhận định khám & hướng xử trí',
      detail: `${patient.patientCode} ${templateInfo}${filledSummary ? ` (${filledSummary})` : ''}: ${clinicalNote.trim()}`,
    });

    setClinicalNote('');
    setTemplateValues({});
    setSavedBanner(
      `Đã lưu ghi chú lâm sàng${currentTemplate ? ` theo mẫu ${currentTemplate.code}` : ''} vào lượt khám và Nhật ký hoạt động.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Thanh điều hướng quay lại */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Quay lại danh sách</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Lượt khám: {patient.fullName} ({patient.patientCode})
              </h2>
              <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700 border border-rose-200">
                {patient.efType} • LVEF {patient.lvef}%
              </span>
              <span className="rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-bold text-purple-700 border border-purple-200">
                {patient.nyha}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {patient.age} tuổi • {patient.gender} • Khung giờ: {patient.appointmentSlot} • Trạng thái: {patient.visitStatus}
            </p>
          </div>
        </div>
      </div>

      {savedBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Cột trái: Cảnh báo & Sinh hiệu bệnh nhân gửi từ Cổng Ngoại trú (5.1) */}
        <div className="lg:col-span-7 space-y-5">
          {/* Cảnh báo từ bệnh nhân */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                <span>Cảnh báo từ theo dõi ngoại trú ({alerts.length})</span>
              </h3>
              <span className="text-[11px] text-slate-400">Nguồn: cadiocare_shared_alerts</span>
            </div>

            {alerts.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                Chưa có cảnh báo bất thường nào được gửi từ tài khoản bệnh nhân {patient.patientCode}.
              </p>
            ) : (
              <div className="space-y-2.5">
                {alerts.map((alt) => (
                  <div
                    key={alt.id}
                    className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                      alt.severity === 'RED'
                        ? 'border-rose-200 bg-rose-50/70'
                        : 'border-amber-200 bg-amber-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{alt.recorded_at}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          alt.status === 'PENDING'
                            ? 'bg-rose-600 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {alt.status === 'PENDING' ? 'Chờ bác sĩ xử lý' : 'Đã tiếp nhận'}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-800">{alt.summary}</div>
                    {alt.alert_message && <div className="text-rose-700 font-medium">{alt.alert_message}</div>}
                    {alt.status === 'PENDING' ? (
                      <button
                        type="button"
                        onClick={() => handleAcknowledgeAlert(alt.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Đã nhận / Xử lý cảnh báo</span>
                      </button>
                    ) : (
                      <div className="text-[11px] text-emerald-700">
                        Xử lý bởi {alt.handled_by_doctor} lúc {alt.handled_at}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Lịch sử chỉ số sinh hiệu bệnh nhân gửi lên */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Activity className="h-4 w-4 text-blue-600" />
                <span>Dữ liệu sinh hiệu bệnh nhân tự đo tại nhà ({vitals.length})</span>
              </h3>
              <span className="text-[11px] text-slate-400">Nguồn: cadiocare_5_1_vitals</span>
            </div>

            {vitals.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                Chưa có bản ghi sinh hiệu nào mới từ cổng bệnh nhân. Hãy thử gửi ở tài khoản bệnh nhân mã {patient.patientCode}.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {vitals.map((v) => (
                  <div key={v.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="flex items-center gap-1 font-semibold text-slate-700">
                        <Clock className="h-3.5 w-3.5" /> {v.recordedAt}
                      </span>
                      <span>Phù mức {v.edemaLevel}/5</span>
                    </div>
                    <div className="font-bold text-slate-900">
                      Cân nặng: {v.weightKg} kg • Huyết áp: {v.systolicBp}/{v.diastolicBp} mmHg • Mạch: {v.heartRate} bpm
                    </div>
                    {v.symptoms.length > 0 && (
                      <div className="text-slate-600">Triệu chứng: {v.symptoms.join(', ')}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Cột phải: Ghi nhận thông tin khám & nhận định của Bác sĩ (1.4 & 4.1) */}
        <form
          onSubmit={handleSaveClinicalNote}
          className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <HeartPulse className="h-4 w-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Ghi nhận thông tin khám & kết luận (1.4 / 4.1)
            </h3>
          </div>

          {/* Chọn mẫu bệnh án đang áp dụng từ Admin (6.3) */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <FileText className="h-3.5 w-3.5 text-indigo-600" />
                <span>Mẫu bệnh án chuẩn (6.3)</span>
              </label>
              {currentTemplate && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  {currentTemplate.version} • {currentTemplate.status}
                </span>
              )}
            </div>

            <select
              value={currentTemplate?.id || ''}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none cursor-pointer"
            >
              {activeTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  [{tpl.code}] {tpl.name} ({tpl.version})
                </option>
              ))}
            </select>

            {currentTemplate?.targetGroup && (
              <p className="text-[11px] text-slate-500">Đối tượng: {currentTemplate.targetGroup}</p>
            )}

            {/* Render các trường cấu hình của mẫu */}
            {currentTemplate?.fields && currentTemplate.fields.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-indigo-100">
                {currentTemplate.fields.map((field) => {
                  const val = templateValues[field.keyName];

                  return (
                    <div key={field.id} className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {field.label}
                        {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                        {field.unit && (
                          <span className="ml-1 text-[10px] font-normal text-slate-400">
                            ({field.unit})
                          </span>
                        )}
                      </label>

                      {field.type === 'select' ? (
                        <select
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => handleFieldValueChange(field.keyName, e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                        >
                          <option value="">-- Chọn giá trị --</option>
                          {(field.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'multiselect' ? (
                        <div className="flex flex-wrap gap-1.5">
                          {(field.options || []).map((opt) => {
                            const selectedList = Array.isArray(val) ? val : [];
                            const isSelected = selectedList.includes(opt);
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => handleToggleMultiSelect(field.keyName, opt)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {isSelected ? '✓ ' : '+ '}
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          type={field.type === 'number' ? 'number' : 'text'}
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => handleFieldValueChange(field.keyName, e.target.value)}
                          placeholder={`Nhập ${field.label.toLowerCase()}...`}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Đánh giá lâm sàng, diễn biến suy tim & chỉ định xử trí
            </label>
            <textarea
              rows={4}
              required
              value={clinicalNote}
              onChange={(e) => setClinicalNote(e.target.value)}
              placeholder="Nhập nhận định lâm sàng, đánh giá sung huyết, chỉnh liều thuốc hoặc chỉ định cận lâm sàng..."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
          >
            Lưu ghi nhận lượt khám & cập nhật Nhật ký
          </button>
        </form>
      </div>
    </div>
  );
}