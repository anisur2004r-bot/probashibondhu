import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';

const GuardLoader: React.FC = () => (
  <div className="min-h-screen flex items-center justify-center paper-surface text-[#0B2238]">
    <div className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-wider text-[#4A5D6E]">
      <Loader2 className="h-4 w-4 animate-spin text-[#0B2238]" />
      Checking session...
    </div>
  </div>
);

export const ProtectedRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, authLoading, isFirebaseMode } = useApp();
  const location = useLocation();

  if (authLoading) return <GuardLoader />;

  // Enforce strict authentication once Firebase Client SDK is configured
  if (isFirebaseMode && !user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return children;
};

export const VerifiedMemberRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, authLoading, isFirebaseMode } = useApp();
  const location = useLocation();

  if (authLoading) return <GuardLoader />;

  if (isFirebaseMode) {
    if (!user) {
      return <Navigate to="/login" state={{ from: location.pathname }} replace />;
    }
    if (user.accountStatus === 'suspended') {
      return (
        <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center paper-surface px-4 py-16">
          <div className="max-w-md rounded-xl bg-[#F2EFE5] border border-rose-800/25 p-8 text-center">
            <h1 className="font-display text-xl font-semibold text-[#0B2238]">Account Suspended</h1>
            <p className="mt-2 text-sm text-[#4A5D6E]">
              Your account is currently suspended and cannot access the member directory. Please
              contact support if you believe this is a mistake.
            </p>
          </div>
        </div>
      );
    }
    if (!user.emailVerified) {
      return <Navigate to="/verify-email" state={{ from: location.pathname }} replace />;
    }
    if (user.profileInitialized === false) {
      return <Navigate to="/dashboard/profile" state={{ setupRequired: true }} replace />;
    }
  }

  return children;
};

export const AdminRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, authLoading, isFirebaseMode } = useApp();
  const location = useLocation();

  if (authLoading) return <GuardLoader />;

  if (isFirebaseMode) {
    if (!user) {
      return <Navigate to="/login" state={{ from: location.pathname }} replace />;
    }
    if (user.role !== 'admin') {
      return <Navigate to="/dashboard" replace />;
    }
  }

  return children;
};
