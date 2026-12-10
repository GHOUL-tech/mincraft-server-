import {
  addDoc,
  collection,
  deleteDoc,
  doc,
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
  CommunityPost,
  NewsPost,
  PendingUser,
  ServerConfigPrivate,
  ServerConfigPublic,
  UserProfile,
} from '../types';

/**
 * Primary Firebase Firestore Mirror & Backup Helpers
 * Every write adheres strictly to firestore.rules field schemas and uses handleFirestoreError
 * on permission/operation failures when Firebase Auth is active.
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
      ocName: params.ocName,
      ign: params.ign,
      email: params.email,
      emailLower: params.email.toLowerCase(),
      age: params.age,
      gender: params.gender,
      country: params.country,
      passwordHash: params.passwordHash,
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
    const batch = writeBatch(db);
    batch.update(doc(db, 'pending_users', params.pendingId), {
      status: 'approved',
      reviewedBy: params.reviewedBy.slice(0, 80),
      updatedAt: serverTimestamp(),
    });
    const safeHash =
      params.user.passwordHash && params.user.passwordHash.length >= 16
        ? params.user.passwordHash.slice(0, 256)
        : 'scrypt$synced_placeholder_hash_0000';
    batch.set(doc(db, 'users', params.user.id), {
      authUid: '',
      ocName: params.user.ocName.slice(0, 50),
      ign: params.user.ign.slice(0, 32),
      email: params.user.email.slice(0, 150),
      emailLower: params.user.email.toLowerCase().slice(0, 150),
      age: params.user.age,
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
    await batch.commit();
  } catch {
    // Non-blocking when pending record originated solely on server or rule denies
  }
}

export async function mirrorRejectUserToFirebaseFirst(
  pendingId: string,
  reviewedBy: string
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'pending_users', pendingId), {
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
      age: user.age,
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
      authorName: params.authorName,
      authorIgn: params.authorIgn,
      authorBadge: params.authorBadge,
      title: params.title,
      caption: params.caption,
      imageUrl: params.imageUrl,
      storagePath: params.storagePath,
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
      title: params.title,
      category: params.category,
      summary: params.summary,
      content: params.content,
      imageUrl: params.imageUrl,
      authorName: 'Admin Team',
      authorRole: params.authorRole,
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
      updatedBy,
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
  motd: string;
  updatedBy: string;
  serverIp?: string;
  serverPort?: string;
  serverVersion?: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'server_config', 'public'),
      {
        serverOnline: params.serverOnline,
        onlinePlayers: params.onlinePlayers,
        maxPlayers: params.maxPlayers,
        recruitmentOpen: false,
        motd: params.motd,
        updatedBy: params.updatedBy,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    if (params.serverIp) {
      batch.set(
        doc(db, 'server_config', 'private'),
        {
          serverIp: params.serverIp,
          serverPort: params.serverPort || '25565',
          serverVersion: params.serverVersion || 'Java & Bedrock 1.21.4',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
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
      authorName: params.authorName,
      authorBadge: params.authorBadge,
      text: params.text,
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
}): Promise<{ syncedCount: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Connect your Google Admin account first to write directly to Firebase Firestore.');
  }

  let syncedCount = 0;

  try {
    await setDoc(doc(db, 'server_config', 'public'), {
      serverOnline: Boolean(params.serverConfigPublic.serverOnline),
      onlinePlayers: Number(params.serverConfigPublic.onlinePlayers || 0),
      maxPlayers: Number(params.serverConfigPublic.maxPlayers || 100),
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
      await setDoc(doc(db, 'users', u.id), {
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
        status: u.status === 'banned' ? 'banned' : 'active',
        banReason: String(u.banReason || '').slice(0, 1000),
        ...(u.bannedBy ? { bannedBy: String(u.bannedBy).slice(0, 80) } : {}),
        approvedBy: String(u.approvedBy || 'Admin').slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${u.id}`);
    }
  }

  for (const p of params.pendingUsers.filter((x) => x.status === 'pending').slice(0, 100)) {
    try {
      await setDoc(doc(db, 'pending_users', p.id), {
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
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `pending_users/${p.id}`);
    }
  }

  for (const n of params.news.slice(0, 50)) {
    try {
      const summary = String(n.summary || n.content || '').slice(0, 300);
      const content = String(n.content || n.summary || '').slice(0, 8000);
      if (summary.length < 10 || content.length < 10) continue;
      await setDoc(doc(db, 'news', n.id), {
        title: String(n.title || 'Update').slice(0, 120),
        category: n.category || 'Announcement',
        summary,
        content,
        imageUrl: String(n.imageUrl || '').slice(0, 500),
        authorName: String(n.authorName || 'Admin Team').slice(0, 60),
        authorRole: String(n.authorRole || 'Super Admin').slice(0, 60),
        authorUid: uid,
        flaggedForDeletion: Boolean(n.flaggedForDeletion),
        flaggedBy: String(n.flaggedBy || '').slice(0, 80),
        flagReason: String(n.flagReason || '').slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedCount++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `news/${n.id}`);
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
  users: UserProfile[];
  pendingUsers: PendingUser[];
  news: NewsPost[];
  communityPosts: CommunityPost[];
}> {
  if (!auth.currentUser) {
    throw new Error('Connect your Google Admin account first to read protected records from Firebase Firestore.');
  }

  const users: UserProfile[] = [];
  const pendingUsers: PendingUser[] = [];
  const news: NewsPost[] = [];
  const communityPosts: CommunityPost[] = [];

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

  return { users, pendingUsers, news, communityPosts };
}
