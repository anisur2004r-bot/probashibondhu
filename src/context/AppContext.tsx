import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  INITIAL_MEMBERS,
  INITIAL_NOTIFICATIONS,
  INITIAL_REPORTED_ACCOUNTS,
  INITIAL_VERIFICATION_REQUESTS,
} from '../data/mockData';
import { LOCATION_VERIFICATION_ENABLED } from '../config/features';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import {
  authService,
  buildCurrentUserFromFirebase,
  DEFAULT_USER_SETTINGS,
  DEMO_ADMIN_USER,
  RegisterPayload,
} from '../services/authService';
import {
  memberService,
  type MyProfileResponse,
  type PlatformStats,
} from '../services/memberService';
import { storageService } from '../services/storageService';
import {
  CurrentUser,
  Member,
  NotificationItem,
  ReportedAccount,
  ToastMessage,
  UserSettings,
  VerificationRequest,
} from '../types';

interface AppContextValue {
  user: CurrentUser | null;
  authLoading: boolean;
  isFirebaseMode: boolean;
  members: Member[];
  membersLoading: boolean;
  membersError: string | null;
  platformStats: PlatformStats | null;
  notifications: NotificationItem[];
  verificationRequests: VerificationRequest[];
  reportedAccounts: ReportedAccount[];
  toasts: ToastMessage[];
  unreadCount: number;
  // Auth
  login: (email: string, password: string) => Promise<CurrentUser>;
  loginAsDemoAdmin: () => void;
  register: (payload: RegisterPayload) => Promise<CurrentUser>;
  logout: () => Promise<void>;
  markEmailVerified: () => void;
  refreshEmailVerification: () => Promise<boolean>;
  resendVerificationEmail: () => Promise<void>;
  // Profile, Avatar, Settings & Directory
  refreshMembers: () => Promise<void>;
  updateProfile: (updates: Partial<CurrentUser>) => Promise<void>;
  updateSettings: (updates: Partial<UserSettings>) => Promise<void>;
  saveAvatar: (dataUrl: string) => Promise<void>;
  removeAvatar: () => Promise<void>;
  toggleOnlineForChat: () => void;
  // Notifications
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  // Admin actions
  toggleSuspendMember: (memberId: string) => void;
  reviewVerification: (requestId: string, decision: 'approved' | 'rejected') => void;
  resolveReport: (reportId: string, status: 'resolved' | 'dismissed', suspendUser?: boolean) => void;
  // Toasts
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function mergeRemoteProfileIntoUser(
  base: CurrentUser,
  remote: MyProfileResponse
): CurrentUser {
  if (!remote.exists || !remote.publicProfile) {
    return {
      ...base,
      email: remote.email ?? base.email,
      emailVerified: remote.emailVerified ?? base.emailVerified,
      profileInitialized: false,
    };
  }

  const pub = remote.publicProfile;
  const priv = remote.privateProfile;
  const joinedAt = typeof pub.joinedAt === 'number' ? pub.joinedAt : Date.now();
  const avatarDataUrl = remote.avatarDataUrl ?? undefined;

  if (remote.uid) {
    memberService.setCachedAvatar(remote.uid, remote.avatarDataUrl ?? null);
  }

  return {
    ...base,
    fullName: pub.fullName || base.fullName,
    email: priv?.email || remote.email || base.email,
    avatarUrl: avatarDataUrl,
    avatarTone: pub.avatarTone || base.avatarTone,
    hasAvatar: Boolean(pub.hasAvatar),
    country: pub.country || base.country,
    countryCode: pub.countryCode || base.countryCode,
    city: pub.city || base.city,
    // Keep private homeDistrict on CurrentUser so owner can edit it even if hidden publicly
    homeDistrict: priv?.homeDistrict || pub.homeDistrict || base.homeDistrict,
    aboutMe: pub.aboutMe ?? '',
    joinedAt,
    joinedDate: new Date(joinedAt).toISOString().slice(0, 10),
    verificationStatus: pub.verificationStatus ?? 'pending',
    accountStatus: pub.accountStatus ?? 'active',
    emailVerified: Boolean(remote.emailVerified ?? pub.emailVerified ?? base.emailVerified),
    profileInitialized: true,
    locationCheckStatus: priv?.locationCheckStatus ?? 'pending',
    settings: priv?.settings ?? DEFAULT_USER_SETTINGS,
  };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<CurrentUser | null>(() =>
    isFirebaseConfigured ? null : storageService.get<CurrentUser | null>('current_user', null)
  );
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);

  const [members, setMembers] = useState<Member[]>(() =>
    isFirebaseConfigured ? [] : storageService.get<Member[]>('members', INITIAL_MEMBERS)
  );
  const [membersLoading, setMembersLoading] = useState<boolean>(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [platformStats, setPlatformStats] = useState<PlatformStats | null>(null);

  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    storageService.get<NotificationItem[]>('notifications', INITIAL_NOTIFICATIONS)
  );
  const [verificationRequests, setVerificationRequests] = useState<VerificationRequest[]>(() =>
    storageService.get<VerificationRequest[]>('verifications', INITIAL_VERIFICATION_REQUESTS)
  );
  const [reportedAccounts, setReportedAccounts] = useState<ReportedAccount[]>(() =>
    storageService.get<ReportedAccount[]>('reports', INITIAL_REPORTED_ACCOUNTS)
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const hydrateUserProfile = useCallback(async (baseUser: CurrentUser): Promise<CurrentUser> => {
    try {
      const remote = await memberService.fetchMyProfile();
      return mergeRemoteProfileIntoUser(baseUser, remote);
    } catch {
      return { ...baseUser, profileInitialized: baseUser.profileInitialized ?? false };
    }
  }, []);

  const refreshMembers = useCallback(async () => {
    if (!isFirebaseConfigured) return;
    setMembersLoading(true);
    setMembersError(null);
    try {
      const list = await memberService.listActiveMembers();
      setMembers(list);
    } catch (err) {
      setMembersError(
        err instanceof Error
          ? err.message
          : 'Unable to load the member directory right now. Please try again.'
      );
    } finally {
      setMembersLoading(false);
    }
  }, []);

  const refreshGlobalStats = useCallback(async () => {
    if (!isFirebaseConfigured) return;
    const stats = await memberService.getGlobalStats();
    if (stats) setPlatformStats(stats);
  }, []);

  // Subscribe to real Firebase Auth state when configured
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser || fbUser.isAnonymous) {
        setUser(null);
        setAuthLoading(false);
        return;
      }
      try {
        const base = await buildCurrentUserFromFirebase(fbUser);
        const hydrated = await hydrateUserProfile(base);
        setUser(hydrated);
      } catch {
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, [hydrateUserProfile]);

  // Load live public member directory & stats for both logged-out and logged-in visitors
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    refreshGlobalStats();
    refreshMembers();
  }, [
    user?.id,
    user?.emailVerified,
    user?.accountStatus,
    user?.profileInitialized,
    refreshMembers,
    refreshGlobalStats,
  ]);

  // Only persist demo state in localStorage when Firebase is not configured
  useEffect(() => {
    if (!isFirebaseConfigured) {
      storageService.set('current_user', user);
    }
  }, [user]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      storageService.set('members', members);
    }
  }, [members]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      storageService.set('notifications', notifications);
    }
  }, [notifications]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      storageService.set('verifications', verificationRequests);
    }
  }, [verificationRequests]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      storageService.set('reports', reportedAccounts);
    }
  }, [reportedAccounts]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const authenticated = await authService.login(email, password);
      const nextUser = isFirebaseConfigured
        ? await hydrateUserProfile(authenticated)
        : authenticated;
      setUser(nextUser);
      if (isFirebaseConfigured) {
        refreshMembers();
        refreshGlobalStats();
      }
      addToast({
        type: 'success',
        title: `Welcome back, ${nextUser.fullName.split(' ')[0]}`,
        description: isFirebaseConfigured
          ? 'Signed in with Firebase Authentication.'
          : 'Signed in to the local preview session.',
      });
      return nextUser;
    },
    [addToast, hydrateUserProfile]
  );

  const loginAsDemoAdmin = useCallback(() => {
    if (isFirebaseConfigured) return;
    setUser(DEMO_ADMIN_USER);
    addToast({
      type: 'info',
      title: 'Admin preview session active',
      description: 'Viewing the separate ProbashiBondhu administration interface.',
    });
  }, [addToast]);

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const newUser = await authService.register(payload);

      if (isFirebaseConfigured) {
        try {
          const initialized = await memberService.initProfile({
            fullName: payload.fullName.trim(),
            country: payload.country,
            countryCode: payload.countryCode,
            city: payload.city,
            homeDistrict: payload.homeDistrict,
            aboutMe: payload.aboutMe?.trim() || '',
            avatarDataUrl: payload.avatarUrl,
          });
          const merged = mergeRemoteProfileIntoUser(newUser, {
            exists: true,
            uid: initialized.uid,
            email: newUser.email,
            emailVerified: newUser.emailVerified,
            publicProfile: initialized.publicProfile,
            privateProfile: initialized.privateProfile,
            avatarDataUrl: initialized.avatarDataUrl,
          });
          setUser(merged);
          refreshGlobalStats();
          return merged;
        } catch (err) {
          setUser({
            ...newUser,
            avatarUrl: payload.avatarUrl,
            profileInitialized: false,
          });
          addToast({
            type: 'warning',
            title: 'Account created, profile sync pending',
            description:
              err instanceof Error
                ? err.message
                : 'Please save your profile once signed in.',
          });
          return newUser;
        }
      }

      // Local demo mode
      setUser(newUser);
      setMembers((prev) => [
        {
          id: newUser.id,
          fullName: newUser.fullName,
          avatarUrl: newUser.avatarUrl,
          avatarTone: newUser.avatarTone,
          country: newUser.country,
          countryCode: newUser.countryCode,
          city: newUser.city,
          homeDistrict: newUser.homeDistrict,
          aboutMe:
            newUser.aboutMe || 'New member connecting with fellow Bangladeshis around the world.',
          joinedDate: newUser.joinedDate,
          verificationStatus: newUser.verificationStatus,
          accountStatus: 'active',
          isOnlineForChat: true,
          languages: ['Bangla', 'English'],
        },
        ...prev,
      ]);

      if (newUser.verificationStatus === 'pending') {
        setVerificationRequests((prev) => [
          {
            id: `vr-${Date.now()}`,
            memberId: newUser.id,
            fullName: newUser.fullName,
            avatarUrl: newUser.avatarUrl,
            avatarTone: newUser.avatarTone,
            country: newUser.country,
            countryCode: newUser.countryCode,
            city: newUser.city,
            homeDistrict: newUser.homeDistrict,
            submittedDate: newUser.joinedDate,
            locationCheckResult: LOCATION_VERIFICATION_ENABLED
              ? 'Outside Bangladesh (Demo)'
              : 'Profile Submitted',
            status: 'pending',
            notes: 'Submitted during registration onboarding.',
          },
          ...prev,
        ]);
      }

      setNotifications((prev) => [
        {
          id: `n-${Date.now()}`,
          category: 'welcome',
          title: `Welcome aboard, ${newUser.fullName.split(' ')[0]}`,
          message: 'Your ProbashiBondhu profile has been created in this local preview.',
          timestamp: new Date().toISOString(),
          read: false,
          actionUrl: '/verify-email',
          actionLabel: 'Verify Email',
        },
        ...prev,
      ]);
      return newUser;
    },
    [addToast, refreshGlobalStats]
  );

  const logout = useCallback(async () => {
    await authService.logout();
    setUser(null);
    if (isFirebaseConfigured) {
      refreshMembers();
    }
    addToast({
      type: 'info',
      title: 'Signed out',
      description: isFirebaseConfigured
        ? 'Your Firebase session has ended.'
        : 'Your local preview session has ended.',
    });
  }, [addToast, refreshMembers]);

  const markEmailVerified = useCallback(() => {
    setUser((prev) => (prev ? { ...prev, emailVerified: true } : null));
    addToast({
      type: 'success',
      title: 'Email verified',
      description: isFirebaseConfigured
        ? 'Your email verification status has been confirmed.'
        : 'Your email verification status has been updated locally.',
    });
  }, [addToast]);

  const refreshEmailVerification = useCallback(async () => {
    if (!isFirebaseConfigured) return false;
    const verified = await authService.refreshEmailVerification();
    if (verified) {
      try {
        await memberService.syncEmailVerified();
      } catch {
        // Profile sync will retry automatically on next /api/profile/me load
      }
      if (auth?.currentUser) {
        try {
          const base = await buildCurrentUserFromFirebase(auth.currentUser);
          const hydrated = await hydrateUserProfile({ ...base, emailVerified: true });
          setUser(hydrated);
        } catch {
          setUser((prev) => (prev ? { ...prev, emailVerified: true } : null));
        }
      } else {
        setUser((prev) => (prev ? { ...prev, emailVerified: true } : null));
      }
      await refreshMembers();
      addToast({
        type: 'success',
        title: 'Email verified',
        description: 'Thank you for confirming your email address.',
      });
    } else {
      addToast({
        type: 'warning',
        title: 'Email not verified yet',
        description: 'Click the link in your inbox, then check again.',
      });
    }
    return verified;
  }, [addToast, hydrateUserProfile, refreshMembers]);

  const resendVerificationEmail = useCallback(async () => {
    await authService.resendVerificationEmail();
    addToast({
      type: 'info',
      title: isFirebaseConfigured ? 'Verification email sent' : 'Verification email simulated',
      description: isFirebaseConfigured
        ? 'Please check your inbox and spam folder.'
        : 'Use code 482910 to continue in preview mode.',
    });
  }, [addToast]);

  const updateProfile = useCallback(
    async (updates: Partial<CurrentUser>) => {
      if (!user) return;

      if (isFirebaseConfigured) {
        const nextFullName = (updates.fullName ?? user.fullName).trim();
        const nextCountry = updates.country ?? user.country;
        const nextCountryCode = updates.countryCode ?? user.countryCode;
        const nextCity = updates.city ?? user.city;
        const nextDistrict = updates.homeDistrict ?? user.homeDistrict;
        const nextAboutMe = (updates.aboutMe ?? user.aboutMe).trim();

        if (!user.profileInitialized) {
          const validDataAvatar =
            typeof updates.avatarUrl === 'string' && updates.avatarUrl.startsWith('data:image/')
              ? updates.avatarUrl
              : undefined;
          const initialized = await memberService.initProfile({
            fullName: nextFullName,
            country: nextCountry,
            countryCode: nextCountryCode,
            city: nextCity,
            homeDistrict: nextDistrict,
            aboutMe: nextAboutMe,
            avatarDataUrl: validDataAvatar,
          });
          setUser((prev) =>
            prev
              ? mergeRemoteProfileIntoUser(prev, {
                  exists: true,
                  uid: initialized.uid,
                  email: prev.email,
                  emailVerified: prev.emailVerified,
                  publicProfile: initialized.publicProfile,
                  privateProfile: initialized.privateProfile,
                  avatarDataUrl: initialized.avatarDataUrl,
                })
              : null
          );
          await refreshGlobalStats();
        } else {
          const res = await memberService.updateMyProfile({
            fullName: nextFullName,
            country: nextCountry,
            countryCode: nextCountryCode,
            city: nextCity,
            homeDistrict: nextDistrict,
            aboutMe: nextAboutMe,
          });
          setUser((prev) =>
            prev
              ? mergeRemoteProfileIntoUser(prev, {
                  exists: true,
                  uid: res.uid,
                  email: prev.email,
                  emailVerified: prev.emailVerified,
                  publicProfile: res.publicProfile,
                  privateProfile: res.privateProfile,
                  avatarDataUrl: prev.avatarUrl ?? null,
                })
              : null
          );
        }

        if (user.emailVerified && user.accountStatus === 'active') {
          await refreshMembers();
        }
        addToast({
          type: 'success',
          title: 'Profile updated',
          description: 'Your changes have been saved.',
        });
        return;
      }

      // Local demo mode
      setUser((prev) => {
        if (!prev) return null;
        const next = { ...prev, ...updates };
        setMembers((list) =>
          list.map((m) =>
            m.id === prev.id
              ? {
                  ...m,
                  fullName: next.fullName,
                  avatarUrl: next.avatarUrl,
                  aboutMe: next.aboutMe,
                  country: next.country,
                  countryCode: next.countryCode,
                  city: next.city,
                  homeDistrict: next.homeDistrict,
                  isOnlineForChat: next.isOnlineForChat,
                }
              : m
          )
        );
        return next;
      });
      addToast({
        type: 'success',
        title: 'Profile updated',
        description: 'Changes are saved for this preview session.',
      });
    },
    [addToast, refreshGlobalStats, refreshMembers, user]
  );

  const updateSettings = useCallback(
    async (updates: Partial<UserSettings>) => {
      if (!user) return;
      const nextSettings = { ...user.settings, ...updates };

      if (isFirebaseConfigured && user.profileInitialized) {
        const res = await memberService.saveMySettings(nextSettings);
        setUser((prev) =>
          prev
            ? {
                ...prev,
                settings: res.settings,
                isOnlineForChat:
                  updates.allowRandomChat !== undefined
                    ? updates.allowRandomChat
                    : prev.isOnlineForChat,
              }
            : null
        );
        if (updates.showHomeDistrict !== undefined && user.emailVerified && user.accountStatus === 'active') {
          await refreshMembers();
        }
        addToast({
          type: 'success',
          title: 'Settings saved',
          description: 'Your privacy and chat preferences have been updated.',
        });
        return;
      }

      setUser((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          settings: nextSettings,
          isOnlineForChat:
            updates.allowRandomChat !== undefined ? updates.allowRandomChat : prev.isOnlineForChat,
        };
      });
      addToast({
        type: 'success',
        title: 'Settings saved',
        description: 'Preferences updated for this session.',
      });
    },
    [addToast, refreshMembers, user]
  );

  const saveAvatar = useCallback(
    async (dataUrl: string) => {
      if (!user) return;
      if (isFirebaseConfigured) {
        if (!user.profileInitialized) {
          const initialized = await memberService.initProfile({
            fullName: user.fullName.trim() || 'Member',
            country: user.country || 'United Kingdom',
            countryCode: user.countryCode || 'GB',
            city: user.city || 'London',
            homeDistrict: user.homeDistrict || 'Dhaka',
            aboutMe: user.aboutMe?.trim() || '',
            avatarDataUrl: dataUrl,
          });
          memberService.setCachedAvatar(initialized.uid, dataUrl);
          setUser((prev) =>
            prev
              ? mergeRemoteProfileIntoUser(prev, {
                  exists: true,
                  uid: initialized.uid,
                  email: prev.email,
                  emailVerified: prev.emailVerified,
                  publicProfile: initialized.publicProfile,
                  privateProfile: initialized.privateProfile,
                  avatarDataUrl: initialized.avatarDataUrl ?? dataUrl,
                })
              : null
          );
          await refreshGlobalStats();
          await refreshMembers();
        } else {
          await memberService.uploadAvatar(dataUrl);
          memberService.setCachedAvatar(user.id, dataUrl);
          setUser((prev) => (prev ? { ...prev, avatarUrl: dataUrl, hasAvatar: true } : null));
          setMembers((prev) =>
            prev.map((m) => (m.id === user.id ? { ...m, avatarUrl: dataUrl, hasAvatar: true } : m))
          );
        }
        addToast({
          type: 'success',
          title: 'Profile picture updated',
          description: 'Your compressed thumbnail is now live.',
        });
        return;
      }
      setUser((prev) => (prev ? { ...prev, avatarUrl: dataUrl, hasAvatar: true } : null));
      addToast({ type: 'success', title: 'Profile picture updated (Preview)' });
    },
    [addToast, refreshGlobalStats, refreshMembers, user]
  );

  const removeAvatar = useCallback(async () => {
    if (!user) return;
    if (isFirebaseConfigured) {
      await memberService.deleteAvatar();
      memberService.setCachedAvatar(user.id, null);
      setUser((prev) => (prev ? { ...prev, avatarUrl: undefined, hasAvatar: false } : null));
      setMembers((prev) =>
        prev.map((m) => (m.id === user.id ? { ...m, avatarUrl: undefined, hasAvatar: false } : m))
      );
      addToast({
        type: 'info',
        title: 'Profile picture removed',
        description: 'Your initials avatar is shown instead.',
      });
      return;
    }
    setUser((prev) => (prev ? { ...prev, avatarUrl: undefined, hasAvatar: false } : null));
    addToast({ type: 'info', title: 'Profile picture removed (Preview)' });
  }, [addToast, user]);

  const toggleOnlineForChat = useCallback(() => {
    setUser((prev) => {
      if (!prev) return null;
      const nextOnline = !prev.isOnlineForChat;
      addToast({
        type: 'info',
        title: nextOnline ? 'Available for Random Chat' : 'Paused Random Chat availability',
      });
      return {
        ...prev,
        isOnlineForChat: nextOnline,
        settings: { ...prev.settings, allowRandomChat: nextOnline },
      };
    });
  }, [addToast]);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    addToast({ type: 'success', title: 'All notifications marked as read' });
  }, [addToast]);

  const toggleSuspendMember = useCallback(
    (memberId: string) => {
      setMembers((prev) =>
        prev.map((m) => {
          if (m.id !== memberId) return m;
          const nextStatus = m.accountStatus === 'suspended' ? 'active' : 'suspended';
          addToast({
            type: nextStatus === 'suspended' ? 'warning' : 'success',
            title: nextStatus === 'suspended' ? 'Account suspended (Demo)' : 'Account restored (Demo)',
            description: `${m.fullName} is now ${nextStatus}.`,
          });
          return {
            ...m,
            accountStatus: nextStatus,
            isOnlineForChat: nextStatus === 'active' ? m.isOnlineForChat : false,
          };
        })
      );
    },
    [addToast]
  );

  const reviewVerification = useCallback(
    (requestId: string, decision: 'approved' | 'rejected') => {
      let memberId = '';
      let memberName = '';
      setVerificationRequests((prev) =>
        prev.map((req) => {
          if (req.id !== requestId) return req;
          memberId = req.memberId;
          memberName = req.fullName;
          return { ...req, status: decision };
        })
      );
      if (memberId) {
        setMembers((prev) =>
          prev.map((m) =>
            m.id === memberId
              ? { ...m, verificationStatus: decision === 'approved' ? 'verified' : 'unverified' }
              : m
          )
        );
      }
      addToast({
        type: decision === 'approved' ? 'success' : 'warning',
        title: decision === 'approved' ? 'Verification approved' : 'Verification rejected',
        description: memberName ? `Updated status for ${memberName}.` : undefined,
      });
    },
    [addToast]
  );

  const resolveReport = useCallback(
    (reportId: string, status: 'resolved' | 'dismissed', suspendUser = false) => {
      let targetMemberId = '';
      setReportedAccounts((prev) =>
        prev.map((r) => {
          if (r.id !== reportId) return r;
          targetMemberId = r.reportedMemberId;
          return { ...r, status };
        })
      );
      if (suspendUser && targetMemberId) {
        setMembers((prev) =>
          prev.map((m) =>
            m.id === targetMemberId ? { ...m, accountStatus: 'suspended', isOnlineForChat: false } : m
          )
        );
      }
      addToast({
        type: status === 'resolved' ? 'success' : 'info',
        title: status === 'resolved' ? 'Report resolved' : 'Report dismissed',
        description: suspendUser ? 'Reported member has been suspended.' : undefined,
      });
    },
    [addToast]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      isFirebaseMode: isFirebaseConfigured,
      members,
      membersLoading,
      membersError,
      platformStats,
      notifications,
      verificationRequests,
      reportedAccounts,
      toasts,
      unreadCount,
      login,
      loginAsDemoAdmin,
      register,
      logout,
      markEmailVerified,
      refreshEmailVerification,
      resendVerificationEmail,
      refreshMembers,
      updateProfile,
      updateSettings,
      saveAvatar,
      removeAvatar,
      toggleOnlineForChat,
      markNotificationRead,
      markAllNotificationsRead,
      toggleSuspendMember,
      reviewVerification,
      resolveReport,
      addToast,
      dismissToast,
    }),
    [
      user,
      authLoading,
      members,
      membersLoading,
      membersError,
      platformStats,
      notifications,
      verificationRequests,
      reportedAccounts,
      toasts,
      unreadCount,
      login,
      loginAsDemoAdmin,
      register,
      logout,
      markEmailVerified,
      refreshEmailVerification,
      resendVerificationEmail,
      refreshMembers,
      updateProfile,
      updateSettings,
      saveAvatar,
      removeAvatar,
      toggleOnlineForChat,
      markNotificationRead,
      markAllNotificationsRead,
      toggleSuspendMember,
      reviewVerification,
      resolveReport,
      addToast,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
