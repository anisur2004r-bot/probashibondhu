import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Camera, Loader2, LogOut, Save, Trash2 } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { VerificationBadge } from '../components/VerificationBadge';
import { useApp } from '../context/AppContext';
import { BANGLADESH_DISTRICTS, COUNTRIES_AND_CITIES } from '../data/mockData';
import { DEMO_MEMBER_USER } from '../services/authService';
import { getCountryFlag } from '../utils/formatters';
import { compressAvatarFile } from '../utils/imageCompress';

interface ProfileSettingsPageProps {
  defaultTab?: 'profile' | 'account' | 'privacy' | 'chat';
}

export const ProfileSettingsPage: React.FC<ProfileSettingsPageProps> = ({
  defaultTab = 'profile',
}) => {
  const { user, isFirebaseMode, updateProfile, updateSettings, saveAvatar, removeAvatar, logout } =
    useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const fileRef = useRef<HTMLInputElement>(null);

  const activeUser = user ?? DEMO_MEMBER_USER;
  const setupRequired = Boolean(
    isFirebaseMode &&
      (user?.profileInitialized === false ||
        (location.state as { setupRequired?: boolean } | null)?.setupRequired)
  );

  const countryList = useMemo(() => Object.keys(COUNTRIES_AND_CITIES).sort(), []);

  const [tab, setTab] = useState<'profile' | 'account' | 'privacy' | 'chat'>(defaultTab);
  const [fullName, setFullName] = useState(activeUser.fullName);
  const [country, setCountry] = useState(activeUser.country);
  const [city, setCity] = useState(activeUser.city);
  const [homeDistrict, setHomeDistrict] = useState(activeUser.homeDistrict);
  const [aboutMe, setAboutMe] = useState(activeUser.aboutMe);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(activeUser.avatarUrl);
  const [settingsState, setSettingsState] = useState(activeUser.settings);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState('');
  const [formError, setFormError] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);

  // Keep local form values in sync whenever live user profile loads or updates
  useEffect(() => {
    setFullName(activeUser.fullName);
    setCountry(activeUser.country);
    setCity(activeUser.city);
    setHomeDistrict(activeUser.homeDistrict);
    setAboutMe(activeUser.aboutMe);
    setAvatarUrl(activeUser.avatarUrl);
    setSettingsState(activeUser.settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeUser.id,
    activeUser.fullName,
    activeUser.country,
    activeUser.city,
    activeUser.homeDistrict,
    activeUser.aboutMe,
    activeUser.avatarUrl,
    activeUser.settings.showOnlineStatus,
    activeUser.settings.allowRandomChat,
    activeUser.settings.showHomeDistrict,
    activeUser.settings.emailDigest,
    activeUser.settings.chatSoundEnabled,
    activeUser.settings.preferredRegion,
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
      if (isFirebaseMode && user?.profileInitialized) {
        await removeAvatar();
      } else if (!isFirebaseMode) {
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
      });
      // If this was a Phase 1 account initializing its profile and had picked an avatar locally, save it now
      if (isFirebaseMode && user?.profileInitialized === false && avatarUrl) {
        try {
          await saveAvatar(avatarUrl);
        } catch {
          // Profile is already saved; avatar can be retried
        }
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveSettings = async () => {
    setFormError('');
    setSavingSettings(true);
    try {
      await updateSettings(settingsState);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleSetting = (key: keyof typeof settingsState) => {
    setSettingsState((prev) => ({
      ...prev,
      [key]: typeof prev[key] === 'boolean' ? !prev[key] : prev[key],
    }));
  };

  const previewCountryCode = COUNTRIES_AND_CITIES[country]?.code ?? activeUser.countryCode;

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#0B2238]">Profile &amp; Settings</h1>
        <p className="mt-1 text-sm text-[#4A5D6E]">
          {isFirebaseMode
            ? 'Manage your public member profile and private account preferences.'
            : 'Preview profile updates and adjust your privacy and chat availability preferences.'}
        </p>
      </div>

      {setupRequired && (
        <div className="rounded-lg bg-amber-100/70 border border-amber-700/30 px-4 py-3 text-sm text-amber-950">
          Complete and save your profile details below to unlock the Member Directory.
        </div>
      )}

      {formError && (
        <div className="rounded-lg bg-rose-100/75 border border-rose-800/25 px-4 py-3 text-sm text-rose-900">
          {formError}
        </div>
      )}

      {/* Interactive Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-[#DCD7C6] w-fit">
        {[
          { id: 'profile' as const, label: 'Edit Profile' },
          { id: 'privacy' as const, label: 'Privacy' },
          { id: 'chat' as const, label: 'Chat Availability' },
          { id: 'account' as const, label: 'Account' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-1.5 rounded-sm font-mono text-[11px] uppercase tracking-wider transition-colors whitespace-nowrap ${
              tab === item.id
                ? 'bg-[#0B2238] text-[#E8E5D9]'
                : 'text-[#4A5D6E] hover:text-[#0B2238]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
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
              {settingsState.showHomeDistrict && homeDistrict ? (
                <p className="mt-1 font-mono text-[11px] text-[#4A5D6E]">From {homeDistrict}</p>
              ) : (
                <p className="mt-1 font-mono text-[11px] text-[#4A5D6E]/70 italic">
                  Home district hidden
                </p>
              )}
              {aboutMe && (
                <p className="mt-3 text-sm text-[#0B2238]/85 leading-relaxed border-t border-[#0B2238]/12 pt-3">
                  {aboutMe}
                </p>
              )}
            </div>
            <p className="font-mono text-[11px] text-[#4A5D6E]">
              Your private email ({activeUser.email}) is never displayed on your public profile.
            </p>
          </div>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="max-w-2xl rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 space-y-5">
          <h2 className="font-display text-lg font-semibold text-[#0B2238]">Privacy Settings</h2>
          {[
            {
              key: 'showOnlineStatus' as const,
              title: 'Show online status in Random Chat',
              desc: 'Allow matched members to see when you are actively available.',
            },
            {
              key: 'showHomeDistrict' as const,
              title: 'Display home district in Bangladesh',
              desc: 'Helps fellow expatriates from your home district recognize and connect with you.',
            },
            {
              key: 'emailDigest' as const,
              title: 'Receive community announcement emails',
              desc: 'Occasional platform updates and safety reminders.',
            },
          ].map((row) => (
            <div
              key={row.key}
              className="flex items-start justify-between gap-4 py-3 border-b border-[#0B2238]/10 last:border-b-0"
            >
              <div>
                <p className="text-sm font-medium text-[#0B2238]">{row.title}</p>
                <p className="text-xs text-[#4A5D6E] mt-0.5">{row.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settingsState[row.key])}
                onClick={() => toggleSetting(row.key)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  settingsState[row.key] ? 'bg-[#0B2238]' : 'bg-[#0B2238]/25'
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 transform rounded-full bg-[#E8E5D9] transition-transform ${
                    settingsState[row.key] ? 'translate-x-5.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          ))}
          <div className="pt-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-5 py-2.5 font-nav text-[18px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
            >
              {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Privacy Preferences
            </button>
          </div>
        </div>
      )}

      {tab === 'chat' && (
        <div className="max-w-2xl rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 space-y-5">
          <h2 className="font-display text-lg font-semibold text-[#0B2238]">
            Chat Availability Settings
          </h2>

          <div className="flex items-start justify-between gap-4 py-2">
            <div>
              <p className="text-sm font-medium text-[#0B2238]">Available for Random Chat</p>
              <p className="text-xs text-[#4A5D6E] mt-0.5">
                When paused, you will not be paired with new chat partners.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settingsState.allowRandomChat}
              onClick={() => toggleSetting('allowRandomChat')}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                settingsState.allowRandomChat ? 'bg-[#0B2238]' : 'bg-[#0B2238]/25'
              }`}
            >
              <span
                className={`inline-block h-4.5 w-4.5 transform rounded-full bg-[#E8E5D9] transition-transform ${
                  settingsState.allowRandomChat ? 'translate-x-5.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="pt-2 border-t border-[#0B2238]/10">
            <label
              htmlFor="pref-region"
              className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
            >
              Preferred Region
            </label>
            <select
              id="pref-region"
              value={settingsState.preferredRegion}
              onChange={(e) =>
                setSettingsState((prev) => ({ ...prev, preferredRegion: e.target.value }))
              }
              className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3.5 py-2.5 text-sm text-[#0B2238]"
            >
              <option>Global (All Countries)</option>
              <option>Europe</option>
              <option>North America</option>
              <option>Middle East</option>
              <option>Asia-Pacific</option>
            </select>
          </div>

          <div className="pt-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-5 py-2.5 font-nav text-[18px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
            >
              {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Chat Settings
            </button>
          </div>
        </div>
      )}

      {tab === 'account' && (
        <div className="max-w-2xl rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 space-y-6">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0B2238]">Account Details</h2>
            <p className="text-xs text-[#4A5D6E] mt-1">
              Account credentials remain private and are never shown to other members.
            </p>
          </div>

          <dl className="divide-y divide-[#0B2238]/10 text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="font-mono text-xs text-[#4A5D6E]">Email Address</dt>
              <dd className="font-medium text-[#0B2238]">{activeUser.email}</dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="font-mono text-xs text-[#4A5D6E]">Email Verification</dt>
              <dd className="font-medium text-[#0B2238]">
                {activeUser.emailVerified
                  ? isFirebaseMode
                    ? 'Verified'
                    : 'Verified (Demo)'
                  : 'Pending'}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="font-mono text-xs text-[#4A5D6E]">Expatriate Verification</dt>
              <dd className="font-medium text-[#0B2238] capitalize">
                {isFirebaseMode
                  ? activeUser.verificationStatus
                  : `${activeUser.verificationStatus} (Demo)`}
              </dd>
            </div>
          </dl>

          <div className="pt-4 border-t border-[#0B2238]/12 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[#0B2238]">Sign out of this browser</p>
              <p className="text-xs text-[#4A5D6E]">
                {isFirebaseMode
                  ? 'End your current signed-in session.'
                  : 'End the current local demo session.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLogoutOpen(true)}
              className="inline-flex items-center gap-2 rounded-md border border-rose-800/30 px-4 py-2 font-nav text-base tracking-[0.08em] text-rose-800 hover:bg-rose-100/60 transition-colors shrink-0"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      )}

      <Modal
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        title="Confirm Logout"
        description={
          isFirebaseMode
            ? 'Are you sure you want to sign out of ProbashiBondhu?'
            : 'Are you sure you want to sign out of your ProbashiBondhu demo session?'
        }
        maxWidth="sm"
      >
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => setLogoutOpen(false)}
            className="rounded-md border border-[#0B2238]/25 px-4 py-2 text-sm font-medium text-[#0B2238]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              logout();
              setLogoutOpen(false);
              navigate('/');
            }}
            className="rounded-md bg-[#0B2238] px-4 py-2 font-nav text-base tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954]"
          >
            Sign Out
          </button>
        </div>
      </Modal>
    </div>
  );
};
