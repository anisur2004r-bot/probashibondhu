import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useApp } from '../context/AppContext';

export const PublicLayout: React.FC = () => {
  const { user, logout } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isLanding = location.pathname === '/';

  const navItems = [
    { to: '/members', label: 'Members', end: false },
    { to: '/chat', label: 'Chat', end: false },
    { to: '/about', label: 'About', end: false },
  ];

  const closeMobile = () => setMobileMenuOpen(false);

  const authCta = user
    ? {
        to: user.role === 'admin' ? '/admin' : '/dashboard',
        label: user.role === 'admin' ? 'Admin' : 'Dashboard',
      }
    : { to: '/register', label: 'Join Now' };

  const headerLinkClass = (isActive: boolean) =>
    `font-nav font-bold text-[20px] sm:text-[22px] tracking-[0.09em] whitespace-nowrap shrink-0 transition-opacity ${
      isActive ? 'border-b-2 border-current pb-0.5' : ''
    } ${
      isLanding
        ? isActive
          ? 'opacity-100'
          : 'hover:opacity-70'
        : isActive
          ? 'text-[#0B2238]'
          : 'text-[#0B2238]/85 hover:text-[#2F7D95]'
    }`;

  const loginButtonClass = isLanding
    ? 'font-nav font-bold text-[19px] sm:text-[20px] tracking-[0.09em] whitespace-nowrap shrink-0 px-4 sm:px-5 py-1.5 rounded-md border-2 border-current hover:opacity-70 transition-opacity'
    : 'font-nav font-bold text-[19px] sm:text-[20px] tracking-[0.09em] whitespace-nowrap shrink-0 px-4 sm:px-5 py-1.5 rounded-md border-2 border-[#0B2238] text-[#0B2238] hover:bg-[#0B2238]/8 transition-colors';

  const joinButtonClass = isLanding
    ? 'font-nav font-bold text-[19px] sm:text-[20px] tracking-[0.09em] whitespace-nowrap shrink-0 px-5 sm:px-6 py-1.5 rounded-md bg-[#F3FFFF] text-[#000000] border-2 border-[#F3FFFF] hover:opacity-85 transition-opacity'
    : 'font-nav font-bold text-[19px] sm:text-[20px] tracking-[0.09em] whitespace-nowrap shrink-0 px-5 sm:px-6 py-1.5 rounded-md bg-[#0B2238] text-[#E8E5D9] border-2 border-[#0B2238] hover:bg-[#1D3954] transition-colors';

  const sharedHeader = (
    <>
      <header
        className={`${
          isLanding
            ? 'fixed top-0 inset-x-0 z-50 pointer-events-none hero-nav-diff'
            : 'sticky top-0 z-40 bg-[#E8E5D9]/95 backdrop-blur-sm border-b border-[#0B2238]/15'
        } h-20 sm:h-[88px] px-5 sm:px-8 lg:px-10 flex items-center justify-between gap-4`}
      >
        <Link
          to="/"
          onClick={closeMobile}
          className={`shrink-0 ${isLanding ? 'pointer-events-auto focus-visible:outline-[#F3FFFF]' : ''}`}
          aria-label="ProbashiBondhu home"
        >
          <BrandLogo variant={isLanding ? 'diff' : 'dark'} size="lg" />
        </Link>

        <nav
          className={`hidden md:flex items-center gap-6 lg:gap-8 ${isLanding ? 'pointer-events-auto' : ''}`}
          aria-label="Primary"
        >
          <div className="flex items-center gap-6 lg:gap-7">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => headerLinkClass(isActive)}
              >
                {item.label}
              </NavLink>
            ))}
          </div>

          <div className="flex items-center gap-3 pl-1">
            {!user && (
              <NavLink to="/login" className={loginButtonClass}>
                Login
              </NavLink>
            )}
            <NavLink to={authCta.to} className={joinButtonClass}>
              {authCta.label}
            </NavLink>
          </div>
        </nav>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          className={`md:hidden inline-flex h-11 w-11 items-center justify-center rounded-md transition-opacity shrink-0 ${
            isLanding
              ? 'pointer-events-auto hover:opacity-70 focus-visible:outline-[#F3FFFF]'
              : 'text-[#0B2238] hover:bg-[#0B2238]/8'
          }`}
        >
          {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </header>

      {mobileMenuOpen && (
        <div
          className="md:hidden fixed top-20 sm:top-[88px] inset-x-0 z-50 bg-[#F2EFE5] border-b border-[#0B2238]/15 px-5 py-4 shadow-lg shadow-[#0B2238]/10"
        >
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={closeMobile}
                className={({ isActive }) =>
                  `px-3 py-2.5 rounded-md font-nav font-bold text-xl tracking-[0.09em] transition-colors ${
                    isActive
                      ? 'bg-[#0B2238] text-[#E8E5D9]'
                      : 'text-[#0B2238] hover:bg-[#0B2238]/6'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <div className="my-2 border-t border-[#0B2238]/12" />
            {user ? (
              <>
                <Link
                  to={authCta.to}
                  onClick={closeMobile}
                  className="px-4 py-2.5 rounded-md font-nav font-bold text-xl tracking-[0.09em] text-[#E8E5D9] bg-[#0B2238] text-center"
                >
                  {authCta.label}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    closeMobile();
                    navigate('/');
                  }}
                  className="px-3 py-2.5 rounded-md font-mono text-xs uppercase tracking-wider text-[#4A5D6E] hover:bg-[#0B2238]/6 text-center"
                >
                  Logout
                </button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <Link
                  to="/login"
                  onClick={closeMobile}
                  className="px-4 py-2.5 rounded-md border-2 border-[#0B2238] font-nav font-bold text-xl tracking-[0.09em] text-[#0B2238] text-center hover:bg-[#0B2238]/6"
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  onClick={closeMobile}
                  className="px-4 py-2.5 rounded-md bg-[#0B2238] border-2 border-[#0B2238] font-nav font-bold text-xl tracking-[0.09em] text-[#E8E5D9] text-center hover:bg-[#1D3954]"
                >
                  Join Now
                </Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </>
  );

  if (isLanding) {
    return (
      <div className="relative">
        {sharedHeader}
        <Outlet />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col paper-surface text-[#0B2238]">
      {sharedHeader}

      <main className="flex-1">
        <Outlet />
      </main>

      {/* Quiet Editorial Archival Footer */}
      <footer className="bg-[#0B2238] text-[#E8E5D9] border-t border-[#0B2238]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
            <div className="md:col-span-5 space-y-3">
              <BrandLogo variant="light" />
              <p className="text-sm text-[#E8E5D9]/75 max-w-sm leading-relaxed">
                Connecting Bangladeshis Around the World. A calm, member-first community for
                discovering compatriots across countries and starting meaningful one-to-one
                conversations.
              </p>
              <p className="font-mono text-[11px] text-[#B8E0EC]/70 uppercase tracking-wider">
                Global Bangladeshi Diaspora Community
              </p>
            </div>

            <div className="md:col-span-2 space-y-2.5">
              <h3 className="font-nav text-base tracking-[0.1em] text-[#B8E0EC]">Platform</h3>
              <ul className="space-y-2 text-sm text-[#E8E5D9]/75">
                <li>
                  <Link to="/members" className="hover:text-[#B8E0EC] transition-colors">
                    Discover Members
                  </Link>
                </li>
                <li>
                  <Link to="/chat" className="hover:text-[#B8E0EC] transition-colors">
                    Random Chat
                  </Link>
                </li>
                <li>
                  <Link to="/dashboard" className="hover:text-[#B8E0EC] transition-colors">
                    Member Dashboard
                  </Link>
                </li>
                <li>
                  <Link to="/admin" className="hover:text-[#B8E0EC] transition-colors">
                    Admin Console
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2 space-y-2.5">
              <h3 className="font-nav text-base tracking-[0.1em] text-[#B8E0EC]">Company</h3>
              <ul className="space-y-2 text-sm text-[#E8E5D9]/75">
                <li>
                  <Link to="/about" className="hover:text-[#B8E0EC] transition-colors">
                    About
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-[#B8E0EC] transition-colors">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className="hover:text-[#B8E0EC] transition-colors">
                    Terms of Service
                  </Link>
                </li>
                <li>
                  <Link to="/about#contact" className="hover:text-[#B8E0EC] transition-colors">
                    Contact
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-2.5">
              <h3 className="font-nav text-base tracking-[0.1em] text-[#B8E0EC]">Connect</h3>
              <p className="font-mono text-xs text-[#E8E5D9]/80">hello@probashibondhu.org</p>
              <div className="flex items-center gap-4 pt-1 text-sm text-[#E8E5D9]/75">
                <a
                  href="https://facebook.com"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#B8E0EC] transition-colors"
                >
                  Facebook
                </a>
                <a
                  href="https://linkedin.com"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#B8E0EC] transition-colors"
                >
                  LinkedIn
                </a>
                <a
                  href="https://x.com"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#B8E0EC] transition-colors"
                >
                  X
                </a>
              </div>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-[#E8E5D9]/12 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-mono text-[11px] text-[#E8E5D9]/60">
            <p>© {new Date().getFullYear()} ProbashiBondhu. All rights reserved.</p>
            <p>Connecting Bangladeshis Around the World</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
