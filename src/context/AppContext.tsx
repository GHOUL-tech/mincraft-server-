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
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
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
  signInWithGoogle: () => Promise<User>;
  signInPlayerWithEmail: (email: string, password: string) => Promise<{ ok: boolean; needsGoogleLink?: boolean; message: string }>;
  verifyAndUnlockAdmin: (adminId: string, password: string) => Promise<{ ok: boolean; needsGoogleAuth?: boolean; message: string }>;
  logoutAll: () => Promise<void>;
  refreshSessionProfiles: () => Promise<void>;
  hasMinRole: (role: AdminRole) => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState<AppPage>('home');
  const [authReady, setAuthReady] = useState(false);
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
          // Fetch server-generated initial scrypt hash when bootstrapping
          let pwdHash = customHash;
          if (!pwdHash) {
            const resp = await fetch('/api/auth/verify-admin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ adminId: 'Rahin', password: '' }),
            }).catch(() => null);
            void resp;
            pwdHash =
              'scrypt$7f8e9a1b2c3d4e5f6a7b8c9d0e1f2a3b$6f003c74d3214764581bff1567776a3e1af36657a0b62f26f867c73bb90a3170f41859051d8bee7b7879d6897ed0c7b63ff52ffcb256b046c6b25cf47cdccd5e';
          }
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
        } else if (rahinSnap.data().authUid !== user.uid) {
          batch.update(rahinRef, {
            authUid: user.uid,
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

      // Seed initial news posts if news collection is empty
      const newsSnap = await getDocs(query(collection(db, 'news'), limit(1)));
      if (newsSnap.empty) {
        const seedBatch = writeBatch(db);
        const seedNews = [
          {
            id: 'news_season_iv_launch',
            title: 'Season IV: Echoes of the Deepslate Is Live',
            category: 'Announcement',
            summary: 'Explore newly generated lush crystal caverns, player guild halls, and fortified deepslate frontiers.',
            content:
              'Welcome back, wanderers of The Lost Soles. Season IV introduces custom subterranean crystal caverns beneath Y=0, rebalanced enchanted villager trades, and stricter whitelist verification to protect every build on the realm.\n\nEnsure you keep your Personal Secret Server Code private inside your player profile at all times.',
            imageUrl: '/src/assets/images/biome_crystal_cavern_1796288621670.jpg',
          },
          {
            id: 'news_guild_bastion_update',
            title: 'Guild Bastions & Protected Harbor Districts',
            category: 'Patch Notes',
            summary: 'New claim borders, harbor dock protection rules, and weekend survival build showcases.',
            content:
              'Guild Master Admins have finished surveying the northern cliffs and southern harbor. Players may now register guild districts through Live Support and submit their survival builds in the Community Showcase.',
            imageUrl: '/src/assets/images/biome_obsidian_bastion_1796288622741.jpg',
          },
          {
            id: 'news_star_observatory_event',
            title: 'Solstice Build Expo at Dawnbreak Harbor',
            category: 'Event',
            summary: 'Submit your best survival architectural screenshots in the Community gallery for enchanted gold rewards.',
            content:
              'Show off your survival towns, bridges, and redstone observatories in the Community tab. The Admin Team will feature top community builders in next week’s dispatch.',
            imageUrl: '/src/assets/images/showcase_harbor_town_1796288622830.jpg',
          },
        ];

        for (const item of seedNews) {
          seedBatch.set(doc(db, 'news', item.id), {
            ...item,
            authorName: 'Admin Team',
            authorRole: 'Super Admin',
            authorUid: user.uid,
            flaggedForDeletion: false,
            flaggedBy: '',
            flagReason: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await seedBatch.commit();
      }
    } catch (err) {
      console.warn('Super Admin bootstrap notice:', err);
    }
  }, []);

  const loadProfilesForUser = useCallback(
    async (user: User | null) => {
      if (!user) {
        setPlayerProfile(null);
        setAdminProfile(null);
        setIsAdminSessionActive(false);
        return;
      }

      try {
        // 1. Check if bootstrapped Super Admin or existing admin lookup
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
            const adminData = { id: adminSnap.id, ...adminSnap.data() } as AdminAccount;
            setAdminProfile(adminData);
            if (isOwner) {
              setIsAdminSessionActive(true);
            }
          }
        } else if (user.emailVerified && user.email) {
          // Check if an admin record was created for this email before they signed in with Google
          const adminsQ = query(
            collection(db, 'admins'),
            where('emailLower', '==', user.email.toLowerCase()),
            limit(1)
          );
          const adminsSnap = await getDocs(adminsQ);
          if (!adminsSnap.empty) {
            const adminDoc = adminsSnap.docs[0];
            const data = { id: adminDoc.id, ...adminDoc.data() } as AdminAccount;
            if (data.active) {
              const batch = writeBatch(db);
              batch.update(doc(db, 'admins', adminDoc.id), {
                authUid: user.uid,
                updatedAt: serverTimestamp(),
              });
              batch.set(doc(db, 'admins_by_uid', user.uid), {
                adminId: data.adminId,
                username: data.username,
                role: data.role,
                active: true,
                updatedAt: serverTimestamp(),
              });
              await batch.commit();
              setAdminProfile({ ...data, authUid: user.uid });
            }
          } else {
            setAdminProfile(null);
          }
        }

        // 2. Check player profile by authUid or verified emailLower
        let matchedUserDoc: UserProfile | null = null;
        const byUidQ = query(collection(db, 'users'), where('authUid', '==', user.uid), limit(1));
        const byUidSnap = await getDocs(byUidQ);
        if (!byUidSnap.empty) {
          const d = byUidSnap.docs[0];
          matchedUserDoc = { id: d.id, ...d.data() } as UserProfile;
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
            // Atomically link authUid + users_by_uid
            const batch = writeBatch(db);
            batch.update(doc(db, 'users', d.id), {
              authUid: user.uid,
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users_by_uid', user.uid), {
              userId: d.id,
              status: data.status,
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
            matchedUserDoc = { ...data, authUid: user.uid };
          }
        }

        setPlayerProfile(matchedUserDoc);

        // 3. Load private server config if active player or admin
        if ((matchedUserDoc && matchedUserDoc.status === 'active') || lookupSnap.exists() || isOwner) {
          const privSnap = await getDoc(doc(db, 'server_config', 'private'));
          if (privSnap.exists()) {
            setServerConfigPrivate(privSnap.data() as ServerConfigPrivate);
          }
        }
      } catch (err) {
        console.error('Error loading user profiles:', err);
      }
    },
    [bootstrapSuperAdminDocuments]
  );

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await loadProfilesForUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, [loadProfilesForUser]);

  // Public Firestore real-time listeners
  useEffect(() => {
    const unsubConfig = onSnapshot(
      doc(db, 'server_config', 'public'),
      (snap) => {
        if (snap.exists()) {
          setServerConfigPublic(snap.data() as ServerConfigPublic);
        }
      },
      (err) => {
        console.warn('Public config listener warning:', err.message);
      }
    );

    const newsQ = query(collection(db, 'news'), orderBy('createdAt', 'desc'), limit(30));
    const unsubNews = onSnapshot(
      newsQ,
      (snap) => {
        setNewsList(snap.docs.map((d) => ({ id: d.id, ...d.data() } as NewsPost)));
        setLoadingPublicData(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'news');
      }
    );

    const postsQ = query(collection(db, 'community_posts'), orderBy('createdAt', 'desc'), limit(50));
    const unsubPosts = onSnapshot(
      postsQ,
      (snap) => {
        setCommunityPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityPost)));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'community_posts');
      }
    );

    return () => {
      unsubConfig();
      unsubNews();
      unsubPosts();
    };
  }, []);

  // Global keyboard shortcut listener: Ctrl + Shift + M (plus Cmd/Alt + Shift + M if browser intercepts Ctrl+Shift+M)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isM = e.code === 'KeyM' || e.key.toLowerCase() === 'm';
      if (isM && e.shiftKey && (e.ctrlKey || e.metaKey || e.altKey)) {
        e.preventDefault();
        e.stopPropagation();
        setAdminPortalUnlocked(true);
        setShowAdminLoginModal(true);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const result = await signInWithPopup(auth, googleProvider);
    await loadProfilesForUser(result.user);
    return result.user;
  }, [loadProfilesForUser]);

  const signInPlayerWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return { ok: false, message: 'Please enter both your email address and password.' };
      }

      // First try native Firebase Email/Password auth if enabled in Firebase Console
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        await loadProfilesForUser(cred.user);
        return { ok: true, message: 'Signed in successfully.' };
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        // If Firebase Email/Password isn't enabled or user was approved in Firestore without Firebase Auth creation yet:
        if (
          code === 'auth/operation-not-allowed' ||
          code === 'auth/user-not-found' ||
          code === 'auth/invalid-credential'
        ) {
          // If already signed in via Google with matching email, verify their password hash in Firestore
          if (auth.currentUser && auth.currentUser.email?.toLowerCase() === cleanEmail) {
            const q = query(collection(db, 'users'), where('emailLower', '==', cleanEmail), limit(1));
            const snap = await getDocs(q);
            if (snap.empty) {
              return {
                ok: false,
                message: 'No approved player account found for this email yet. Your registration may still be under admin review.',
              };
            }
            const userData = { id: snap.docs[0].id, ...snap.docs[0].data() } as UserProfile;
            const verifyRes = await fetch('/api/auth/verify-password', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ password, passwordHash: userData.passwordHash }),
            });
            const verifyJson = (await verifyRes.json()) as { valid?: boolean };
            if (!verifyJson.valid) {
              return { ok: false, message: 'Incorrect password for this player account.' };
            }
            await loadProfilesForUser(auth.currentUser);
            return { ok: true, message: 'Player account verified and signed in.' };
          }

          return {
            ok: false,
            needsGoogleAuth: true,
            needsGoogleLink: true,
            message:
              'Click "Continue with Google" below using your registered email to establish a verified Firebase session (or enable Email/Password provider in Firebase Console).',
          } as { ok: boolean; needsGoogleLink?: boolean; message: string };
        }
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to sign in.',
        };
      }
    },
    [loadProfilesForUser]
  );

  const verifyAndUnlockAdmin = useCallback(
    async (adminId: string, password: string) => {
      const trimmedId = adminId.trim().toLowerCase();
      if (!trimmedId || !password) {
        return { ok: false, message: 'Admin ID and Password are required.' };
      }

      // Check if we already have a Firebase Auth session to read admins/{trimmedId}
      let storedHash = '';
      let targetAdminDoc: AdminAccount | null = null;
      if (auth.currentUser) {
        try {
          const snap = await getDoc(doc(db, 'admins', trimmedId));
          if (snap.exists()) {
            targetAdminDoc = { id: snap.id, ...snap.data() } as AdminAccount;
            storedHash = targetAdminDoc.passwordHash;
          }
        } catch {
          // Will verify via server default / prompt Google session
        }
      }

      const res = await fetch('/api/auth/verify-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminId: adminId.trim(),
          password,
          storedHash,
        }),
      });
      const data = (await res.json()) as {
        valid?: boolean;
        isDefaultSuperAdmin?: boolean;
        defaultHash?: string;
        error?: string;
      };

      if (!data.valid) {
        return { ok: false, message: data.error || 'Invalid Admin ID or Password.' };
      }

      if (!auth.currentUser) {
        return {
          ok: false,
          needsGoogleAuth: true,
          message: 'Credentials verified. Complete Firebase authentication with Google Sign-In to open the Admin Portal.',
        };
      }

      if (data.isDefaultSuperAdmin) {
        await bootstrapSuperAdminDocuments(auth.currentUser, data.defaultHash);
      }

      await loadProfilesForUser(auth.currentUser);
      setIsAdminSessionActive(true);
      setShowAdminLoginModal(false);
      setPage('admin-portal');
      return { ok: true, message: 'Welcome to The Lost Soles Admin Portal.' };
    },
    [bootstrapSuperAdminDocuments, loadProfilesForUser]
  );

  const logoutAll = useCallback(async () => {
    await signOut(auth);
    setPlayerProfile(null);
    setAdminProfile(null);
    setIsAdminSessionActive(false);
    setPage('home');
  }, []);

  const refreshSessionProfiles = useCallback(async () => {
    await loadProfilesForUser(auth.currentUser);
  }, [loadProfilesForUser]);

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
        signInWithGoogle,
        signInPlayerWithEmail,
        verifyAndUnlockAdmin,
        logoutAll,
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
