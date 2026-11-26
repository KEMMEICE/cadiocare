import React, { useState, useEffect } from 'react';
import {
  FileText,
  Plus,
  Settings,
  CheckCircle2,
  X,
  Trash2,
  Eye,
  Sparkles,
  Layers,
} from 'lucide-react';
import { appendAuditLog, notifyStorageUpdated } from '../utils/cadiocareStorage';

export interface TemplateFieldItem {
  id: string;
  label: string;
  keyName: string; // snake_case chuẩn hóa dữ liệu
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
  updatedAt: string;
  status: 'Đang áp dụng' | 'Bản nháp' | 'Lưu trữ';
  targetGroup: string;
  aiModelsLinked: ('Diagnosis' | 'Lab/Test' | 'Treatment' | 'MedSafety')[];
  fields: TemplateFieldItem[];
}

export const MEDICAL_TEMPLATES_STORAGE_KEY = 'cadiocare_medical_templates';

// Bộ trường đầy đủ bám sát 2 tài liệu: Quy trình suy tim người cao tuổi BV Hữu Nghị & SUY TIM input output (4 Model AI-CDSS)
const FULL_GERIATRIC_HF_FIELDS: Omit<TemplateFieldItem, 'id'>[] = [
  // 1. Hành chính, nhân trắc & mục tiêu điều trị
  { label: 'Tuổi & Giới tính', keyName: 'age_and_gender', type: 'text', required: true, unit: 'tuổi / Nam-Nữ' },
  { label: 'Chiều cao, Cân nặng & Chỉ số BMI', keyName: 'height_weight_bmi', type: 'text', required: true, unit: 'cm / kg / kg/m²' },
  { label: 'Mục tiêu điều trị & Chăm sóc giảm nhẹ', keyName: 'care_goals_palliative', type: 'multiselect', required: false, options: ['Kéo dài thời gian sống', 'Giảm nhập viện', 'Giảm triệu chứng', 'Duy trì chức năng', 'Nâng cao chất lượng sống', 'Chăm sóc giảm nhẹ'] },

  // 2. Triệu chứng cơ năng & Biểu hiện không điển hình ở người cao tuổi
  { label: 'Triệu chứng cơ năng suy tim', keyName: 'typical_hf_symptoms', type: 'multiselect', required: true, options: ['Khó thở khi gắng sức', 'Khó thở khi nằm', 'Khó thở kịch phát về đêm', 'Mệt mỏi', 'Giảm khả năng gắng sức', 'Phù hai chi dưới', 'Tăng cân nhanh', 'Đau ngực / Hồi hộp / Ngất'] },
  { label: 'Biểu hiện không điển hình ở người cao tuổi', keyName: 'atypical_geriatric_symptoms', type: 'multiselect', required: true, options: ['Lú lẫn hoặc sảng', 'Té ngã', 'Chán ăn', 'Sụt cân', 'Mất ngủ / Kích thích về đêm', 'Giảm vận động', 'Giảm khả năng tự chăm sóc', 'Suy giảm chức năng không giải thích được'] },

  // 3. Sinh hiệu, Huyết áp tư thế, Dấu hiệu sung huyết & Tưới máu
  { label: 'Huyết áp khi nằm/ngồi và khi đứng (Huyết áp tư thế)', keyName: 'orthostatic_blood_pressure', type: 'text', required: true, unit: 'mmHg' },
  { label: 'Mạch, Nhịp thở & SpO₂', keyName: 'heart_rate_resp_spo2', type: 'text', required: true, unit: 'lần/phút / %' },
  { label: 'Dấu hiệu sung huyết & Giảm tưới máu ngoại vi', keyName: 'congestion_and_perfusion_signs', type: 'multiselect', required: true, options: ['Tĩnh mạch cổ nổi', 'Phản hồi gan–tĩnh mạch cổ dương tính', 'Tiếng tim T3', 'Ran ẩm ở phổi', 'Phù ngoại biên (1–5)', 'Gan to / Cổ trướng', 'Dấu hiệu giảm tưới máu ngoại vi'] },

  // 4. Đánh giá lão khoa & Yếu tố xã hội
  { label: 'Mức độ hội chứng Frailty', keyName: 'frailty_level', type: 'select', required: true, options: ['Không Frailty', 'Tiền Frailty', 'Frailty nhẹ', 'Frailty vừa', 'Frailty nặng'] },
  { label: 'Khả năng thực hiện ADL / IADL & Suy giảm chức năng', keyName: 'adl_iadl_functional_status', type: 'text', required: true },
  { label: 'Chức năng nhận thức & Tiền sử sảng', keyName: 'cognitive_status_delirium_history', type: 'text', required: true },
  { label: 'Nguy cơ té ngã & Tình trạng dinh dưỡng / Sarcopenia', keyName: 'fall_risk_nutrition_sarcopenia', type: 'text', required: false },
  { label: 'Khả năng tự sử dụng thuốc / Khả năng nuốt & Người chăm sóc', keyName: 'medication_ability_swallowing_caregiver', type: 'text', required: true },
  { label: 'Yếu tố xã hội (Khả năng chi trả, Tái khám, Khoảng cách cơ sở y tế, Hỗ trợ gia đình)', keyName: 'social_financial_access_factors', type: 'text', required: false },

  // 5. Phân loại suy tim, Cận lâm sàng & Diễn biến
  { label: 'Phân độ chức năng NYHA', keyName: 'nyha_class', type: 'select', required: true, options: ['NYHA I', 'NYHA II', 'NYHA III', 'NYHA IV'] },
  { label: 'Chỉ số LVEF (%) & Kiểu hình EF (HFrEF / HFmrEF / HFpEF)', keyName: 'lvef_percent_phenotype', type: 'number', required: true, unit: '%' },
  { label: 'Giai đoạn suy tim (A–D) & Bệnh cảnh (Cấp / Mạn / Worsening / Decompensated / Tiến triển)', keyName: 'hf_stage_and_acuity', type: 'text', required: true },
  { label: 'BNP / NT-proBNP & Troponin', keyName: 'bnp_nt_probnp_troponin', type: 'text', required: false, unit: 'pg/mL' },
  { label: 'ECG 12 chuyển đạo, Siêu âm tim & X-quang tim phổi', keyName: 'ecg_echo_chest_xray', type: 'text', required: true },
  { label: 'Creatinine / eGFR / Urê & Điện giải đồ (Na⁺, K⁺)', keyName: 'renal_egfr_electrolytes_na_k', type: 'text', required: true, unit: 'mL/min/1.73m² / mmol/L' },
  { label: 'Xét nghiệm cơ bản (CTM, Chức năng gan, Glucose/HbA1c, Ferritin & TSAT, TSH, UACR)', keyName: 'lab_panel_cbc_lft_iron_tsh_uacr', type: 'text', required: false },
  { label: 'Diễn biến lâm sàng (Triệu chứng, Cân nặng, NYHA, BNP/EF, Số lần nhập viện, Nhu cầu tăng lợi tiểu)', keyName: 'clinical_course_evolution', type: 'text', required: false },

  // 6. Tiền sử, Nguyên nhân, Bệnh đồng mắc, Thuốc & An toàn kê đơn (MedSafety / MRI / Cản quang)
  { label: 'Yếu tố nguy cơ & Nguyên nhân suy tim người cao tuổi', keyName: 'risk_factors_and_hf_etiology', type: 'multiselect', required: true, options: ['Tăng huyết áp', 'Bệnh mạch vành / NMCT', 'Bệnh van tim', 'Rung nhĩ / Rối loạn nhịp', 'Đái tháo đường', 'Béo phì', 'Bệnh cơ tim', 'Amyloidosis tim', 'Viêm cơ tim', 'Thuốc hoặc độc chất', 'Takotsubo', 'Bệnh nội tiết–chuyển hóa / Cung lượng cao'] },
  { label: 'Bệnh đồng mắc & Bệnh giả suy tim cần phân biệt', keyName: 'comorbidities_and_hf_mimics', type: 'multiselect', required: true, options: ['Bệnh thận mạn (CKD)', 'Đái tháo đường', 'COPD / Bệnh phổi khác', 'Thiếu máu / Thiếu sắt', 'Bệnh gan', 'Rối loạn tuyến giáp', 'Sa sút trí tuệ / Trầm cảm', 'Bệnh mạch máu não', 'Ung thư', 'Suy dinh dưỡng / Sarcopenia'] },
  { label: 'Danh sách thuốc hiện tại, Đa thuốc, Dị ứng / Không dung nạp / Thuốc cản quang', keyName: 'medications_polypharmacy_allergies', type: 'text', required: true },
  { label: 'Thuốc làm nặng suy tim (NSAIDs, Corticoid, Thiazolidinedione, Thuốc giữ nước...) & Thiết bị cấy ghép / Chống chỉ định MRI', keyName: 'hf_worsening_drugs_implant_mri', type: 'text', required: false },
];

const DEFAULT_TEMPLATES: MedicalTemplate[] = [
  {
    id: 'tpl-hf-geriatric-bvhn-v1',
    code: 'HF-GERIATRIC-BVHN-V1',
    name: 'Mẫu Bệnh Án Suy Tim Ở Người Cao Tuổi (BV Hữu Nghị & AI-CDSS)',
    version: 'v1.0',
    updatedAt: '26/11/2026',
    status: 'Đang áp dụng',
    targetGroup: 'Bệnh nhân suy tim cao tuổi (≥70 tuổi) • Đa bệnh lý, Frailty & 4 Model AI-CDSS',
    aiModelsLinked: ['Diagnosis', 'Lab/Test', 'Treatment', 'MedSafety'],
    fields: FULL_GERIATRIC_HF_FIELDS.map((f, idx) => ({ ...f, id: `bvhn-f-${idx + 1}` })),
  },
  {
    id: 'tpl-hf-discharge-v1',
    code: 'HF-DISCHARGE-SUMMARY',
    name: 'Mẫu Tóm Tắt Hồ Sơ Ra Viện & Theo Dõi Ngoại Trú Suy Tim',
    version: 'v1.8',
    updatedAt: '10/09/2026',
    status: 'Đang áp dụng',
    targetGroup: 'Bệnh nhân sau đợt suy tim cấp / Worsening / Decompensated HF',
    aiModelsLinked: ['Treatment', 'MedSafety'],
    fields: [
      { id: 'd1', label: 'Giai đoạn suy tim (A–D) & Kiểu hình EF (HFrEF / HFmrEF / HFpEF)', keyName: 'hf_stage_ef_phenotype', type: 'select', required: true, options: ['HFrEF (EF ≤40%)', 'HFmrEF (EF 41–49%)', 'HFpEF (EF ≥50%)', 'Suy tim cải thiện'] },
      { id: 'd2', label: 'Cân nặng ổn định lúc ra viện', keyName: 'discharge_weight_kg', type: 'number', required: true, unit: 'kg' },
      { id: 'd3', label: 'Phác đồ thuốc GDMT, Lợi tiểu & Cá thể hóa liều cao tuổi (Khởi liều thấp, tăng liều chậm)', keyName: 'gdmt_geriatric_dosing_plan', type: 'text', required: true },
      { id: 'd4', label: 'Kế hoạch theo dõi (HA tư thế, Cân nặng, Sung huyết, eGFR/K⁺, Frailty, ADL/IADL, Nhận thức, Người chăm sóc)', keyName: 'followup_monitoring_plan', type: 'text', required: false },
    ],
  },
  {
    id: 'tpl-ai-cdss-rec-v3',
    code: 'AI-CDSS-REC-FORM',
    name: 'Mẫu Ghi Nhận Quyết Định Phê Duyệt / Ghi Đè AI-CDSS',
    version: 'v3.0',
    updatedAt: '20/10/2026',
    status: 'Bản nháp',
    targetGroup: 'Kiểm duyệt lâm sàng Human-in-the-Loop của Bác sĩ (4 Model AI-CDSS)',
    aiModelsLinked: ['Diagnosis', 'Lab/Test', 'Treatment', 'MedSafety'],
    fields: [
      { id: 'a1', label: 'Quyết định của Bác sĩ (Đồng ý / Ghi đè / Từ chối)', keyName: 'doctor_decision', type: 'select', required: true, options: ['Đồng ý (Accept)', 'Ghi đè / Từ chối (Override)'] },
      { id: 'a2', label: 'Lý do ghi đè lâm sàng / Chăm sóc giảm nhẹ (Bắt buộc nếu Override)', keyName: 'override_reason', type: 'text', required: false },
      { id: 'a3', label: 'Cảnh báo tương tác / Nguy cơ / Thuốc làm nặng suy tim (MedSafety)', keyName: 'medsafety_warnings', type: 'multiselect', required: false, options: ['NSAIDs / Corticoid / Thuốc giữ nước', 'Tăng Kali máu / Suy thận cấp', 'Hạ Natri máu / Mất nước', 'Hạ huyết áp tư thế / Té ngã / Sảng', 'Nhịp chậm / Block nhĩ thất / Kéo dài QT', 'Hạ đường huyết / Ngộ độc Digoxin'] },
    ],
  },
];

const PRESET_FIELD_SUGGESTIONS: Omit<TemplateFieldItem, 'id'>[] = FULL_GERIATRIC_HF_FIELDS;

const INITIAL_CREATE_FIELDS: TemplateFieldItem[] = [
  { id: 'init-1', label: 'Tuổi, Giới tính & Chiều cao / Cân nặng / BMI', keyName: 'age_gender_anthropometrics_bmi', type: 'text', required: true, unit: 'tuổi / kg / cm / kg/m²' },
  { id: 'init-2', label: 'Triệu chứng cơ năng & Biểu hiện không điển hình người cao tuổi', keyName: 'typical_atypical_geriatric_symptoms', type: 'multiselect', required: true, options: ['Khó thở gắng sức / Khi nằm / Kịch phát về đêm', 'Phù hai chi dưới / Tăng cân nhanh / Mệt mỏi', 'Lú lẫn hoặc sảng', 'Té ngã', 'Chán ăn / Sụt cân', 'Giảm vận động / Giảm tự chăm sóc'] },
  { id: 'init-3', label: 'Huyết áp nằm/ngồi & đứng (HA tư thế), Mạch, Nhịp thở, SpO₂ & Sung huyết/Tưới máu', keyName: 'vitals_orthostatic_bp_congestion_perfusion', type: 'text', required: true, unit: 'mmHg / %' },
  { id: 'init-4', label: 'Đánh giá lão khoa (Frailty, ADL/IADL, Nhận thức, Té ngã, Dinh dưỡng/Sarcopenia)', keyName: 'geriatric_frailty_adl_cognition_sarcopenia', type: 'text', required: true },
  { id: 'init-5', label: 'Phân độ NYHA, Chỉ số LVEF (%) & Kiểu hình / Giai đoạn / Bệnh cảnh suy tim', keyName: 'nyha_lvef_percent_phenotype_stage', type: 'text', required: true, unit: '%' },
  { id: 'init-6', label: 'BNP/NT-proBNP, Troponin, ECG 12 chuyển đạo, Siêu âm tim & X-quang ngực', keyName: 'bnp_troponin_ecg_echo_cxr', type: 'text', required: true },
  { id: 'init-7', label: 'Creatinine/eGFR/Urê, Na⁺/K⁺, CTM, Chức năng gan, Glucose/HbA1c, Ferritin & TSAT, TSH, UACR', keyName: 'lab_renal_electrolytes_iron_metabolic_thyroid', type: 'text', required: false },
  { id: 'init-8', label: 'Nguyên nhân, Bệnh đồng mắc, Thuốc/Đa thuốc, Dị ứng/Chống chỉ định MRI & Thuốc làm nặng suy tim', keyName: 'etiology_comorbidities_meds_medsafety', type: 'text', required: true },
  { id: 'init-9', label: 'Yếu tố xã hội (Người chăm sóc, Chi trả, Tái khám, Khoảng cách y tế) & Mục tiêu chăm sóc giảm nhẹ', keyName: 'social_factors_palliative_goals', type: 'text', required: false },
];

export default function AdminMedicalTemplates() {
  const [templates, setTemplates] = useState<MedicalTemplate[]>(() => {
    try {
      const saved = localStorage.getItem(MEDICAL_TEMPLATES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error('Lỗi đọc mẫu bệnh án:', e);
    }
    try {
      localStorage.setItem(MEDICAL_TEMPLATES_STORAGE_KEY, JSON.stringify(DEFAULT_TEMPLATES));
      notifyStorageUpdated();
    } catch (e) {
      console.error('Lỗi khởi tạo mẫu bệnh án vào storage:', e);
    }
    return DEFAULT_TEMPLATES;
  });

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<MedicalTemplate | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<MedicalTemplate | null>(null);

  // State form tạo mẫu mới theo chuẩn suy tim người cao tuổi & AI-CDSS
  const [code, setCode] = useState('HF-GERIATRIC-BVHN-V1');
  const [name, setName] = useState('');
  const [version, setVersion] = useState('v1.0');
  const [status, setStatus] = useState<'Đang áp dụng' | 'Bản nháp'>('Đang áp dụng');
  const [targetGroup, setTargetGroup] = useState('Bệnh nhân suy tim cao tuổi (≥70 tuổi)');
  const [aiModels, setAiModels] = useState<('Diagnosis' | 'Lab/Test' | 'Treatment' | 'MedSafety')[]>([
    'Diagnosis',
    'Lab/Test',
    'Treatment',
    'MedSafety',
  ]);
  const [fields, setFields] = useState<TemplateFieldItem[]>(INITIAL_CREATE_FIELDS);

  // State thêm trường tùy chỉnh
  const [customLabel, setCustomLabel] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [customType, setCustomType] = useState<TemplateFieldItem['type']>('text');
  const [customUnit, setCustomUnit] = useState('');
  const [customRequired, setCustomRequired] = useState(true);

  const persistTemplatesToStorage = (nextTemplates: MedicalTemplate[]) => {
    try {
      localStorage.setItem(MEDICAL_TEMPLATES_STORAGE_KEY, JSON.stringify(nextTemplates));
      notifyStorageUpdated();
    } catch (e) {
      console.error('Lỗi lưu mẫu bệnh án vào storage:', e);
    }
  };

  useEffect(() => {
    persistTemplatesToStorage(templates);
  }, [templates]);

  const toggleAiModel = (model: 'Diagnosis' | 'Lab/Test' | 'Treatment' | 'MedSafety') => {
    setAiModels((prev) =>
      prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model]
    );
  };

  const addPresetField = (preset: Omit<TemplateFieldItem, 'id'>) => {
    if (fields.some((f) => f.keyName === preset.keyName)) return;
    setFields((prev) => [
      ...prev,
      { ...preset, id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
    ]);
  };

  const toggleFieldRequiredInCreate = (fieldId: string) => {
    setFields((prev) =>
      prev.map((item) => (item.id === fieldId ? { ...item, required: !item.required } : item))
    );
  };

  const handleLoadFull26Fields = () => {
    setFields(FULL_GERIATRIC_HF_FIELDS.map((f, idx) => ({ ...f, id: `full-${Date.now()}-${idx}` })));
  };

  const handleAddCustomField = () => {
    if (!customLabel.trim()) return;
    const normalizedKey =
      customKey
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || `field_${Date.now()}`;

    setFields((prev) => [
      ...prev,
      {
        id: `f-${Date.now()}`,
        label: customLabel.trim(),
        keyName: normalizedKey,
        type: customType,
        required: customRequired,
        unit: customUnit.trim() || undefined,
      },
    ]);
    setCustomLabel('');
    setCustomKey('');
    setCustomUnit('');
    setCustomRequired(true);
  };

  const handleCreateTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;

    const today = new Date().toLocaleDateString('vi-VN');
    const newTpl: MedicalTemplate = {
      id: `tpl-${Date.now()}`,
      code: code.trim().toUpperCase(),
      name: name.trim(),
      version: version.trim() || 'v1.0',
      updatedAt: today,
      status,
      targetGroup: targetGroup.trim() || 'Bệnh nhân suy tim cao tuổi (≥70 tuổi)',
      aiModelsLinked: aiModels,
      fields,
    };

    const nextTemplates = [newTpl, ...templates];
    setTemplates(nextTemplates);
    persistTemplatesToStorage(nextTemplates);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.3',
      action: 'Tạo mẫu bệnh án chuẩn mới',
      detail: `${newTpl.code} - ${newTpl.name} (${newTpl.version}, ${newTpl.status})`,
    });

    setIsCreateOpen(false);
    setName('');
  };

  const handleSaveEditedTemplate = () => {
    if (!editingTemplate) return;
    const today = new Date().toLocaleDateString('vi-VN');
    const updated: MedicalTemplate = { ...editingTemplate, updatedAt: today };

    const nextTemplates = templates.map((t) => (t.id === updated.id ? updated : t));
    setTemplates(nextTemplates);
    persistTemplatesToStorage(nextTemplates);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.3',
      action: 'Cập nhật cấu hình mẫu bệnh án',
      detail: `${updated.code} - ${updated.name} (${updated.status})`,
    });
    setEditingTemplate(null);
  };

  const handleDeleteTemplate = (tpl: MedicalTemplate) => {
    const nextTemplates = templates.filter((t) => t.id !== tpl.id);
    setTemplates(nextTemplates);
    persistTemplatesToStorage(nextTemplates);

    appendAuditLog({
      actor: 'Kỹ sư Quản trị (Admin)',
      role: 'ADMIN',
      bpcCode: '6.3',
      action: 'Xóa mẫu bệnh án',
      detail: `${tpl.code} - ${tpl.name}`,
    });
  };

  return (
    <div className="space-y-5 text-slate-100">
      {/* Banner Header 6.3 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div>
          <h2 className="text-base font-bold text-white">
            Quản Lý Các Mẫu Bệnh Án Chuẩn (Medical Record Templates)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Cấu hình form nhập liệu chuyên khoa suy tim người cao tuổi theo BV Hữu Nghị, khuyến cáo lão khoa và 4 mô hình AI-CDSS. Mẫu ở trạng thái{' '}
            <span className="text-emerald-400 font-semibold">Đang áp dụng</span> sẽ đồng bộ ngay cho Bác sĩ.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Tạo mẫu mới</span>
        </button>
      </div>

      {/* Bảng danh sách mẫu bệnh án */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3.5">Mã mẫu & Tên biểu mẫu</th>
                <th className="px-4 py-3.5">Số trường / AI-CDSS</th>
                <th className="px-4 py-3.5">Phiên bản</th>
                <th className="px-4 py-3.5">Cập nhật gần nhất</th>
                <th className="px-4 py-3.5">Trạng thái</th>
                <th className="px-5 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {templates.map((tpl) => (
                <tr key={tpl.id} className="hover:bg-slate-800/40 transition-colors">
                  <td className="px-5 py-4">
                    <div className="font-bold text-sm text-white">{tpl.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-indigo-400">{tpl.code}</div>
                    <div className="mt-1 text-[11px] text-slate-400">{tpl.targetGroup}</div>
                  </td>
                  <td className="px-4 py-4">
                    <div className="font-semibold text-slate-200">{tpl.fields.length} trường dữ liệu</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {tpl.aiModelsLinked.map((m) => (
                        <span
                          key={m}
                          className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 border border-slate-700"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-4 font-mono text-slate-300">{tpl.version}</td>
                  <td className="px-4 py-4 text-slate-400">{tpl.updatedAt}</td>
                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        tpl.status === 'Đang áp dụng'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : tpl.status === 'Bản nháp'
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                          : 'bg-slate-700/50 text-slate-300 border border-slate-600'
                      }`}
                    >
                      {tpl.status === 'Đang áp dụng' && <CheckCircle2 className="h-3 w-3" />}
                      {tpl.status}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewTemplate(tpl)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                        title="Xem trước form Bác sĩ sẽ thấy"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Xem form</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTemplate({ ...tpl, fields: [...tpl.fields] })}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-600 hover:border-indigo-500 cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>Cấu hình</span>
                      </button>
                      {templates.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tpl)}
                          className="rounded-lg border border-rose-500/20 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                          title="Xóa mẫu"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tạo mẫu bệnh án mới */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">Tạo Mẫu Bệnh Án Suy Tim Mới</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTemplate} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Mã mẫu <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 font-mono text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Phiên bản <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                    placeholder="v1.0"
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Trạng thái</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'Đang áp dụng' | 'Bản nháp')}
                    className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="Đang áp dụng">Đang áp dụng (Hiện cho Bác sĩ)</option>
                    <option value="Bản nháp">Bản nháp</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Tên biểu mẫu bệnh án <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Mẫu Đánh Giá Suy Tim Cao Tuổi & Frailty - BV Hữu Nghị"
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Đối tượng áp dụng <span className="text-[11px] font-normal text-slate-400">(không bắt buộc)</span>
                </label>
                <input
                  type="text"
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Chọn 4 Model AI-CDSS liên kết */}
              <div>
                <label className="block font-semibold text-slate-300 mb-1.5">
                  Liên kết động cơ AI-CDSS (4-Model Cascading)
                </label>
                <div className="flex flex-wrap gap-2">
                  {(['Diagnosis', 'Lab/Test', 'Treatment', 'MedSafety'] as const).map((m) => {
                    const active = aiModels.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleAiModel(m)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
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

              {/* Gợi ý nhanh các trường chuẩn suy tim người cao tuổi */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-amber-300 font-semibold">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Thêm nhanh trường chuẩn suy tim người cao tuổi (BV Hữu Nghị & AI-CDSS)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadFull26Fields}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/40 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 cursor-pointer"
                  >
                    <Layers className="h-3 w-3" />
                    <span>Nạp đủ {FULL_GERIATRIC_HF_FIELDS.length} trường chi tiết</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                  {PRESET_FIELD_SUGGESTIONS.map((p) => {
                    const exists = fields.some((f) => f.keyName === p.keyName);
                    return (
                      <button
                        key={p.keyName}
                        type="button"
                        onClick={() => addPresetField(p)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                          exists
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                      >
                        {exists ? '✓ ' : '+ '}
                        {p.label} {p.required ? '*' : '(tùy chọn)'}
                      </button>
                    );
                  })}
                </div>

                {/* Thêm trường tùy chỉnh */}
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-800">
                  <input
                    type="text"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="Tên trường (VD: Kali máu)"
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                  />
                  <input
                    type="text"
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    placeholder="Biến snake_case"
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-mono text-white"
                  />
                  <select
                    value={customType}
                    onChange={(e) => setCustomType(e.target.value as TemplateFieldItem['type'])}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-white"
                  >
                    <option value="text">text</option>
                    <option value="number">number</option>
                    <option value="select">select</option>
                    <option value="multiselect">multiselect</option>
                    <option value="boolean">boolean</option>
                  </select>
                  <input
                    type="text"
                    value={customUnit}
                    onChange={(e) => setCustomUnit(e.target.value)}
                    placeholder="Đơn vị (tùy chọn)"
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomField}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    + Thêm trường
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customRequired}
                      onChange={(e) => setCustomRequired(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-800"
                    />
                    <span>Bắt buộc điền (<span className="text-rose-400 font-bold">*</span>) — bỏ chọn nếu có thể để trống</span>
                  </label>
                  <span><strong className="text-rose-400">*</strong> = Bắt buộc • Không sao = Có thể để trống</span>
                </div>

                {/* Danh sách trường hiện tại */}
                <div className="space-y-1.5 pt-2 max-h-48 overflow-y-auto pr-1">
                  {fields.map((f, idx) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-3 py-1.5 border border-slate-800"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-white">
                          {idx + 1}. {f.label}
                        </span>
                        {f.required ? (
                          <span className="ml-1 font-bold text-rose-400" title="Trường bắt buộc">*</span>
                        ) : (
                          <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            Có thể để trống
                          </span>
                        )}
                        <span className="ml-2 font-mono text-[10px] text-indigo-400">
                          [{f.keyName}]
                        </span>
                        {f.unit && (
                          <span className="ml-2 text-[10px] text-slate-400">({f.unit})</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleFieldRequiredInCreate(f.id)}
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold border cursor-pointer ${
                            f.required
                              ? 'bg-rose-500/15 border-rose-500/30 text-rose-300 hover:bg-rose-500/25'
                              : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {f.required ? 'Đặt tùy chọn' : 'Đặt bắt buộc *'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFields((prev) => prev.filter((item) => item.id !== f.id))}
                          className="text-rose-400 hover:text-rose-300 text-[11px] cursor-pointer"
                        >
                          Xóa
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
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
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white">
                Cấu hình mẫu: {editingTemplate.code}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTemplate(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">
                Tên biểu mẫu <span className="text-rose-400">*</span>
              </label>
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
                <label className="block font-semibold text-slate-300 mb-1">
                  Phiên bản <span className="text-rose-400">*</span>
                </label>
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

            <div className="space-y-1.5 max-h-52 overflow-y-auto border-t border-slate-800 pt-3">
              <div className="font-semibold text-slate-300">
                Các trường dữ liệu trong mẫu ({editingTemplate.fields.length}) — bấm để đổi bắt buộc (*) / tùy chọn
              </div>
              {editingTemplate.fields.map((f, idx) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-800/70 px-3 py-1.5 border border-slate-700/70"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-white">
                      {idx + 1}. {f.label}
                    </span>
                    {f.required ? (
                      <span className="ml-1 font-bold text-rose-400">*</span>
                    ) : (
                      <span className="ml-2 text-[10px] text-slate-400">(Có thể để trống)</span>
                    )}
                    <span className="ml-2 font-mono text-[10px] text-indigo-300">[{f.keyName}]</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTemplate({
                          ...editingTemplate,
                          fields: editingTemplate.fields.map((item) =>
                            item.id === f.id ? { ...item, required: !item.required } : item
                          ),
                        })
                      }
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold border cursor-pointer ${
                        f.required
                          ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                          : 'bg-slate-900 border-slate-600 text-slate-300'
                      }`}
                    >
                      {f.required ? 'Bắt buộc *' : 'Tùy chọn'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTemplate({
                          ...editingTemplate,
                          fields: editingTemplate.fields.filter((item) => item.id !== f.id),
                        })
                      }
                      className="text-rose-400 hover:text-rose-300 text-[11px] cursor-pointer"
                    >
                      Xóa
                    </button>
                  </div>
                </div>
              ))}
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
                onClick={handleSaveEditedTemplate}
                className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 cursor-pointer"
              >
                Lưu thay đổi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xem trước form Bác sĩ sẽ thấy */}
      {previewTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-white p-6 text-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase text-blue-600">
                  Bản xem trước giao diện khám cho Bác sĩ ({previewTemplate.code} • {previewTemplate.version})
                </span>
                <h3 className="text-base font-bold text-slate-900">{previewTemplate.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {previewTemplate.fields.map((f) => (
                <div key={f.id}>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {f.label}{' '}
                    {f.required ? (
                      <span className="text-rose-500 font-bold" title="Bắt buộc điền">*</span>
                    ) : (
                      <span className="ml-1 font-normal text-slate-400">(không bắt buộc - có thể để trống)</span>
                    )}
                    {f.unit && <span className="ml-1 text-slate-400">({f.unit})</span>}
                  </label>
                  {f.type === 'select' ? (
                    <select
                      required={f.required}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-700"
                    >
                      {!f.required && <option value="">-- Có thể để trống --</option>}
                      {(f.options || ['Lựa chọn 1', 'Lựa chọn 2']).map((opt) => (
                        <option key={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type === 'number' ? 'number' : 'text'}
                      required={f.required}
                      placeholder={
                        f.required
                          ? `Bắt buộc nhập ${f.label.toLowerCase()}...`
                          : `Có thể để trống ${f.label.toLowerCase()}...`
                      }
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-700"
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                Đóng xem trước
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}