import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';

/**
 * Primary Firebase Firestore Mirror Helpers
 * All public/authenticated writes go to Firebase Firestore first when allowed
 * by Firestore security rules / active Firebase session, before the server
 * persists primary state and pushes the secondary backup to Google Sheets.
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
    batch.update(doc(db, 'server_config', 'public'), {
      serverOnline: params.serverOnline,
      onlinePlayers: params.onlinePlayers,
      maxPlayers: params.maxPlayers,
      motd: params.motd,
      updatedBy: params.updatedBy,
      updatedAt: serverTimestamp(),
    });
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
