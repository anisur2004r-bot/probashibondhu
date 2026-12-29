import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Camera, Loader2, Save, Trash2 } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { VerificationBadge } from '../components/VerificationBadge';
import { useApp } from '../context/AppContext';
import { BANGLADESH_DISTRICTS, COUNTRIES_AND_CITIES } from '../data/mockData';
import { DEMO_MEMBER_USER } from '../services/authService';
import { getCountryFlag } from '../utils/formatters';
import { compressAvatarFile } from '../utils/imageCompress';

export const ProfileSettingsPage: React.FC = () => {
  const { user, isFirebaseMode, updateProfile, saveAvatar, removeAvatar } = useApp();
  const location = useLocation();
  const fileRef = useRef<HTMLInputElement>(null);

  const activeUser = user ?? DEMO_MEMBER_USER;
  const setupRequired = Boolean(
    isFirebaseMode &&
      (user?.profileInitialized === false ||
        (location.state as { setupRequired?: boolean } | null)?.setupRequired)
  );

  const countryList = useMemo(() => Object.keys(COUNTRIES_AND_CITIES).sort(), []);

  const defaultCountry = countryList.includes(activeUser.country)
    ? activeUser.country
    : 'United Kingdom';
  const defaultCity =
    activeUser.city || COUNTRIES_AND_CITIES[defaultCountry]?.cities[0] || 'London';
  const defaultDistrict = activeUser.homeDistrict || BANGLADESH_DISTRICTS[0] || 'Dhaka';

  const [fullName, setFullName] = useState(activeUser.fullName);
  const [country, setCountry] = useState(defaultCountry);
  const [city, setCity] = useState(defaultCity);
  const [homeDistrict, setHomeDistrict] = useState(defaultDistrict);
  const [aboutMe, setAboutMe] = useState(activeUser.aboutMe);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(activeUser.avatarUrl);

  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState('');
  const [formError, setFormError] = useState('');

  // Keep local form values in sync whenever live user profile loads or updates
  useEffect(() => {
    const nextCountry = countryList.includes(activeUser.country)
      ? activeUser.country
      : 'United Kingdom';
    const nextCity =
      activeUser.city || COUNTRIES_AND_CITIES[nextCountry]?.cities[0] || 'London';
    const nextDistrict = activeUser.homeDistrict || BANGLADESH_DISTRICTS[0] || 'Dhaka';
    setFullName(activeUser.fullName);
    setCountry(nextCountry);
    setCity(nextCity);
    setHomeDistrict(nextDistrict);
    setAboutMe(activeUser.aboutMe);
    setAvatarUrl(activeUser.avatarUrl);
  }, [
    countryList,
    activeUser.id,
    activeUser.fullName,
    activeUser.country,
    activeUser.city,
    activeUser.homeDistrict,
    activeUser.aboutMe,
    activeUser.avatarUrl,
  ]);

  const cityOptions = useMemo(() => {
    const base = COUNTRIES_AND_CITIES[country]?.cities ?? [];
    if (city && !base.includes(city)) return [city, ...base];
    return base;
  }, [country, city]);

  const handleCountryChange = (nextCountry: string) => {
    setCountry(nextCountry);
    const nextCities = COUNTRIES_AND_CITIES[nextCountry]?.cities ?? [];
    setCity(nextCities[0] ?? '');
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingAvatar(true);
    setFormError('');
    setAvatarStatus('');
    try {
      const compressed = await compressAvatarFile(file);
      const kb = Math.max(1, Math.round(compressed.byteSize / 1024));
      setAvatarUrl(compressed.dataUrl);
      if (isFirebaseMode && user?.profileInitialized) {
        await saveAvatar(compressed.dataUrl);
        setAvatarStatus(`Saved compressed thumbnail (${kb} KB).`);
      } else if (!isFirebaseMode) {
        await saveAvatar(compressed.dataUrl);
        setAvatarStatus(`Preview updated (${kb} KB).`);
      } else {
        setAvatarStatus(`Compressed to ${kb} KB — click Save Changes to finish profile setup.`);
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to update profile picture right now.'
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemovePhoto = async () => {
    setUploadingAvatar(true);
    setFormError('');
    setAvatarStatus('');
    try {
      if ((isFirebaseMode && user?.profileInitialized) || !isFirebaseMode) {
        await removeAvatar();
      }
      setAvatarUrl(undefined);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to remove profile picture.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (fullName.trim().length < 2) {
      setFormError('Full name must be at least 2 characters.');
      return;
    }
    if (!country || !city || !homeDistrict) {
      setFormError('Please select your current country, city, and home district.');
      return;
    }

    setSavingProfile(true);
    try {
      await updateProfile({
        fullName: fullName.trim(),
        country,
        countryCode: COUNTRIES_AND_CITIES[country]?.code ?? activeUser.countryCode,
        city,
        homeDistrict,
        aboutMe: aboutMe.trim(),
        avatarUrl,
      });
      setAvatarStatus('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSavingProfile(false);
    }
  };

  const previewCountryCode = COUNTRIES_AND_CITIES[country]?.code ?? activeUser.countryCode;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#0B2238]">Profile Settings</h1>
        <p className="mt-1 text-sm text-[#4A5D6E]">
          Update your name, profile photo, location, Bangladesh home district, and About Me bio.
        </p>
      </div>

      {setupRequired && (
        <div className="rounded-lg bg-amber-100/70 border border-amber-700/30 px-4 py-3 text-sm text-amber-950">
          Complete and save your profile details below to finish setting up your account.
        </div>
      )}

      {formError && (
        <div className="rounded-lg bg-rose-100/75 border border-rose-800/25 px-4 py-3 text-sm text-rose-900">
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Edit Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 space-y-5"
        >
          <div className="flex items-center gap-4">
            <Avatar name={fullName || activeUser.fullName} src={avatarUrl} size="lg" />
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2 text-xs font-semibold text-[#0B2238] hover:bg-[#0B2238]/6 disabled:opacity-60 transition-colors"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  {uploadingAvatar ? 'Updating...' : avatarUrl ? 'Change Photo' : 'Upload Photo'}
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={handleRemovePhoto}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#0B2238]/20 px-3 py-2 text-xs font-medium text-[#4A5D6E] hover:text-rose-700 hover:border-rose-700/30 disabled:opacity-60 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </div>
              <p className="mt-1 font-mono text-[11px] text-[#4A5D6E]">
                {avatarStatus || 'Automatically compressed to a thumbnail under 30 KB.'}
              </p>
            </div>
          </div>

          <div>
            <label
              htmlFor="prof-name"
              className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
            >
              Full Name
            </label>
            <input
              id="prof-name"
              type="text"
              maxLength={80}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="prof-country"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E] mb-1"
              >
                Current Country
              </label>
              <select
                id="prof-country"
                value={country}
                onChange={(e) => handleCountryChange(e.target.value)}
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
              >
                {countryList.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="prof-city"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E] mb-1"
              >
                Current City
              </label>
              <select
                id="prof-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
              >
                {cityOptions.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="prof-district"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E] mb-1"
              >
                Home District (BD)
              </label>
              <select
                id="prof-district"
                value={homeDistrict}
                onChange={(e) => setHomeDistrict(e.target.value)}
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
              >
                {BANGLADESH_DISTRICTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="prof-about"
              className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
            >
              About Me <span className="normal-case opacity-75">(optional)</span>
            </label>
            <textarea
              id="prof-about"
              rows={4}
              maxLength={280}
              value={aboutMe}
              onChange={(e) => setAboutMe(e.target.value)}
              className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
            />
            <p className="mt-1 font-mono text-[11px] text-[#4A5D6E] text-right tabular-nums">
              {aboutMe.length}/280
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-5 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
            >
              {savingProfile ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>

        {/* Live Public Card Preview */}
        <div className="lg:col-span-5 rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 space-y-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
            Public Profile Card Preview
          </p>
          <div className="rounded-lg border border-[#0B2238]/15 bg-[#E8E5D9]/75 p-5">
            <div className="flex items-start justify-between gap-3">
              <Avatar name={fullName || activeUser.fullName} src={avatarUrl} size="lg" />
              <span className="text-xl" aria-hidden="true">
                {getCountryFlag(previewCountryCode)}
              </span>
            </div>
            <div className="mt-4 flex items-center gap-1.5">
              <h2 className="font-display text-lg font-semibold text-[#0B2238]">
                {fullName || activeUser.fullName}
              </h2>
              {activeUser.verificationStatus === 'verified' && <VerificationBadge />}
            </div>
            <p className="mt-0.5 text-sm text-[#4A5D6E]">
              {city}, {country}
            </p>
            {homeDistrict && (
              <p className="mt-1 font-mono text-[11px] text-[#4A5D6E]">From {homeDistrict}</p>
            )}
            {aboutMe && (
              <p className="mt-3 text-sm text-[#0B2238]/85 leading-relaxed border-t border-[#0B2238]/12 pt-3">
                {aboutMe}
              </p>
            )}
          </div>
          <p className="font-mono text-[11px] text-[#4A5D6E]">
            Your email ({activeUser.email}) is kept private and is never shown publicly.
          </p>
        </div>
      </div>
    </div>
  );
};
