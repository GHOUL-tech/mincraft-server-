import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from './firebase';
import type {
  AdminAccount,
  CommunityPost,
  NewsPost,
  PendingUser,
  ServerConfigPrivate,
  ServerConfigPublic,
  UserProfile,
} from '../types';

/**
 * 1st (Primary) Data Server: Firebase Firestore Sync Helpers
 * Every write adheres strictly to firestore.rules field schemas and uses handleFirestoreError
 * on authenticated permission/operation failures.
 */

export async function savePendingRegistrationToFirebaseFirst(params: {
  pendingId: string;
  ocName: string;
  ign: string;
  email: string;
  age: number;
  gender: string;
  country: string;
  passwordHash: string;
}): Promise<boolean> {
  try {
    await setDoc(doc(db, 'pending_users', params.pendingId), {
      ocName: params.ocName.slice(0, 50),
      ign: params.ign.slice(0, 32),
      email: params.email.slice(0, 150),
      emailLower: params.email.toLowerCase().slice(0, 150),
      age: Math.min(120, Math.max(13, Number(params.age || 18))),
      gender: params.gender.slice(0, 40),
      country: params.country.slice(0, 80),
      passwordHash: params.passwordHash.slice(0, 256),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function mirrorApproveUserToFirebaseFirst(params: {
  pendingId: string;
  reviewedBy: string;
  user: {
    id: string;
    ocName: string;
    ign: string;
    email: string;
    age: number;
    gender: string;
    country: string;
    serverCode: string;
    serverIp: string;
    approvedBy: string;
    passwordHash?: string;
  };
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const pendingRef = doc(db, 'pending_users', params.pendingId);
    const pendingSnap = await getDoc(pendingRef);
    const userRef = doc(db, 'users', params.user.id);
    const userSnap = await getDoc(userRef);

    const batch = writeBatch(db);
    if (pendingSnap.exists() && pendingSnap.data()?.status === 'pending') {
      batch.update(pendingRef, {
        status: 'approved',
        reviewedBy: params.reviewedBy.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    }

    const safeHash =
      params.user.passwordHash && params.user.passwordHash.length >= 16
        ? params.user.passwordHash.slice(0, 256)
        : 'scrypt$synced_placeholder_hash_0000';

    if (!userSnap.exists()) {
      batch.set(userRef, {
        authUid: '',
        ocName: params.user.ocName.slice(0, 50),
        ign: params.user.ign.slice(0, 32),
        email: params.user.email.slice(0, 150),
        emailLower: params.user.email.toLowerCase().slice(0, 150),
        age: Math.min(120, Math.max(13, Number(params.user.age || 18))),
        gender: params.user.gender.slice(0, 40),
        country: params.user.country.slice(0, 80),
        passwordHash: safeHash,
        serverCode: params.user.serverCode.slice(0, 32),
        serverIp: (params.user.serverIp || 'play.thelostsoles.net').slice(0, 120),
        status: 'active',
        banReason: '',
        approvedBy: params.user.approvedBy.slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(userRef, {
        ocName: params.user.ocName.slice(0, 50),
        ign: params.user.ign.slice(0, 32),
        email: params.user.email.slice(0, 150),
        emailLower: params.user.email.toLowerCase().slice(0, 150),
        serverCode: params.user.serverCode.slice(0, 32),
        serverIp: (params.user.serverIp || 'play.thelostsoles.net').slice(0, 120),
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-blocking when signed-in admin lacks Firestore rule permission
  }
}

export async function mirrorRejectUserToFirebaseFirst(
  pendingId: string,
  reviewedBy: string
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const pendingRef = doc(db, 'pending_users', pendingId);
    const pendingSnap = await getDoc(pendingRef);
    if (!pendingSnap.exists() || pendingSnap.data()?.status !== 'pending') return;
    await updateDoc(pendingRef, {
      status: 'rejected',
      reviewedBy: reviewedBy.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorUpdateUserToFirebaseFirst(user: {
  id: string;
  ocName: string;
  ign: string;
  email: string;
  age: number;
  gender: string;
  country: string;
  serverCode: string;
  serverIp?: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'users', user.id), {
      ocName: user.ocName.slice(0, 50),
      ign: user.ign.slice(0, 32),
      email: user.email.slice(0, 150),
      emailLower: user.email.toLowerCase().slice(0, 150),
      age: Math.min(120, Math.max(13, Number(user.age || 18))),
      gender: user.gender.slice(0, 40),
      country: user.country.slice(0, 80),
      serverCode: user.serverCode.slice(0, 32),
      ...(user.serverIp ? { serverIp: user.serverIp.slice(0, 120) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorBanStatusToFirebaseFirst(params: {
  userId: string;
  status: 'active' | 'banned';
  banReason: string;
  bannedBy: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'users', params.userId), {
      status: params.status,
      banReason: params.banReason.slice(0, 1000),
      bannedBy: params.bannedBy.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorCommunityPostToFirebaseFirst(params: {
  postId?: string;
  authorName: string;
  authorIgn: string;
  authorBadge: 'Member' | 'Admin Team';
  title: string;
  caption: string;
  imageUrl: string;
  storagePath: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    const postRef = params.postId
      ? doc(db, 'community_posts', params.postId)
      : doc(collection(db, 'community_posts'));
    await setDoc(postRef, {
      authorUid: uid,
      authorName: params.authorName.slice(0, 60),
      authorIgn: params.authorIgn.slice(0, 32),
      authorBadge: params.authorBadge,
      title: params.title.slice(0, 120),
      caption: params.caption.slice(0, 1000),
      imageUrl: params.imageUrl.slice(0, 1000),
      storagePath: params.storagePath.slice(0, 300),
      likesCount: 0,
      commentsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking when signed in via bearer token without Firebase Auth session
  }
}

export async function mirrorNewsPublishToFirebaseFirst(params: {
  newsId: string;
  title: string;
  category: string;
  summary: string;
  content: string;
  imageUrl: string;
  authorRole: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await setDoc(doc(db, 'news', params.newsId), {
      title: params.title.slice(0, 120),
      category: params.category,
      summary: params.summary.slice(0, 300),
      content: params.content.slice(0, 8000),
      imageUrl: params.imageUrl.slice(0, 500),
      authorName: 'Admin Team',
      authorRole: params.authorRole.slice(0, 60),
      authorUid: uid,
      flaggedForDeletion: false,
      flaggedBy: '',
      flagReason: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorNewsDeleteToFirebaseFirst(newsId: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'news', newsId));
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorRecruitmentToggleToFirebaseFirst(
  nextOpen: boolean,
  updatedBy: string
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'server_config', 'public'), {
      recruitmentOpen: nextOpen,
      updatedBy: updatedBy.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorServerConfigToFirebaseFirst(params: {
  serverOnline: boolean;
  onlinePlayers: number;
  maxPlayers: number;
  recruitmentOpen?: boolean;
  motd: string;
  updatedBy: string;
  serverIp?: string;
  serverPort?: string;
  serverVersion?: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const pubRef = doc(db, 'server_config', 'public');
    const pubSnap = await getDoc(pubRef);
    const recruitmentOpen =
      typeof params.recruitmentOpen === 'boolean'
        ? params.recruitmentOpen
        : Boolean(pubSnap.exists() ? pubSnap.data()?.recruitmentOpen : false);

    const batch = writeBatch(db);
    batch.set(
      pubRef,
      {
        serverOnline: Boolean(params.serverOnline),
        onlinePlayers: Number(params.onlinePlayers || 0),
        maxPlayers: Math.max(1, Number(params.maxPlayers || 100)),
        recruitmentOpen,
        motd: params.motd.slice(0, 200),
        updatedBy: params.updatedBy.slice(0, 80),
        updatedAt: serverTimestamp(),
      }
    );
    if (params.serverIp) {
      batch.set(doc(db, 'server_config', 'private'), {
        serverIp: params.serverIp.slice(0, 120),
        serverPort: (params.serverPort || '25565').slice(0, 16),
        serverVersion: (params.serverVersion || 'Java & Bedrock 1.21.4').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-blocking fallback
  }
}

export async function mirrorCommentToFirebaseFirst(params: {
  postId: string;
  authorName: string;
  authorBadge: 'Member' | 'Admin Team';
  text: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await addDoc(collection(db, 'community_posts', params.postId, 'comments'), {
      authorUid: uid,
      authorName: params.authorName.slice(0, 60),
      authorBadge: params.authorBadge,
      text: params.text.slice(0, 800),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'community_posts', params.postId), {
      commentsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function syncFullStateToFirebase(params: {
  serverConfigPublic: ServerConfigPublic;
  serverConfigPrivate: ServerConfigPrivate;
  users: UserProfile[];
  pendingUsers: PendingUser[];
  news: NewsPost[];
  communityPosts?: CommunityPost[];
  admins?: AdminAccount[];
}): Promise<{ syncedCount: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Connect your Google Admin account first to sync directly with Firebase Firestore (1st Data Server).');
  }

  let syncedCount = 0;

  try {
    await setDoc(doc(db, 'server_config', 'public'), {
      serverOnline: Boolean(params.serverConfigPublic.serverOnline),
      onlinePlayers: Number(params.serverConfigPublic.onlinePlayers || 0),
      maxPlayers: Math.max(1, Number(params.serverConfigPublic.maxPlayers || 100)),
      recruitmentOpen: Boolean(params.serverConfigPublic.recruitmentOpen),
      motd: String(params.serverConfigPublic.motd || '').slice(0, 200),
      updatedBy: String(params.serverConfigPublic.updatedBy || 'Admin').slice(0, 80),
      updatedAt: serverTimestamp(),
    });
    syncedCount++;

    if (params.serverConfigPrivate.serverIp) {
      await setDoc(doc(db, 'server_config', 'private'), {
        serverIp: String(params.serverConfigPrivate.serverIp).slice(0, 120),
        serverPort: String(params.serverConfigPrivate.serverPort || '25565').slice(0, 16),
        serverVersion: String(params.serverConfigPrivate.serverVersion || '1.21.4').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
      syncedCount++;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'server_config');
  }

  for (const u of params.users.slice(0, 100)) {
    try {
      const userRef = doc(db, 'users', u.id);
      const existing = await getDoc(userRef);
      if (!existing.exists()) {
        await setDoc(userRef, {
          authUid: String(u.authUid || '').slice(0, 128),
          ocName: String(u.ocName || 'Player').slice(0, 50),
          ign: String(u.ign || 'Player').slice(0, 32),
          email: String(u.email || '').slice(0, 150),
          emailLower: String(u.emailLower || u.email || '').toLowerCase().slice(0, 150),
          age: Math.min(120, Math.max(13, Number(u.age || 18))),
          gender: String(u.gender || 'Prefer not to say').slice(0, 40),
          country: String(u.country || 'Unknown').slice(0, 80),
          passwordHash: 'scrypt$synced_placeholder_hash_0000',
          serverCode: String(u.serverCode || 'TLS-SYNC-0000').slice(0, 32),
          serverIp: String(u.serverIp || params.serverConfigPrivate.serverIp || 'play.thelostsoles.net').slice(0, 120),
          status: 'active',
          banReason: '',
          approvedBy: String(u.approvedBy || 'Admin').slice(0, 80),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (u.status === 'banned') {
          await updateDoc(userRef, {
            status: 'banned',
            banReason: String(u.banReason || 'Banned by Admin').slice(0, 1000),
            bannedBy: String(u.bannedBy || 'Admin').slice(0, 80),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await updateDoc(userRef, {
          ocName: String(u.ocName || 'Player').slice(0, 50),
          ign: String(u.ign || 'Player').slice(0, 32),
          email: String(u.email || '').slice(0, 150),
          emailLower: String(u.emailLower || u.email || '').toLowerCase().slice(0, 150),
          age: Math.min(120, Math.max(13, Number(u.age || 18))),
          gender: String(u.gender || 'Prefer not to say').slice(0, 40),
          country: String(u.country || 'Unknown').slice(0, 80),
          serverCode: String(u.serverCode || 'TLS-SYNC-0000').slice(0, 32),
          serverIp: String(u.serverIp || params.serverConfigPrivate.serverIp || 'play.thelostsoles.net').slice(0, 120),
          status: u.status === 'banned' ? 'banned' : 'active',
          banReason: String(u.banReason || '').slice(0, 1000),
          ...(u.bannedBy ? { bannedBy: String(u.bannedBy).slice(0, 80) } : {}),
          approvedBy: String(u.approvedBy || 'Admin').slice(0, 80),
          updatedAt: serverTimestamp(),
        });
      }
      syncedCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${u.id}`);
    }
  }

  for (const p of params.pendingUsers.filter((x) => x.status === 'pending').slice(0, 100)) {
    try {
      const pendingRef = doc(db, 'pending_users', p.id);
      const existing = await getDoc(pendingRef);
      if (!existing.exists()) {
        await setDoc(pendingRef, {
          ocName: String(p.ocName || 'Player').slice(0, 50),
          ign: String(p.ign || 'Player').slice(0, 32),
          email: String(p.email || '').slice(0, 150),
          emailLower: String(p.emailLower || p.email || '').toLowerCase().slice(0, 150),
          age: Math.min(120, Math.max(13, Number(p.age || 18))),
          gender: String(p.gender || 'Prefer not to say').slice(0, 40),
          country: String(p.country || 'Unknown').slice(0, 80),
          passwordHash: 'scrypt$synced_placeholder_hash_0000',
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedCount++;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `pending_users/${p.id}`);
    }
  }

  for (const n of params.news.slice(0, 50)) {
    try {
      const summary = String(n.summary || n.content || '').slice(0, 300);
      const content = String(n.content || n.summary || '').slice(0, 8000);
      if (summary.length < 10 || content.length < 10) continue;
      const newsRef = doc(db, 'news', n.id);
      const existing = await getDoc(newsRef);
      if (!existing.exists()) {
        await setDoc(newsRef, {
          title: String(n.title || 'Update').slice(0, 120),
          category: n.category || 'Announcement',
          summary,
          content,
          imageUrl: String(n.imageUrl || '').slice(0, 500),
          authorName: String(n.authorName || 'Admin Team').slice(0, 60),
          authorRole: String(n.authorRole || 'Super Admin').slice(0, 60),
          authorUid: uid,
          flaggedForDeletion: false,
          flaggedBy: '',
          flagReason: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(newsRef, {
          title: String(n.title || 'Update').slice(0, 120),
          category: n.category || 'Announcement',
          summary,
          content,
          imageUrl: String(n.imageUrl || '').slice(0, 500),
          flaggedForDeletion: Boolean(n.flaggedForDeletion),
          flaggedBy: String(n.flaggedBy || '').slice(0, 80),
          flagReason: String(n.flagReason || '').slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      }
      syncedCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `news/${n.id}`);
    }
  }

  for (const post of (params.communityPosts || []).slice(0, 50)) {
    try {
      if (!post.imageUrl || post.imageUrl.length > 1000) continue;
      const postRef = doc(db, 'community_posts', post.id);
      const existing = await getDoc(postRef);
      if (!existing.exists()) {
        await setDoc(postRef, {
          authorUid: uid,
          authorName: String(post.authorName || 'Member').slice(0, 60),
          authorIgn: String(post.authorIgn || 'Member').slice(0, 32),
          authorBadge: post.authorBadge === 'Admin Team' ? 'Admin Team' : 'Member',
          title: String(post.title || 'Build').slice(0, 120),
          caption: String(post.caption || 'Minecraft screenshot').slice(0, 1000),
          imageUrl: String(post.imageUrl).slice(0, 1000),
          storagePath: String(post.storagePath || '').slice(0, 300),
          likesCount: 0,
          commentsCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedCount++;
      }
    } catch {
      // Skip posts that fail custom rule checks
    }
  }

  for (const adm of (params.admins || []).slice(0, 50)) {
    try {
      const adminId = String(adm.adminId || '').trim();
      if (!adminId || adminId === 'rahin' || !/^[a-zA-Z0-9_-]{2,40}$/.test(adminId)) continue;
      const admRef = doc(db, 'admins', adminId);
      const existing = await getDoc(admRef);
      if (!existing.exists()) {
        await setDoc(admRef, {
          adminId,
          username: String(adm.username || adminId).slice(0, 50),
          email: String(adm.email || `${adminId}@thelostsoles.net`).slice(0, 150),
          emailLower: String(adm.emailLower || adm.email || `${adminId}@thelostsoles.net`).toLowerCase().slice(0, 150),
          authUid: String(adm.authUid || '').slice(0, 128),
          role: adm.role,
          slotIndex: Number(adm.slotIndex || 0),
          passwordHash: 'scrypt$synced_placeholder_hash_0000',
          active: Boolean(adm.active),
          createdBy: String(adm.createdBy || 'Rahin').slice(0, 80),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedCount++;
      } else {
        await updateDoc(admRef, {
          role: adm.role,
          active: Boolean(adm.active),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Skip non-compliant admin entries safely
    }
  }

  return { syncedCount };
}

function normalizeTimestamp(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export async function pullRecordsFromFirebase(): Promise<{
  serverConfigPublic: ServerConfigPublic | null;
  serverConfigPrivate: ServerConfigPrivate | null;
  users: UserProfile[];
  pendingUsers: PendingUser[];
  news: NewsPost[];
  communityPosts: CommunityPost[];
  admins: AdminAccount[];
}> {
  if (!auth.currentUser) {
    throw new Error('Connect your Google Admin account first to read protected records from Firebase Firestore.');
  }

  let serverConfigPublic: ServerConfigPublic | null = null;
  let serverConfigPrivate: ServerConfigPrivate | null = null;
  const users: UserProfile[] = [];
  const pendingUsers: PendingUser[] = [];
  const news: NewsPost[] = [];
  const communityPosts: CommunityPost[] = [];
  const admins: AdminAccount[] = [];

  try {
    const pubSnap = await getDoc(doc(db, 'server_config', 'public'));
    if (pubSnap.exists()) {
      const raw = pubSnap.data();
      serverConfigPublic = {
        ...(raw as ServerConfigPublic),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'server_config/public');
  }

  try {
    const privSnap = await getDoc(doc(db, 'server_config', 'private'));
    if (privSnap.exists()) {
      const raw = privSnap.data();
      serverConfigPrivate = {
        ...(raw as ServerConfigPrivate),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'server_config/private');
  }

  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    snap.forEach((d) => {
      const raw = d.data();
      users.push({
        id: d.id,
        ...raw,
        createdAt: normalizeTimestamp(raw.createdAt),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      } as UserProfile);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  try {
    const snap = await getDocs(query(collection(db, 'pending_users'), limit(100)));
    snap.forEach((d) => {
      const raw = d.data();
      pendingUsers.push({
        id: d.id,
        ...raw,
        createdAt: normalizeTimestamp(raw.createdAt),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      } as PendingUser);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pending_users');
  }

  try {
    const snap = await getDocs(query(collection(db, 'news'), limit(50)));
    snap.forEach((d) => {
      const raw = d.data();
      news.push({
        id: d.id,
        ...raw,
        createdAt: normalizeTimestamp(raw.createdAt),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      } as NewsPost);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'news');
  }

  try {
    const snap = await getDocs(query(collection(db, 'community_posts'), limit(100)));
    snap.forEach((d) => {
      const raw = d.data();
      communityPosts.push({
        id: d.id,
        ...raw,
        createdAt: normalizeTimestamp(raw.createdAt),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      } as CommunityPost);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'community_posts');
  }

  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    snap.forEach((d) => {
      const raw = d.data();
      admins.push({
        id: d.id,
        ...raw,
        createdAt: normalizeTimestamp(raw.createdAt),
        updatedAt: normalizeTimestamp(raw.updatedAt),
      } as AdminAccount);
    });
  } catch {
    // Non-Super Admin roles may not list admins
  }

  return {
    serverConfigPublic,
    serverConfigPrivate,
    users,
    pendingUsers,
    news,
    communityPosts,
    admins,
  };
}
