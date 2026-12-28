import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Flag,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useApp } from '../context/AppContext';

export const AdminLayout: React.FC = () => {
  const { logout, verificationRequests, reportedAccounts } = useApp();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const pendingVerifications = verificationRequests.filter((r) => r.status === 'pending').length;
  const openReports = reportedAccounts.filter((r) => r.status === 'open').length;

  const navItems = [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/users', label: 'User Management', icon: Users, end: false },
    {
      to: '/admin/verifications',
      label: 'Verification Review',
      icon: ShieldCheck,
      end: false,
      count: pendingVerifications,
    },
    {
      to: '/admin/reports',
      label: 'Reported Accounts',
      icon: Flag,
      end: false,
      count: openReports,
    },
    { to: '/admin/countries', label: 'Country Statistics', icon: Globe2, end: false },
  ];

  return (
    <div className="min-h-screen flex paper-surface text-[#0B2238]">
      {/* Separate Deep Ink Admin Sidebar */}
      <aside className="hidden lg:flex w-[260px] shrink-0 flex-col bg-[#0B2238] text-[#E8E5D9]">
        <div className="h-16 px-5 flex items-center border-b border-[#E8E5D9]/12">
          <Link to="/admin">
            <BrandLogo variant="light" />
          </Link>
        </div>
        <div className="px-5 pt-4 pb-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#B8E0EC]">
            Administration Console
          </p>
        </div>
        <nav className="flex-1 px-3 py-2 space-y-1" aria-label="Admin navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#E8E5D9] text-[#0B2238]'
                      : 'text-[#E8E5D9]/75 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9]'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="flex-1 truncate">{item.label}</span>
                {item.count ? (
                  <span className="font-mono text-xs tabular-nums font-medium opacity-90">
                    {item.count}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E8E5D9]/12 space-y-1">
          <Link
            to="/dashboard"
            className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[#B8E0EC]/80 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9] transition-colors"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Member Dashboard</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="w-full flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[#E8E5D9]/75 hover:bg-rose-500/20 hover:text-[#E8E5D9] transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Exit Admin Demo</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B2238]/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full bg-[#0B2238] text-[#E8E5D9] flex flex-col shadow-xl">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#E8E5D9]/12">
              <BrandLogo variant="light" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close admin menu"
                className="p-2 rounded-md text-[#B8E0EC] hover:bg-[#E8E5D9]/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-[#E8E5D9] text-[#0B2238]'
                          : 'text-[#E8E5D9]/75 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9]'
                      }`
                    }
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" />
                    <span className="flex-1">{item.label}</span>
                    {item.count ? (
                      <span className="font-mono text-xs tabular-nums">{item.count}</span>
                    ) : null}
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#E8E5D9]/12">
              <Link
                to="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-[#B8E0EC]/80 hover:bg-[#E8E5D9]/10"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Member Dashboard</span>
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#E8E5D9]/95 backdrop-blur-sm border-b border-[#0B2238]/15 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-md text-[#0B2238] hover:bg-[#0B2238]/8"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <p className="font-nav text-[22px] tracking-[0.07em] text-[#0B2238]">
                ProbashiBondhu Admin
              </p>
            </div>
          </div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] whitespace-nowrap">
            Mock admin data · Frontend demo
          </p>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
