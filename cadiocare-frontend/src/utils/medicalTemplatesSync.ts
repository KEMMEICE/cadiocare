import { notifyStorageUpdated } from './cadiocareStorage';

export const MEDICAL_TEMPLATES_STORAGE_KEY = 'cadiocare_medical_templates';

const API_BASE_URL =
  (import.meta as any)?.env?.VITE_API_BASE_URL || 'https://cadiocare-2.onrender.com';

const TEMPLATES_ENDPOINT = `${API_BASE_URL.replace(/\/+$/, '')}/api/medical-templates`;

export async function fetchMedicalTemplatesFromServer<T>(fallback: T[]): Promise<T[]> {
  try {
    const res = await fetch(TEMPLATES_ENDPOINT, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });

    if (res.ok) {
      const data = await res.json();
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.templates)
        ? data.templates
        : null;

      if (list && list.length > 0) {
        localStorage.setItem(MEDICAL_TEMPLATES_STORAGE_KEY, JSON.stringify(list));
        notifyStorageUpdated();
        return list as T[];
      }
    }
  } catch {
    // Nếu server chưa bật route này hoặc mất mạng thì dùng cache localStorage
  }

  try {
    const raw = localStorage.getItem(MEDICAL_TEMPLATES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as T[];
      }
    }
  } catch (err) {
    console.error('Lỗi đọc mẫu bệnh án từ localStorage:', err);
  }

  return fallback;
}

export async function syncMedicalTemplatesToServer<T>(templates: T[]): Promise<void> {
  try {
    localStorage.setItem(MEDICAL_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
    notifyStorageUpdated();
  } catch (err) {
    console.error('Lỗi lưu mẫu bệnh án vào localStorage:', err);
  }

  try {
    await fetch(TEMPLATES_ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templates }),
    });
  } catch {
    // Bỏ qua nếu backend chưa có endpoint /api/medical-templates
  }
}