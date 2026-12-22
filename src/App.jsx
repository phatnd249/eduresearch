import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout';
import Dashboard from './pages/Dashboard';
import Surveys from './pages/Surveys';
import Analytics from './pages/Analytics';
import Forecast from './pages/Forecast';
import ActivityLogs from './pages/ActivityLogs';
import Users from './pages/Users';
import Responses from './pages/Responses';
import Documents from './pages/Documents';
import Clustering from './pages/Clustering';
import Profile from './pages/Profile';
import PublicLayout from './layouts/PublicLayout';
import PublicSurvey from './pages/PublicSurvey';
import AuthLayout from './layouts/AuthLayout';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';
import { useAuth } from './context/AuthContext';
import ErrorBoundary from './components/ErrorBoundary';

// Protected Route Wrapper
const ProtectedRoute = ({ children }) => {
  const { currentUser, loading } = useAuth();
  
  if (loading) {
    return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Đang tải...</div>;
  }
  
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  
  return children;
};

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          {/* Auth Routes */}
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
          </Route>

          {/* Protected Dashboard Routes */}
          <Route path="/" element={
            <ProtectedRoute>
              <DashboardLayout />
            </ProtectedRoute>
          }>
            <Route index element={<Dashboard />} />
            <Route path="surveys" element={<Surveys />} />
            <Route path="responses" element={<Responses />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="forecast" element={<Forecast />} />
            <Route path="clustering" element={<Clustering />} />
            <Route path="documents" element={<Documents />} />
            <Route path="users" element={<Users />} />
            <Route path="activity-logs" element={<ActivityLogs />} />
            <Route path="profile" element={<Profile />} />
          </Route>
          
          {/* Public Routes */}
          <Route element={<PublicLayout />}>
            <Route path="/survey" element={<PublicSurvey />} />
            <Route path="/survey/:id" element={<PublicSurvey />} />
          </Route>
          
          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
