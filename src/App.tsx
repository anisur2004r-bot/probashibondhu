import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AdminCountries } from './admin/AdminCountries';
import { AdminOverview } from './admin/AdminOverview';
import { AdminReports } from './admin/AdminReports';
import { AdminUsers } from './admin/AdminUsers';
import { AdminVerification } from './admin/AdminVerification';
import { RandomChatPage } from './chat/RandomChatPage';
import { ToastContainer } from './components/ToastContainer';
import { AppProvider } from './context/AppContext';
import { DashboardOverview } from './dashboard/DashboardOverview';
import { NotificationsPage } from './dashboard/NotificationsPage';
import { ProfileSettingsPage } from './dashboard/ProfileSettingsPage';
import { AdminLayout } from './layouts/AdminLayout';
import { DashboardLayout } from './layouts/DashboardLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { AdminRoute, ProtectedRoute, VerifiedMemberRoute } from './components/RouteGuards';
import { AboutPage } from './pages/AboutPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { RegistrationSuccessPage } from './pages/auth/RegistrationSuccessPage';
import { VerifyEmailPage } from './pages/auth/VerifyEmailPage';
import { LandingPage } from './pages/LandingPage';
import { LegalPage } from './pages/LegalPage';
import { MemberProfilePage } from './pages/MemberProfilePage';
import { MembersPage } from './pages/MembersPage';

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
};

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
          {/* Public Website Routes */}
          <Route element={<PublicLayout />}>
            <Route index element={<LandingPage />} />
            <Route
              path="members"
              element={
                <VerifiedMemberRoute>
                  <MembersPage basePath="/members" />
                </VerifiedMemberRoute>
              }
            />
            <Route
              path="members/:id"
              element={
                <VerifiedMemberRoute>
                  <MemberProfilePage backPath="/members" chatPath="/chat" />
                </VerifiedMemberRoute>
              }
            />
            <Route path="chat" element={<RandomChatPage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="privacy" element={<LegalPage type="privacy" />} />
            <Route path="terms" element={<LegalPage type="terms" />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
            <Route path="verify-email" element={<VerifyEmailPage />} />
            <Route path="registration-success" element={<RegistrationSuccessPage />} />
          </Route>

          {/* Protected User Dashboard Routes */}
          <Route
            path="dashboard"
            element={
              <ProtectedRoute>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardOverview />} />
            <Route
              path="profile"
              element={<ProfileSettingsPage key="profile" defaultTab="profile" />}
            />
            <Route
              path="members"
              element={
                <VerifiedMemberRoute>
                  <MembersPage basePath="/dashboard/members" embedded />
                </VerifiedMemberRoute>
              }
            />
            <Route
              path="members/:id"
              element={
                <VerifiedMemberRoute>
                  <MemberProfilePage
                    backPath="/dashboard/members"
                    chatPath="/dashboard/chat"
                    embedded
                  />
                </VerifiedMemberRoute>
              }
            />
            <Route path="chat" element={<RandomChatPage embedded />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route
              path="settings"
              element={<ProfileSettingsPage key="settings" defaultTab="privacy" />}
            />
          </Route>

          {/* Protected Admin Console Routes (requires admin custom claim in Firebase mode) */}
          <Route
            path="admin"
            element={
              <AdminRoute>
                <AdminLayout />
              </AdminRoute>
            }
          >
            <Route index element={<AdminOverview />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="verifications" element={<AdminVerification />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="countries" element={<AdminCountries />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </AppProvider>
  );
}
