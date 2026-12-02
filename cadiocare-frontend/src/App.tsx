import React, { useState, useEffect, useCallback } from 'react';
import Login from './Login';
import Register from './Register';
import AppLayout from './DoctorDashboard/AppLayout';
import PatientPortal from './PatientDashboard/PatientPortal';
import AdminPortal from './AdminDashboard/AdminPortal';

function normalizePatientCode(raw?: string | null): string | null {
  if (!raw) return null;
  const match = String(raw).trim().match(/BN-\d{4}-\d+/i);
  const code = (match ? match[0] : String(raw).trim()).toUpperCase();
  return code || null;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentView, setCurrentView] = useState<'login' | 'register'>('login');
  const [userRole, setUserRole] = useState<string | null>(null);
  const [username, setUsername] = useState<string>('Bệnh nhân Ngoại trú');
  const [patientCode, setPatientCode] = useState<string | null>(null);

  const syncSessionFromStorage = useCallback(() => {
    const token = localStorage.getItem('access_token');
    const role = localStorage.getItem('user_role');
    const savedUsername = localStorage.getItem('username');
    const savedPatientCode = normalizePatientCode(localStorage.getItem('patient_code'));

    if (token && role) {
      setIsAuthenticated(true);
      setUserRole(role);
      if (savedUsername) {
        setUsername(savedUsername);
      }
      setPatientCode(savedPatientCode);
    } else {
      setIsAuthenticated(false);
      setUserRole(null);
      setPatientCode(null);
    }
  }, []);

  useEffect(() => {
    syncSessionFromStorage();

    window.addEventListener('cadiocare-storage-updated', syncSessionFromStorage);
    window.addEventListener('storage', syncSessionFromStorage);
    return () => {
      window.removeEventListener('cadiocare-storage-updated', syncSessionFromStorage);
      window.removeEventListener('storage', syncSessionFromStorage);
    };
  }, [syncSessionFromStorage]);

  const handleLoginSuccess = (token: string, role: string, loginUsername: string) => {
    const latestPatientCode = normalizePatientCode(localStorage.getItem('patient_code'));

    localStorage.setItem('access_token', token);
    localStorage.setItem('user_role', role);
    localStorage.setItem('username', loginUsername);
    if (latestPatientCode) {
      localStorage.setItem('patient_code', latestPatientCode);
    }

    setUsername(loginUsername);
    setUserRole(role);
    setPatientCode(latestPatientCode);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    // Chỉ xóa thông tin phiên đăng nhập, giữ nguyên toàn bộ dữ liệu nghiệp vụ cadiocare_*
    localStorage.removeItem('access_token');
    localStorage.removeItem('user_role');
    localStorage.removeItem('username');
    localStorage.removeItem('patient_code');

    setIsAuthenticated(false);
    setUserRole(null);
    setPatientCode(null);
    setCurrentView('login');
  };

  if (isAuthenticated) {
    const normalizedRole = userRole ? userRole.toUpperCase() : '';
    const currentUsername = username || localStorage.getItem('username') || 'Bệnh nhân Ngoại trú';
    const currentPatientCode =
      patientCode || normalizePatientCode(localStorage.getItem('patient_code')) || undefined;

    return (
      <div className="App">
        {normalizedRole === 'PATIENT' ? (
          <PatientPortal
            username={currentUsername}
            patientCode={currentPatientCode}
            onLogout={handleLogout}
          />
        ) : normalizedRole === 'ADMIN' ? (
          <AdminPortal />
        ) : (
          <AppLayout />
        )}
      </div>
    );
  }

  if (currentView === 'register') {
    return (
      <Register
        onRegisterSuccess={() => setCurrentView('login')}
        onSwitchToLogin={() => setCurrentView('login')}
      />
    );
  }

  return (
    <Login
      onLoginSuccess={handleLoginSuccess}
      onSwitchToRegister={() => setCurrentView('register')}
    />
  );
}