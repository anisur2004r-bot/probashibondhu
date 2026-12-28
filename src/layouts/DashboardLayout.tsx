import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Compass,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  User,
  X,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { BrandLogo } from '../components/BrandLogo';
import { Modal } from '../components/Modal';
import { useApp } from '../context/AppContext';
import { DEMO_MEMBER_USER } from '../services/authService';

export const DashboardLayout: React.FC = () => {
  const { user, logout, unreadCount, isFirebaseMode } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  // Use demo member preview if visitor clicks straight into Dashboard without signing in
  const activeUser = user ?? DEMO_MEMBER_USER;

  const navItems = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/dashboard/profile', label: 'My Profile', icon: User, end: false },
    { to: '/dashboard/members', label: 'Discover Members', icon: Compass, end: false },
    { to: '/dashboard/chat', label: 'Random Chat', icon: MessageCircle, end: false },
    {
      to: '/dashboard/notifications',
      label: 'Notifications',
      icon: Bell,
      end: false,
      count: unreadCount,
    },
    { to: '/dashboard/settings', label: 'Settings', icon: Settings, end: false },
  ];

  const getPageTitle = () => {
    const p = location.pathname;
    if (p.startsWith('/dashboard/profile')) return 'My Profile';
    if (p.startsWith('/dashboard/members/')) return 'Member Profile';
    if (p.startsWith('/dashboard/members')) return 'Discover Members';
    if (p.startsWith('/dashboard/chat')) return 'Random Chat';
    if (p.startsWith('/dashboard/notifications')) return 'Notifications';
    if (p.startsWith('/dashboard/settings')) return 'Settings';
    return 'Dashboard Overview';
  };

  const handleConfirmLogout = () => {
    logout();
    setLogoutConfirmOpen(false);
    navigate('/');
  };

  return (
    <div className="min-h-screen flex paper-surface text-[#0B2238]">
      {/* Desktop Collapsible Deep Ink Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-[#0B2238] text-[#E8E5D9] transition-all duration-200 shrink-0 ${
          collapsed ? 'w-[74px]' : 'w-[252px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#E8E5D9]/12">
          <Link to="/" className="min-w-0">
            <BrandLogo variant="light" compact={collapsed} />
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-md text-[#B8E0EC]/70 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9] transition-colors shrink-0"
            >
              <PanelLeftClose className="h-4.5 w-4.5" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="px-4 pt-3 flex justify-center">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              className="p-1.5 rounded-md text-[#B8E0EC]/70 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9] transition-colors"
            >
              <PanelLeftOpen className="h-4.5 w-4.5" />
            </button>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1" aria-label="Dashboard navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#E8E5D9] text-[#0B2238]'
                      : 'text-[#E8E5D9]/75 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9]'
                  } ${collapsed ? 'justify-center px-2' : ''}`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                {!collapsed && item.count ? (
                  <span className="font-mono text-xs tabular-nums font-medium opacity-90">
                    {item.count}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E8E5D9]/12 space-y-1">
          {(!isFirebaseMode || user?.role === 'admin') && (
            <Link
              to="/admin"
              title={collapsed ? 'Admin Console' : undefined}
              className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[#B8E0EC]/80 hover:bg-[#E8E5D9]/10 hover:text-[#E8E5D9] transition-colors whitespace-nowrap ${
                collapsed ? 'justify-center px-2' : ''
              }`}
            >
              <Shield className="h-4.5 w-4.5 shrink-0" />
              {!collapsed && (
                <span className="truncate">{isFirebaseMode ? 'Admin Console' : 'Admin Demo'}</span>
              )}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            title={collapsed ? 'Logout' : undefined}
            className={`w-full flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[#E8E5D9]/75 hover:bg-rose-500/20 hover:text-[#E8E5D9] transition-colors whitespace-nowrap ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <LogOut className="h-4.5 w-4.5 shrink-0" />
            {!collapsed && <span className="truncate">Logout</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B2238]/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[82vw] bg-[#0B2238] text-[#E8E5D9] h-full flex flex-col shadow-xl">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#E8E5D9]/12">
              <Link to="/" onClick={() => setMobileOpen(false)}>
                <BrandLogo variant="light" />
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close sidebar"
                className="p-2 rounded-md text-[#B8E0EC] hover:bg-[#E8E5D9]/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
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
            <div className="p-3 border-t border-[#E8E5D9]/12 space-y-1">
              {(!isFirebaseMode || user?.role === 'admin') && (
                <Link
                  to="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-[#B8E0EC]/80 hover:bg-[#E8E5D9]/10"
                >
                  <Shield className="h-4.5 w-4.5 shrink-0" />
                  <span>{isFirebaseMode ? 'Admin Console' : 'Admin Demo'}</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setLogoutConfirmOpen(true);
                }}
                className="w-full flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-[#E8E5D9]/80 hover:bg-rose-500/20"
              >
                <LogOut className="h-4.5 w-4.5 shrink-0" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#E8E5D9]/95 backdrop-blur-sm border-b border-[#0B2238]/15 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open dashboard menu"
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-md text-[#0B2238] hover:bg-[#0B2238]/8 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="font-nav text-[22px] tracking-[0.07em] text-[#0B2238] truncate">
                {getPageTitle()}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!user && (
              <Link
                to="/login"
                className="hidden sm:inline-flex font-mono text-[11px] uppercase tracking-wider text-[#2F7D95] hover:underline whitespace-nowrap shrink-0"
              >
                Demo Preview · Sign in
              </Link>
            )}
            <Link
              to="/dashboard/notifications"
              aria-label="Notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-[#4A5D6E] hover:bg-[#0B2238]/8 hover:text-[#0B2238] transition-colors"
            >
              <Bell className="h-4.5 w-4.5" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#2F7D95]" />
              )}
            </Link>
            <Link
              to="/dashboard/profile"
              className="flex items-center gap-2.5 rounded-md pl-1 pr-2 py-1 hover:bg-[#0B2238]/6 transition-colors"
            >
              <Avatar
                name={activeUser.fullName}
                src={activeUser.avatarUrl}
                tone={activeUser.avatarTone}
                size="sm"
              />
              <div className="hidden sm:block text-left leading-tight">
                <p className="text-sm font-medium text-[#0B2238] max-w-[140px] truncate">
                  {activeUser.fullName}
                </p>
                <p className="font-mono text-[10px] text-[#4A5D6E] truncate">{activeUser.city}</p>
              </div>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Logout Confirmation Modal */}
      <Modal
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        title="Sign out of ProbashiBondhu?"
        description={
          isFirebaseMode
            ? 'You will be returned to the home page and signed out of your account.'
            : 'You will be returned to the home page. Your local demo preferences remain saved in this browser.'
        }
        maxWidth="sm"
      >
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(false)}
            className="px-4 py-2 rounded-md border border-[#0B2238]/25 text-sm font-medium text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmLogout}
            className="px-4 py-2 rounded-md bg-[#0B2238] font-nav text-base tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
          >
            Sign Out
          </button>
        </div>
      </Modal>
    </div>
  );
};
