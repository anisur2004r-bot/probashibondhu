import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { isValidEmail } from '../../utils/formatters';

export const ForgotPasswordPage: React.FC = () => {
  const { isFirebaseMode } = useApp();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await authService.sendPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send reset instructions right now.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center paper-surface px-4 py-12">
      <div className="w-full max-w-md rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 p-7 sm:p-8">
        <div className="mb-6">
          <BrandLogo />
          <h1 className="mt-5 font-display text-2xl font-bold text-[#0B2238]">Reset password</h1>
          <p className="mt-1.5 text-sm text-[#4A5D6E]">
            Enter the email associated with your account and we will send reset instructions.
          </p>
        </div>

        {sent ? (
          <div className="rounded-lg bg-[#B8E0EC]/35 border border-[#2F7D95]/30 p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0B2238] font-semibold text-sm">
              <CheckCircle2 className="h-5 w-5 text-[#2F7D95]" />
              {isFirebaseMode ? 'Check your inbox' : 'Reset link simulated'}
            </div>
            <p className="text-xs text-[#4A5D6E] leading-relaxed">
              {isFirebaseMode
                ? 'If an account matches that email address, password reset instructions have been sent.'
                : `In live Firebase mode, password reset instructions would be sent to ${email}.`}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {error && (
              <p className="rounded-md bg-rose-100/75 border border-rose-800/25 px-3.5 py-2.5 text-sm text-rose-900">
                {error}
              </p>
            )}
            <div>
              <label
                htmlFor="reset-email"
                className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
              >
                Email address
              </label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-4 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Send Reset Link
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-[#0B2238]/12">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-[#4A5D6E] hover:text-[#0B2238]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
};
