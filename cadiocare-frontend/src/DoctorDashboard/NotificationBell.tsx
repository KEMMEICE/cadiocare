import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Clock, ExternalLink } from 'lucide-react';
import {
  acknowledgeAlertInStorage,
  getAlertsForDoctor,
  SharedAlertItem,
} from '../utils/cadiocareStorage';

interface NotificationBellProps {
  doctorName?: string;
  onSelectPatient?: (patientCode: string) => void;
}

export default function NotificationBell({
  doctorName,
  onSelectPatient,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [alerts, setAlerts] = useState<SharedAlertItem[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeDoctorName = (
    doctorName ||
    localStorage.getItem('doctor_name') ||
    localStorage.getItem('full_name') ||
    localStorage.getItem('username') ||
    'BS.CKII Nguyễn Văn An'
  ).trim();

  const loadAlerts = () => {
    try {
      setAlerts(getAlertsForDoctor(activeDoctorName));
    } catch (err) {
      console.error('Lỗi đọc danh sách cảnh báo:', err);
    }
  };

  useEffect(() => {
    loadAlerts();
    const handleUpdate = () => loadAlerts();
    window.addEventListener('cadiocare-storage-updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [activeDoctorName]);

  // Đóng dropdown khi click ra ngoài
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const pendingAlerts = alerts.filter((a) => a.status === 'PENDING');
  const redCount = pendingAlerts.filter((a) => a.severity === 'RED').length;
  const yellowCount = pendingAlerts.filter((a) => a.severity === 'YELLOW').length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition cursor-pointer"
        title={`Trung tâm cảnh báo — ${activeDoctorName}`}
      >
        <Bell className="h-5 w-5" />
        {pendingAlerts.length > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white shadow-sm">
            {pendingAlerts.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-96 max-w-[92vw] rounded-2xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Trung tâm cảnh báo ngoại trú</h3>
              <p className="text-[11px] text-slate-500">
                {activeDoctorName} • {redCount} Đỏ • {yellowCount} Vàng chờ xử lý
              </p>
            </div>
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
              {pendingAlerts.length} mới
            </span>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {alerts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Hiện chưa có cảnh báo nào phân công cho {activeDoctorName}.
              </div>
            ) : (
              alerts.map((item) => {
                const isRed = item.severity === 'RED';
                const isPending = item.status === 'PENDING';
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 text-xs transition ${
                      isPending
                        ? isRed
                          ? 'bg-red-50/60'
                          : 'bg-amber-50/50'
                        : 'bg-white opacity-80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <AlertTriangle
                          className={`h-4 w-4 flex-shrink-0 ${
                            isRed ? 'text-red-600' : 'text-amber-500'
                          }`}
                        />
                        <span>
                          {item.patient_name} ({item.patient_code})
                        </span>
                      </div>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isPending
                            ? isRed
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {isPending ? (isRed ? 'CẢNH BÁO ĐỎ' : 'CẢNH BÁO VÀNG') : 'ĐÃ TIẾP NHẬN'}
                      </span>
                    </div>

                    <p className="mt-1 font-medium text-slate-700">{item.summary}</p>
                    {item.alert_message && (
                      <p className="mt-0.5 text-[11px] text-slate-600">{item.alert_message}</p>
                    )}

                    <div className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" />
                      <span>{item.recorded_at}</span>
                    </div>

                    <div className="mt-2.5 flex items-center justify-end gap-2">
                      {onSelectPatient && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectPatient(item.patient_code);
                            setOpen(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <span>Mở hồ sơ</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}

                      {isPending ? (
                        <button
                          type="button"
                          onClick={() => acknowledgeAlertInStorage(item.id, activeDoctorName)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Đã nhận / Xử lý</span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-emerald-700">
                          Đã xử lý bởi {item.handled_by_doctor || activeDoctorName}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}