import React, { useState, useEffect } from 'react';
import Login from './Login';
import Register from './Register';
import AppLayout from './DoctorDashboard/AppLayout';
import PatientPortal from './PatientDashboard/PatientPortal';
import AdminPortal from './AdminDashboard/AdminPortal';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentView, setCurrentView] = useState<'login' | 'register'>('login');
  const [userRole, setUserRole] = useState<string | null>(null);
  const [username, setUsername] = useState<string>('Bệnh nhân Ngoại trú');

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    const role = localStorage.getItem('user_role');
    const savedUsername = localStorage.getItem('username');

    if (token && role) {
      setIsAuthenticated(true);
      setUserRole(role);
      if (savedUsername) {
        setUsername(savedUsername);
      }
    }
  }, []);

  const handleLoginSuccess = (token: string, role: string, loginUsername: string) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('user_role', role);
    localStorage.setItem('username', loginUsername);

    setUsername(loginUsername);
    setUserRole(role);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    // Chỉ xóa thông tin phiên đăng nhập, giữ nguyên toàn bộ dữ liệu nghiệp vụ cadiocare_*
    localStorage.removeItem('access_token');
    localStorage.removeItem('user_role');
    localStorage.removeItem('username');

    setIsAuthenticated(false);
    setUserRole(null);
    setCurrentView('login');
  };

  if (isAuthenticated) {
    const normalizedRole = userRole ? userRole.toUpperCase() : '';
    const currentUsername = username || localStorage.getItem('username') || 'Bệnh nhân Ngoại trú';

    return (
      <div className="App">
        {normalizedRole === 'PATIENT' ? (
          <PatientPortal username={currentUsername} />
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