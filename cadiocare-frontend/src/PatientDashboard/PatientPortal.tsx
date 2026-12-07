import React, { useState, useEffect, useMemo } from 'react';
import { Bell, Calendar, CheckCircle2, FileText, HeartPulse, Pill } from 'lucide-react';
import {
  getNotificationsForPatient,
  notifyStorageUpdated,
  PatientNotificationItem as StorageNotificationItem,
  STORAGE_KEYS,
} from '../utils/cadiocareStorage';
import Tab51ScheduleVitals from './Tab51ScheduleVitals';
import Tab52PublishedResults from './Tab52PublishedResults';
import Tab53CarePlan from './Tab53CarePlan';
import Tab54Notifications, {
  PatientNotificationItem as Tab54NotificationItem,
} from './Tab54Notifications';

interface PatientPortalProps {
  username: string;
  patientCode?: string;
  onLogout?: () => void;
}

type Bpc5Tab = '5.1' | '5.2' | '5.3' | '5.4';

function toTab54Notifications(items: StorageNotificationItem[]): Tab54NotificationItem[] {
  return items.map((item) => {
    const rawCat = String(item.category || '');
    const normalizedCat: Tab54NotificationItem['category'] =
      rawCat === 'NHẮC LỊCH' || rawCat === 'NHẮC THUỐC' || rawCat === 'CẢNH BÁO'
        ? rawCat
        : 'CẢNH BÁO';

    return {
      id: item.id,
      category: normalizedCat,
      title:
        rawCat === 'PHẢN HỒI BÁC SĨ' ? `[Phản hồi BS] ${item.title}` : item.title,
      read: Boolean(item.read),
    };
  });
}

function resolveUniquePatientCode(username: string, explicitPatientCode?: string): string {
  const cleanExplicit = (explicitPatientCode || '').trim();
  const cleanUser = (username || '').trim();
  const normalizedUser = cleanUser.toLowerCase();

  if (cleanExplicit && cleanExplicit.toUpperCase() !== 'BN-2026-0891') {
    if (normalizedUser) {
      localStorage.setItem(`cadiocare_user_patient_code_${normalizedUser}`, cleanExplicit);
    }
    sessionStorage.setItem('patient_code', cleanExplicit);
    return cleanExplicit;
  }

  if (normalizedUser === 'bn_manh' || normalizedUser === 'tranvanmanh') {
    return 'BN-2026-0891';
  }

  if (normalizedUser) {
    const savedForUser = localStorage.getItem(`cadiocare_user_patient_code_${normalizedUser}`);
    if (savedForUser && savedForUser.trim()) {
      return savedForUser.trim();
    }
  }

  try {
    const rawAdminUsers = localStorage.getItem('cadiocare_admin_users');
    if (rawAdminUsers && normalizedUser) {
      const adminUsers = JSON.parse(rawAdminUsers);
      if (Array.isArray(adminUsers)) {
        const matched = adminUsers.find(
          (u: any) => String(u?.username || '').trim().toLowerCase() === normalizedUser
        );
        if (matched?.patientCode && String(matched.patientCode).trim()) {
          const code = String(matched.patientCode).trim();
          localStorage.setItem(`cadiocare_user_patient_code_${normalizedUser}`, code);
          return code;
        }
      }
    }
  } catch {}

  const sessionCode = (
    sessionStorage.getItem('patient_code') ||
    localStorage.getItem('patient_code') ||
    ''
  ).trim();
  if (sessionCode && sessionCode.toUpperCase() !== 'BN-2026-0891') {
    if (normalizedUser) {
      localStorage.setItem(`cadiocare_user_patient_code_${normalizedUser}`, sessionCode);
    }
    sessionStorage.setItem('patient_code', sessionCode);
    return sessionCode;
  }

  const randomNum = Math.floor(1000 + Math.random() * 9000);
  const generatedCode = `BN-2026-${randomNum}`;
  if (normalizedUser) {
    localStorage.setItem(`cadiocare_user_patient_code_${normalizedUser}`, generatedCode);
  }
  sessionStorage.setItem('patient_code', generatedCode);
  return generatedCode;
}

export default function PatientPortal({
  username,
  patientCode,
  onLogout,
}: PatientPortalProps) {
  const resolvedPatientCode = useMemo(
    () => resolveUniquePatientCode(username, patientCode),
    [username, patientCode]
  );

  const [activeTab, setActiveTab] = useState<Bpc5Tab>('5.1');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<Tab54NotificationItem[]>(() =>
    toTab54Notifications(getNotificationsForPatient(resolvedPatientCode))
  );

  useEffect(() => {
    setNotifications(toTab54Notifications(getNotificationsForPatient(resolvedPatientCode)));

    const handleSync = () => {
      setNotifications(toTab54Notifications(getNotificationsForPatient(resolvedPatientCode)));
    };

    window.addEventListener('cadiocare-storage-updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [resolvedPatientCode]);

  const handleSetTab54Notifications: React.Dispatch<
    React.SetStateAction<Tab54NotificationItem[]>
  > = (updater) => {
    setNotifications((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        const rawAll = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
        const allItems: StorageNotificationItem[] = rawAll ? JSON.parse(rawAll) : [];
        const currentPatientExisting = allItems.filter(
          (item) =>
            String(item.patientCode || '').trim().toLowerCase() ===
            resolvedPatientCode.trim().toLowerCase()
        );
        const existingById = new Map(currentPatientExisting.map((i) => [i.id, i]));
        const otherPatientsItems = allItems.filter(
          (item) =>
            String(item.patientCode || '').trim().toLowerCase() !==
            resolvedPatientCode.trim().toLowerCase()
        );
        const mappedNext: StorageNotificationItem[] = next.map((n) => {
          const oldItem = existingById.get(n.id);
          return {
            ...(oldItem || {}),
            id: n.id,
            patientCode: resolvedPatientCode,
            category: oldItem?.category || n.category,
            title: n.title,
            createdAt: oldItem?.createdAt || new Date().toLocaleString('vi-VN'),
            read: n.read,
          };
        });
        localStorage.setItem(
          STORAGE_KEYS.NOTIFICATIONS,
          JSON.stringify([...mappedNext, ...otherPatientsItems])
        );
        notifyStorageUpdated();
      } catch {}
      return next;
    });
  };

  const handleNewAlertNotification = (title: string) => {
    const newTab54Item: Tab54NotificationItem = {
      id: `NTF-${Date.now()}`,
      category: 'CẢNH BÁO',
      title,
      read: false,
    };

    setNotifications((prev) => [newTab54Item, ...prev]);

    try {
      const rawAll = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      const allItems: StorageNotificationItem[] = rawAll ? JSON.parse(rawAll) : [];
      const newStorageItem: StorageNotificationItem = {
        id: newTab54Item.id,
        patientCode: resolvedPatientCode,
        category: 'CẢNH BÁO',
        title,
        createdAt: new Date().toLocaleString('vi-VN'),
        read: false,
      };
      localStorage.setItem(
        STORAGE_KEYS.NOTIFICATIONS,
        JSON.stringify([newStorageItem, ...allItems])
      );
      notifyStorageUpdated();
    } catch (err) {
      console.error('Lỗi lưu thông báo bệnh nhân:', err);
    }
  };

  const handleLogoutClick = () => {
    if (onLogout) {
      onLogout();
      return;
    }
    sessionStorage.removeItem('access_token');
    sessionStorage.removeItem('user_role');
    sessionStorage.removeItem('username');
    sessionStorage.removeItem('patient_code');
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                CADIOCARE • Cổng Bệnh nhân Ngoại trú (Phân hệ 05)
              </h1>
              <p className="text-xs text-slate-500">
                Mã BN: <strong>{resolvedPatientCode}</strong> • Tài khoản: <strong>{username}</strong> • BV Hữu Nghị
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogoutClick}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Đăng xuất
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            { code: '5.1' as const, label: '5.1 Lịch khám & Theo dõi chỉ số', icon: Calendar },
            { code: '5.2' as const, label: '5.2 Kết quả đã công bố', icon: FileText },
            { code: '5.3' as const, label: '5.3 Kế hoạch & Hướng dẫn', icon: Pill },
            { code: '5.4' as const, label: '5.4 Thông báo & Nhắc nhở', icon: Bell },
          ].map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.code;
            return (
              <button
                key={t.code}
                onClick={() => setActiveTab(t.code)}
                className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-left text-xs font-bold transition cursor-pointer ${
                  isActive
                    ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 flex-shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {feedbackMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {activeTab === '5.1' && (
          <Tab51ScheduleVitals
            username={username}
            patientCode={resolvedPatientCode}
            onFeedback={setFeedbackMsg}
            onNewAlertNotification={handleNewAlertNotification}
          />
        )}
        {activeTab === '5.2' && <Tab52PublishedResults />}
        {activeTab === '5.3' && (
          <Tab53CarePlan
            username={username}
            patientCode={resolvedPatientCode}
            onFeedback={setFeedbackMsg}
          />
        )}
        {activeTab === '5.4' && (
          <Tab54Notifications
            username={username}
            patientCode={resolvedPatientCode}
            notifications={notifications}
            setNotifications={handleSetTab54Notifications}
          />
        )}
      </main>
    </div>
  );
}