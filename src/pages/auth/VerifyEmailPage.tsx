import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, MailCheck, RefreshCw } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';

export const VerifyEmailPage: React.FC = () => {
  const {
    user,
    isFirebaseMode,
    markEmailVerified,
    refreshEmailVerification,
    resendVerificationEmail,
  } = useApp();
  const navigate = useNavigate();

  const [code, setCode] = useState('482910');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');

  const handleVerifyDemoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const ok = await authService.verifyEmailCode(code);
    setLoading(false);
    if (!ok) {
      setError('Enter at least 4 characters (demo code 482910 works).');
      return;
    }
    markEmailVerified();
    navigate('/registration-success');
  };

  const handleCheckFirebaseVerification = async () => {
    setLoading(true);
    setError('');
    try {
      const verified = await refreshEmailVerification();
      if (verified) {
        navigate('/registration-success');
      } else {
        setError('Your email is not verified yet. Open the verification link in your inbox first.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check verification status.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError('');
    try {
      await resendVerificationEmail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend email right now.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center paper-surface px-4 py-12">
      <div className="w-full max-w-md rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 p-7 sm:p-8">
        <BrandLogo />
        <div className="mt-6 inline-flex h-11 w-11 items-center justify-center rounded-md bg-[#0B2238] text-[#B8E0EC]">
          <MailCheck className="h-5.5 w-5.5" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#0B2238]">Verify your email</h1>
        <p className="mt-1.5 text-sm text-[#4A5D6E] leading-relaxed">
          {isFirebaseMode
            ? 'We sent a verification link to '
            : 'We simulated sending a confirmation code to '}
          <span className="font-medium text-[#0B2238]">
            {user?.email ?? 'your registered email'}
          </span>
          {isFirebaseMode
            ? '. Click the link in your inbox, then press the button below.'
            : '. Use the pre-filled demo code below to continue.'}
        </p>

        {error && (
          <p className="mt-4 rounded-md bg-rose-100/75 border border-rose-800/25 px-3.5 py-2 text-xs text-rose-900">
            {error}
          </p>
        )}

        {isFirebaseMode ? (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={handleCheckFirebaseVerification}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-4 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              I Have Verified My Email
            </button>
          </div>
        ) : (
          <form onSubmit={handleVerifyDemoCode} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="verify-code"
                className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
              >
                Verification code (Preview)
              </label>
              <input
                id="verify-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 font-mono text-base tracking-[0.2em] text-center text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-4 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Verify &amp; Continue
            </button>
          </form>
        )}

        <div className="mt-5 flex items-center justify-between font-mono text-[11px] text-[#4A5D6E]">
          <button
            type="button"
            disabled={resending}
            onClick={handleResend}
            className="font-medium text-[#0B2238] underline underline-offset-4 hover:text-[#2F7D95] disabled:opacity-50"
          >
            {resending ? 'Sending...' : 'Resend email'}
          </button>
          <Link to="/dashboard" className="hover:text-[#0B2238]">
            Skip for now
          </Link>
        </div>
      </div>
    </div>
  );
};
