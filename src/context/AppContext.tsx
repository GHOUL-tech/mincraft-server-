import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
} from '../lib/firebase';
import { parseJsonResponse } from '../lib/http';
import {
  AdminAccount,
  AdminRole,
  AppPage,
  CommunityPost,
  NewsPost,
  ROLE_RANK,
  ServerConfigPrivate,
  ServerConfigPublic,
  UserProfile,
} from '../types';

const DEFAULT_PUBLIC_CONFIG: ServerConfigPublic = {
  serverOnline: true,
  onlinePlayers: 24,
  maxPlayers: 100,
  recruitmentOpen: false,
  motd: 'Season IV: Echoes of the Deepslate · Whitelisted Survival',
  updatedBy: 'System',
};

const DEFAULT_PRIVATE_CONFIG: ServerConfigPrivate = {
  serverIp: 'play.thelostsoles.net',
  serverPort: '25565',
  serverVersion: 'Java & Bedrock 1.21.4',
};

interface AppContextValue {
  page: AppPage;
  setPage: (p: AppPage) => void;
  authReady: boolean;
  authToken: string | null;
  firebaseUser: User | null;
  playerProfile: UserProfile | null;
  adminProfile: AdminAccount | null;
  isAdminSessionActive: boolean;
  adminPortalUnlocked: boolean;
  setAdminPortalUnlocked: (v: boolean) => void;
  showAdminLoginModal: boolean;
  setShowAdminLoginModal: (v: boolean) => void;
  serverConfigPublic: ServerConfigPublic;
  serverConfigPrivate: ServerConfigPrivate;
  newsList: NewsPost[];
  communityPosts: CommunityPost[];
  loadingPublicData: boolean;
  signInPlayerWithEmail: (email: string, password: string) => Promise<{ ok: boolean; message: string }>;
  verifyAndUnlockAdmin: (adminId: string, password: string) => Promise<{ ok: boolean; message: string }>;
  signInAdminWithGoogle: () => Promise<{ ok: boolean; message: string }>;
  logoutAll: () => Promise<void>;
  refreshPublicData: () => Promise<void>;
  refreshSessionProfiles: () => Promise<void>;
  hasMinRole: (role: AdminRole) => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState<AppPage>('home');
  const [authReady, setAuthReady] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [playerProfile, setPlayerProfile] = useState<UserProfile | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminAccount | null>(null);
  const [isAdminSessionActive, setIsAdminSessionActive] = useState(false);
  const [adminPortalUnlocked, setAdminPortalUnlocked] = useState(false);
  const [showAdminLoginModal, setShowAdminLoginModal] = useState(false);

  const [serverConfigPublic, setServerConfigPublic] = useState<ServerConfigPublic>(DEFAULT_PUBLIC_CONFIG);
  const [serverConfigPrivate, setServerConfigPrivate] = useState<ServerConfigPrivate>(DEFAULT_PRIVATE_CONFIG);
  const [newsList, setNewsList] = useState<NewsPost[]>([]);
  const [communityPosts, setCommunityPosts] = useState<CommunityPost[]>([]);
  const [loadingPublicData, setLoadingPublicData] = useState(true);

  const refreshPublicData = useCallback(async () => {
    try {
      const res = await fetch('/api/public/bootstrap');
      if (!res.ok) return;
      const data = await parseJsonResponse<{
        serverConfigPublic?: ServerConfigPublic;
        news?: NewsPost[];
        communityPosts?: CommunityPost[];
      }>(res);
      if (data.serverConfigPublic) setServerConfigPublic(data.serverConfigPublic);
      if (Array.isArray(data.news)) setNewsList(data.news);
      if (Array.isArray(data.communityPosts)) setCommunityPosts(data.communityPosts);
    } catch {
      // ignore transient network errors
    } finally {
      setLoadingPublicData(false);
    }
  }, []);

  const bootstrapSuperAdminDocuments = useCallback(async (user: User, customHash?: string) => {
    const isOwner = user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase();
    if (!isOwner) return;

    try {
      const publicRef = doc(db, 'server_config', 'public');
      const publicSnap = await getDoc(publicRef);
      if (!publicSnap.exists()) {
        await setDoc(publicRef, {
          ...DEFAULT_PUBLIC_CONFIG,
          updatedAt: serverTimestamp(),
          updatedBy: 'Rahin',
        });
      }

      const privateRef = doc(db, 'server_config', 'private');
      const privateSnap = await getDoc(privateRef);
      if (!privateSnap.exists()) {
        await setDoc(privateRef, {
          ...DEFAULT_PRIVATE_CONFIG,
          updatedAt: serverTimestamp(),
        });
      }

      const rahinRef = doc(db, 'admins', 'rahin');
      const rahinSnap = await getDoc(rahinRef);
      const lookupRef = doc(db, 'admins_by_uid', user.uid);
      const lookupSnap = await getDoc(lookupRef);
      const slotRef = doc(db, 'admin_slots', 'super_admin_1');
      const slotSnap = await getDoc(slotRef);

      if (!rahinSnap.exists() || !lookupSnap.exists() || !slotSnap.exists()) {
        const batch = writeBatch(db);
        if (!rahinSnap.exists()) {
          const pwdHash =
            customHash ||
            'scrypt$7f8e9a1b2c3d4e5f6a7b8c9d0e1f2a3b$6f003c74d3214764581bff1567776a3e1af36657a0b62f26f867c73bb90a3170f41859051d8bee7b7879d6897ed0c7b63ff52ffcb256b046c6b25cf47cdccd5e';
          batch.set(rahinRef, {
            adminId: 'rahin',
            username: 'Rahin',
            email: user.email || BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
            emailLower: (user.email || BOOTSTRAPPED_SUPER_ADMIN_EMAIL).toLowerCase(),
            authUid: user.uid,
            role: 'Super Admin',
            slotIndex: 1,
            passwordHash: pwdHash,
            active: true,
            createdBy: 'System',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (!lookupSnap.exists()) {
          batch.set(lookupRef, {
            adminId: 'rahin',
            username: 'Rahin',
            role: 'Super Admin',
            active: true,
            updatedAt: serverTimestamp(),
          });
        }
        if (!slotSnap.exists()) {
          batch.set(slotRef, {
            role: 'Super Admin',
            slotIndex: 1,
            adminId: 'rahin',
            assignedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch {
      // Non-blocking sync
    }
  }, []);

  const loadProfilesForUser = useCallback(
    async (user: User | null) => {
      if (!user) return;
      try {
        const isOwner =
          user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase();
        if (isOwner) {
          await bootstrapSuperAdminDocuments(user);
        }

        const lookupSnap = await getDoc(doc(db, 'admins_by_uid', user.uid));
        if (lookupSnap.exists() && lookupSnap.data().active) {
          const adminId = lookupSnap.data().adminId as string;
          const adminSnap = await getDoc(doc(db, 'admins', adminId));
          if (adminSnap.exists()) {
            setAdminProfile({ id: adminSnap.id, ...adminSnap.data() } as AdminAccount);
            if (isOwner) setIsAdminSessionActive(true);
          }
        }

        const byUidQ = query(collection(db, 'users'), where('authUid', '==', user.uid), limit(1));
        const byUidSnap = await getDocs(byUidQ);
        if (!byUidSnap.empty) {
          const d = byUidSnap.docs[0];
          setPlayerProfile({ id: d.id, ...d.data() } as UserProfile);
        } else if (user.emailVerified && user.email) {
          const byEmailQ = query(
            collection(db, 'users'),
            where('emailLower', '==', user.email.toLowerCase()),
            limit(1)
          );
          const byEmailSnap = await getDocs(byEmailQ);
          if (!byEmailSnap.empty) {
            const d = byEmailSnap.docs[0];
            const data = { id: d.id, ...d.data() } as UserProfile;
            setPlayerProfile({ ...data, authUid: user.uid });
          }
        }
      } catch {
        // Handled cleanly by server token session
      }
    },
    [bootstrapSuperAdminDocuments]
  );

  // Auth listener & automatic session restoration
  useEffect(() => {
    const restoreBackendSession = async () => {
      try {
        const savedToken = window.localStorage.getItem('tls_auth_token');
        if (!savedToken) return;
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${savedToken}` },
        });
        if (!res.ok) {
          window.localStorage.removeItem('tls_auth_token');
          return;
        }
        const data = await parseJsonResponse<{
          ok?: boolean;
          kind?: 'admin' | 'player';
          adminProfile?: AdminAccount;
          playerProfile?: UserProfile;
          serverConfigPrivate?: ServerConfigPrivate | null;
        }>(res);
        if (!data.ok) {
          window.localStorage.removeItem('tls_auth_token');
          return;
        }
        setAuthToken(savedToken);
        if (data.kind === 'admin' && data.adminProfile) {
          setAdminProfile(data.adminProfile);
          if (data.serverConfigPrivate) setServerConfigPrivate(data.serverConfigPrivate);
          setAdminPortalUnlocked(true);
          setIsAdminSessionActive(true);
        } else if (data.kind === 'player' && data.playerProfile) {
          setPlayerProfile(data.playerProfile);
          if (data.serverConfigPrivate) setServerConfigPrivate(data.serverConfigPrivate);
        }
      } catch {
        // ignore transient network errors during session restore
      }
    };

    void restoreBackendSession();

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await loadProfilesForUser(user);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [loadProfilesForUser]);

  // Initial public bootstrap + Firestore listeners
  useEffect(() => {
    void refreshPublicData();

    const unsubConfig = onSnapshot(
      doc(db, 'server_config', 'public'),
      (snap) => {
        if (snap.exists()) {
          setServerConfigPublic(snap.data() as ServerConfigPublic);
        }
      },
      () => {
        // Fallback to server bootstrap
      }
    );

    const newsQ = query(collection(db, 'news'), orderBy('createdAt', 'desc'), limit(30));
    const unsubNews = onSnapshot(
      newsQ,
      (snap) => {
        if (!snap.empty) {
          setNewsList(snap.docs.map((d) => ({ id: d.id, ...d.data() } as NewsPost)));
          setLoadingPublicData(false);
        }
      },
      () => {
        // Fallback to server bootstrap
      }
    );

    const postsQ = query(collection(db, 'community_posts'), orderBy('createdAt', 'desc'), limit(50));
    const unsubPosts = onSnapshot(
      postsQ,
      (snap) => {
        if (!snap.empty) {
          setCommunityPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityPost)));
        }
      },
      () => {
        // Fallback to server bootstrap
      }
    );

    const pollPublicId = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshPublicData();
      }
    }, 6000);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshPublicData();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      clearInterval(pollPublicId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      unsubConfig();
      unsubNews();
      unsubPosts();
    };
  }, [refreshPublicData]);

  // Direct Email + Password Player Login (no Google Sign-In required)
  const signInPlayerWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return { ok: false, message: 'Please enter both your email address and password.' };
      }

      try {
        const res = await fetch('/api/auth/login-player', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        const data = await parseJsonResponse<{
          ok?: boolean;
          token?: string;
          playerProfile?: UserProfile;
          serverConfigPrivate?: ServerConfigPrivate | null;
          error?: string;
        }>(res);

        if (!res.ok || !data.ok || !data.token || !data.playerProfile) {
          // Also try Firebase Email/Password natively if it exists solely in Firebase Auth
          try {
            const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
            await loadProfilesForUser(cred.user);
            return { ok: true, message: 'Signed in successfully.' };
          } catch {
            return {
              ok: false,
              message: data.error || 'Invalid email or password.',
            };
          }
        }

        try {
          window.localStorage.setItem('tls_auth_token', data.token);
        } catch {
          // ignore storage quota errors
        }
        setAuthToken(data.token);
        setPlayerProfile(data.playerProfile);
        if (data.serverConfigPrivate) {
          setServerConfigPrivate(data.serverConfigPrivate);
        }

        // Silently establish Firebase Auth session too if Email/Password provider is enabled
        signInWithEmailAndPassword(auth, cleanEmail, password).catch(() => {});

        return { ok: true, message: 'Signed in successfully.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to reach authentication server.',
        };
      }
    },
    [loadProfilesForUser]
  );

  // Direct Admin ID + Password Login (no Google Sign-In required)
  const verifyAndUnlockAdmin = useCallback(async (adminId: string, password: string) => {
    const trimmedId = adminId.trim();
    if (!trimmedId || !password) {
      return { ok: false, message: 'Admin ID and Password are required.' };
    }

    try {
      const res = await fetch('/api/auth/verify-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: trimmedId, password }),
      });
      const data = await parseJsonResponse<{
        valid?: boolean;
        token?: string;
        adminProfile?: AdminAccount;
        serverConfigPrivate?: ServerConfigPrivate;
        error?: string;
      }>(res);

      if (!res.ok || !data.valid || !data.token || !data.adminProfile) {
        return { ok: false, message: data.error || 'Invalid Admin ID or Password.' };
      }

      try {
        window.localStorage.setItem('tls_auth_token', data.token);
      } catch {
        // ignore storage quota errors
      }
      setAuthToken(data.token);
      setAdminProfile(data.adminProfile);
      if (data.serverConfigPrivate) {
        setServerConfigPrivate(data.serverConfigPrivate);
      }
      setAdminPortalUnlocked(true);
      setIsAdminSessionActive(true);
      setShowAdminLoginModal(false);
      setPage('admin-portal');
      return { ok: true, message: 'Welcome to The Lost Soles Admin Portal.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to reach Admin authentication service.',
      };
    }
  }, []);

  const signInAdminWithGoogle = useCallback(async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await loadProfilesForUser(result.user);
      return {
        ok: true,
        message: `Connected Firebase as ${result.user.email || 'Google Admin'}.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Google Sign-In failed.',
      };
    }
  }, [loadProfilesForUser]);

  const logoutAll = useCallback(async () => {
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch {
      // ignore
    }
    try {
      window.localStorage.removeItem('tls_auth_token');
    } catch {
      // ignore
    }
    setAuthToken(null);
    setPlayerProfile(null);
    setAdminProfile(null);
    setIsAdminSessionActive(false);
    setPage('home');
  }, []);

  const refreshSessionProfiles = useCallback(async () => {
    if (authToken && !isAdminSessionActive) {
      try {
        const res = await fetch('/api/player/profile', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          const data = await parseJsonResponse<{
            playerProfile?: UserProfile;
            serverConfigPrivate?: ServerConfigPrivate | null;
          }>(res);
          if (data.playerProfile) setPlayerProfile(data.playerProfile);
          if (data.serverConfigPrivate) setServerConfigPrivate(data.serverConfigPrivate);
        }
      } catch {
        // ignore
      }
    }
    if (auth.currentUser) {
      await loadProfilesForUser(auth.currentUser);
    }
  }, [authToken, isAdminSessionActive, loadProfilesForUser]);

  useEffect(() => {
    if (!authToken || isAdminSessionActive) return;
    const pollProfileId = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshSessionProfiles();
      }
    }, 10000);
    return () => clearInterval(pollProfileId);
  }, [authToken, isAdminSessionActive, refreshSessionProfiles]);

  const hasMinRole = useCallback(
    (requiredRole: AdminRole) => {
      if (!adminProfile || !adminProfile.active) return false;
      return ROLE_RANK[adminProfile.role] >= ROLE_RANK[requiredRole];
    },
    [adminProfile]
  );

  return (
    <AppContext.Provider
      value={{
        page,
        setPage,
        authReady,
        authToken,
        firebaseUser,
        playerProfile,
        adminProfile,
        isAdminSessionActive,
        adminPortalUnlocked,
        setAdminPortalUnlocked,
        showAdminLoginModal,
        setShowAdminLoginModal,
        serverConfigPublic,
        serverConfigPrivate,
        newsList,
        communityPosts,
        loadingPublicData,
        signInPlayerWithEmail,
        verifyAndUnlockAdmin,
        signInAdminWithGoogle,
        logoutAll,
        refreshPublicData,
        refreshSessionProfiles,
        hasMinRole,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
