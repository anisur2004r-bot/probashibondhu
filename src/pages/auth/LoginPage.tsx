import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { useApp } from '../../context/AppContext';
import { isValidEmail } from '../../utils/formatters';

export const LoginPage: React.FC = () => {
  const { login, loginAsDemoAdmin, isFirebaseMode } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const authenticated = await login(email, password);
      if (fromPath) {
        navigate(fromPath, { replace: true });
      } else {
        navigate(authenticated.role === 'admin' ? '/admin' : '/dashboard', { replace: true });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invalid email or password.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleQuickMember = async () => {
    setEmail('arif.demo@probashibondhu.org');
    setPassword('demo1234');
    setError('');
    setLoading(true);
    try {
      await login('arif.demo@probashibondhu.org', 'demo1234');
      navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center paper-surface px-4 py-12">
      <div className="w-full max-w-md rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 p-7 sm:p-8">
        <div className="text-center mb-7">
          <div className="inline-flex justify-center mb-4">
            <BrandLogo />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0B2238]">Welcome back</h1>
          <p className="mt-1.5 text-sm text-[#4A5D6E]">
            Sign in to continue to your ProbashiBondhu account
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && (
            <p className="rounded-md bg-rose-100/75 border border-rose-800/25 px-3.5 py-2.5 text-sm text-rose-900">
              {error}
            </p>
          )}

          <div>
            <label
              htmlFor="login-email"
              className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
            >
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="login-password"
                className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]"
              >
                Password
              </label>
              <Link
                to="/forgot-password"
                className="font-mono text-[11px] text-[#2F7D95] hover:text-[#0B2238] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 pl-3.5 pr-10 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-[#4A5D6E] hover:text-[#0B2238]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-4 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign In
          </button>
        </form>

        {/* Demo shortcuts are shown strictly when Firebase env vars are not configured yet */}
        {!isFirebaseMode && (
          <div className="mt-6 pt-5 border-t border-[#0B2238]/12 space-y-2.5">
            <p className="font-mono text-[10px] text-center uppercase tracking-wider text-[#4A5D6E]">
              Local preview mode · Add Firebase keys to enable real login
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleQuickMember}
                disabled={loading}
                className="rounded-md border border-[#0B2238]/25 px-3 py-2 text-xs font-semibold text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
              >
                Demo Member
              </button>
              <button
                type="button"
                onClick={() => {
                  loginAsDemoAdmin();
                  navigate('/admin');
                }}
                className="rounded-md border border-[#0B2238]/25 px-3 py-2 text-xs font-semibold text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
              >
                Demo Admin
              </button>
            </div>
          </div>
        )}

        <p className="mt-6 text-center text-sm text-[#4A5D6E]">
          New to ProbashiBondhu?{' '}
          <Link to="/register" className="font-semibold text-[#0B2238] underline underline-offset-4 hover:text-[#2F7D95]">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
};
