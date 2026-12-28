import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { BrandLogo } from '../../components/BrandLogo';
import { LOCATION_VERIFICATION_ENABLED } from '../../config/features';
import { useApp } from '../../context/AppContext';
import { BANGLADESH_DISTRICTS, COUNTRIES_AND_CITIES } from '../../data/mockData';
import { authService } from '../../services/authService';
import { LocationSimOutcome } from '../../types';
import { isValidEmail } from '../../utils/formatters';
import { compressAvatarFile } from '../../utils/imageCompress';

export const RegisterPage: React.FC = () => {
  const { register } = useApp();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2>(1);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | undefined>(undefined);
  const [avatarInfo, setAvatarInfo] = useState<string>('');
  const [compressingAvatar, setCompressingAvatar] = useState(false);
  const [country, setCountry] = useState('United Kingdom');
  const [city, setCity] = useState('London');
  const [homeDistrict, setHomeDistrict] = useState('Dhaka');
  const [aboutMe, setAboutMe] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Step 2: Simulated location permission & expatriate check
  const [simScenario, setSimScenario] = useState<LocationSimOutcome>('outside_bd');
  const [checkingLocation, setCheckingLocation] = useState(false);
  const [locationResult, setLocationResult] = useState<{
    eligible: boolean;
    detectedLocation: string;
    message: string;
    status: LocationSimOutcome;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const countryList = useMemo(() => Object.keys(COUNTRIES_AND_CITIES).sort(), []);
  const cityOptions = COUNTRIES_AND_CITIES[country]?.cities ?? [];

  const handleCountryChange = (value: string) => {
    setCountry(value);
    const nextCities = COUNTRIES_AND_CITIES[value]?.cities ?? [];
    setCity(nextCities[0] ?? '');
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressingAvatar(true);
    setAvatarInfo('');
    try {
      const result = await compressAvatarFile(file);
      setAvatarPreview(result.dataUrl);
      setAvatarInfo(`Compressed to ${Math.max(1, Math.round(result.byteSize / 1024))} KB`);
      setErrors((prev) => {
        const next = { ...prev };
        delete next.avatar;
        return next;
      });
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        avatar:
          err instanceof Error
            ? err.message
            : 'Unable to process this image. Please choose another file.',
      }));
    } finally {
      setCompressingAvatar(false);
    }
  };

  const validateStepOne = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = 'Please enter your full name.';
    if (!isValidEmail(email)) nextErrors.email = 'Please enter a valid email address.';
    if (password.length < 6) nextErrors.password = 'Password must be at least 6 characters.';
    if (confirmPassword !== password) nextErrors.confirmPassword = 'Passwords do not match.';
    if (!country) nextErrors.country = 'Select your current country.';
    if (!city.trim()) nextErrors.city = 'Select or enter your current city.';
    if (!homeDistrict) nextErrors.homeDistrict = 'Select your home district in Bangladesh.';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStepOne()) return;

    if (!LOCATION_VERIFICATION_ENABLED) {
      await handleCompleteRegistration();
      return;
    }

    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRunLocationCheck = async () => {
    setCheckingLocation(true);
    setLocationResult(null);
    const res = await authService.simulateLocationCheck(simScenario, country);
    setLocationResult(res);
    setCheckingLocation(false);
  };

  const handleCompleteRegistration = async () => {
    if (LOCATION_VERIFICATION_ENABLED && !locationResult) return;
    setSubmitting(true);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.submit;
      return next;
    });
    try {
      await register({
        fullName,
        email,
        password,
        avatarUrl: avatarPreview,
        country,
        countryCode: COUNTRIES_AND_CITIES[country]?.code ?? 'BD',
        city,
        homeDistrict,
        aboutMe,
        locationOutcome: LOCATION_VERIFICATION_ENABLED ? locationResult?.status : undefined,
      });
      navigate('/verify-email');
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        submit:
          err instanceof Error
            ? err.message
            : 'Unable to complete registration right now. Please try again.',
      }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] paper-surface px-4 py-10 sm:py-12">
      <div className="mx-auto max-w-2xl rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 p-6 sm:p-9">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#0B2238]/12">
          <div>
            <BrandLogo />
            <h1 className="mt-4 font-display text-2xl font-bold text-[#0B2238]">
              {!LOCATION_VERIFICATION_ENABLED
                ? 'Create your account'
                : step === 1
                  ? 'Create your expatriate profile'
                  : 'Initial location check'}
            </h1>
            <p className="mt-1 text-sm text-[#4A5D6E]">
              {!LOCATION_VERIFICATION_ENABLED
                ? 'Join fellow Bangladeshis around the world.'
                : step === 1
                  ? 'Join fellow Bangladeshis living outside Bangladesh.'
                  : 'Step 2 of 2 · Frontend demonstration of expatriate eligibility checking.'}
            </p>
          </div>
          {LOCATION_VERIFICATION_ENABLED && (
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#4A5D6E] shrink-0">
              <span className={step === 1 ? 'font-semibold text-[#0B2238]' : 'text-[#4A5D6E]'}>
                01 Profile
              </span>
              <span aria-hidden="true">/</span>
              <span className={step === 2 ? 'font-semibold text-[#0B2238]' : ''}>
                02 Location
              </span>
            </div>
          )}
        </div>

        {!LOCATION_VERIFICATION_ENABLED || step === 1 ? (
          <form onSubmit={handleContinue} className="mt-6 space-y-5" noValidate>
            {/* Profile picture preview & upload */}
            <div className="flex items-center gap-4">
              <Avatar name={fullName || 'Your Name'} src={avatarPreview} size="lg" />
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={compressingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2 text-xs font-semibold text-[#0B2238] hover:bg-[#0B2238]/6 disabled:opacity-60 transition-colors"
                  >
                    {compressingAvatar ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    {compressingAvatar
                      ? 'Compressing...'
                      : avatarPreview
                        ? 'Change Photo'
                        : 'Upload Profile Picture'}
                  </button>
                  {avatarPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarPreview(undefined);
                        setAvatarInfo('');
                      }}
                      className="rounded-md border border-[#0B2238]/20 px-3 py-2 text-xs font-medium text-[#4A5D6E] hover:text-rose-700 hover:border-rose-700/30 transition-colors"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <p className="mt-1 font-mono text-[11px] text-[#4A5D6E]">
                  {avatarInfo
                    ? `Optional · ${avatarInfo} (max 30 KB).`
                    : 'Optional. Automatically compressed to under 30 KB.'}
                </p>
                {errors.avatar && <p className="mt-1 text-xs text-rose-700">{errors.avatar}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="reg-name"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g., Tanvir Ahmed"
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                />
                {errors.fullName && <p className="mt-1 text-xs text-rose-700">{errors.fullName}</p>}
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                />
                {errors.email && <p className="mt-1 text-xs text-rose-700">{errors.email}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="reg-password"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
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
                {errors.password && <p className="mt-1 text-xs text-rose-700">{errors.password}</p>}
              </div>

              <div>
                <label
                  htmlFor="reg-confirm"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="reg-confirm"
                    type={showConfirm ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 pl-3.5 pr-10 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={showConfirm ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#4A5D6E] hover:text-[#0B2238]"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.confirmPassword && (
                  <p className="mt-1 text-xs text-rose-700">{errors.confirmPassword}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="reg-country"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Current Country
                </label>
                <select
                  id="reg-country"
                  value={country}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2.5 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
                >
                  {countryList.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {errors.country && <p className="mt-1 text-xs text-rose-700">{errors.country}</p>}
              </div>

              <div>
                <label
                  htmlFor="reg-city"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Current City
                </label>
                <select
                  id="reg-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2.5 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
                >
                  {cityOptions.map((ct) => (
                    <option key={ct} value={ct}>
                      {ct}
                    </option>
                  ))}
                </select>
                {errors.city && <p className="mt-1 text-xs text-rose-700">{errors.city}</p>}
              </div>

              <div>
                <label
                  htmlFor="reg-district"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Home District (BD)
                </label>
                <select
                  id="reg-district"
                  value={homeDistrict}
                  onChange={(e) => setHomeDistrict(e.target.value)}
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2.5 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
                >
                  {BANGLADESH_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                {errors.homeDistrict && (
                  <p className="mt-1 text-xs text-rose-700">{errors.homeDistrict}</p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-about"
                className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
              >
                About Me <span className="normal-case opacity-75">(optional)</span>
              </label>
              <textarea
                id="reg-about"
                rows={3}
                maxLength={280}
                value={aboutMe}
                onChange={(e) => setAboutMe(e.target.value)}
                placeholder="Share a short introduction — your interests, favorite foods from home, or what brings you here."
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
              />
              <p className="mt-1 font-mono text-[11px] text-[#4A5D6E] text-right tabular-nums">
                {aboutMe.length}/280
              </p>
            </div>

            {errors.submit && (
              <p className="rounded-md bg-rose-100/75 border border-rose-800/25 px-3.5 py-2.5 text-sm text-rose-900">
                {errors.submit}
              </p>
            )}

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-sm text-[#4A5D6E]">
                Already have an account?{' '}
                <Link
                  to="/login"
                  className="font-semibold text-[#0B2238] underline underline-offset-4 hover:text-[#2F7D95]"
                >
                  Sign in
                </Link>
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-6 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
              >
                {LOCATION_VERIFICATION_ENABLED ? (
                  <>
                    Continue to Location Check
                    <ArrowRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    Create Account
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="rounded-lg bg-[#E8E5D9]/75 border border-[#0B2238]/15 p-5 flex items-start gap-3.5">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-[#0B2238] text-[#B8E0EC] shrink-0">
                <MapPin className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-semibold text-[#0B2238]">
                  Why we ask for location access
                </h2>
                <p className="text-sm text-[#4A5D6E] leading-relaxed">
                  ProbashiBondhu is exclusively for Bangladeshi expatriates living abroad. We ask
                  for one-time location access during signup to run an initial expatriate
                  eligibility check. Exact coordinates are never shown on your profile.
                </p>
                <p className="font-mono text-[11px] text-[#4A5D6E]">
                  Frontend demonstration notice: Browser location alone does not securely verify
                  identity. Use the simulator below to preview each outcome.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
                Select simulated check outcome (demo only)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  { id: 'outside_bd' as const, label: `Outside Bangladesh (${country})` },
                  { id: 'inside_bd' as const, label: 'Inside Bangladesh' },
                  { id: 'denied' as const, label: 'Permission Denied' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSimScenario(opt.id);
                      setLocationResult(null);
                    }}
                    className={`rounded-md border px-3 py-2.5 text-xs font-medium text-left transition-colors ${
                      simScenario === opt.id
                        ? 'border-[#0B2238] bg-[#0B2238] text-[#E8E5D9]'
                        : 'border-[#0B2238]/20 bg-[#E8E5D9]/60 text-[#4A5D6E] hover:border-[#0B2238]/40'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={handleRunLocationCheck}
                disabled={checkingLocation}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-5 py-3 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
              >
                {checkingLocation ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking location (demo simulation)...
                  </>
                ) : (
                  <>
                    <MapPin className="h-4 w-4" />
                    Allow Location Access &amp; Check (Demo)
                  </>
                )}
              </button>
            </div>

            {locationResult && (
              <div
                className={`animate-fade-up rounded-lg border p-5 flex items-start gap-3.5 ${
                  locationResult.status === 'outside_bd'
                    ? 'bg-[#B8E0EC]/35 border-[#2F7D95]/35 text-[#0B2238]'
                    : locationResult.status === 'inside_bd'
                      ? 'bg-amber-100/70 border-amber-700/30 text-amber-950'
                      : 'bg-[#DCD7C6]/65 border-[#0B2238]/25 text-[#0B2238]'
                }`}
              >
                {locationResult.status === 'outside_bd' ? (
                  <CheckCircle2 className="h-5 w-5 text-[#2F7D95] shrink-0 mt-0.5" />
                ) : locationResult.status === 'inside_bd' ? (
                  <AlertTriangle className="h-5 w-5 text-amber-800 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="h-5 w-5 text-[#4A5D6E] shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <p className="text-sm font-semibold">{locationResult.detectedLocation}</p>
                  <p className="text-xs leading-relaxed opacity-90">{locationResult.message}</p>
                </div>
              </div>
            )}

            {errors.submit && (
              <p className="rounded-md bg-rose-100/75 border border-rose-800/25 px-3.5 py-2.5 text-sm text-rose-900">
                {errors.submit}
              </p>
            )}

            <div className="pt-4 border-t border-[#0B2238]/12 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-[#4A5D6E] hover:text-[#0B2238]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>

              {locationResult?.eligible ? (
                <button
                  type="button"
                  onClick={handleCompleteRegistration}
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-6 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Complete Registration
                </button>
              ) : (
                <span className="font-mono text-[11px] text-[#4A5D6E] text-right">
                  Run the simulated outside-Bangladesh check to proceed
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
