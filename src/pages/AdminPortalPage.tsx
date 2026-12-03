import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import {
  AlertTriangle,
  Award,
  Ban,
  Check,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  Flag,
  MessageSquare,
  Newspaper,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getCountryFlag } from '../lib/countries';
import { sendApprovalEmail } from '../lib/emailjs';
import { OperationType, db, handleFirestoreError, storage } from '../lib/firebase';
import {
  ADMIN_ROLES,
  AdminAccount,
  AdminApplication,
  AdminRole,
  AuditLog,
  BanRequest,
  PendingUser,
  PostReport,
  PromotionRequest,
  ROLE_SLOT_LIMITS,
  SupportMessage,
  SupportThread,
  UserProfile,
} from '../types';

type AdminTab =
  | 'overview'
  | 'signups'
  | 'players'
  | 'posts'
  | 'reports'
  | 'announcements'
  | 'recruitment';

function formatTime(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Just now';
}

function generateServerCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) =>
    Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `TLS-${pick(4)}-${pick(4)}`;
}

export function AdminPortalPage() {
  const {
    firebaseUser,
    adminProfile,
    isAdminSessionActive,
    setShowAdminLoginModal,
    serverConfigPublic,
    serverConfigPrivate,
    newsList,
    communityPosts,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [toast, setToast] = useState<string>('');

  // Real-time admin collections
  const [pendingUsers, setPendingUsers] = useState<PendingUser[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [adminsList, setAdminsList] = useState<AdminAccount[]>([]);
  const [reports, setReports] = useState<PostReport[]>([]);
  const [adminApps, setAdminApps] = useState<AdminApplication[]>([]);
  const [banRequests, setBanRequests] = useState<BanRequest[]>([]);
  const [promoRequests, setPromoRequests] = useState<PromotionRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [supportThreads, setSupportThreads] = useState<SupportThread[]>([]);
  const [activeThread, setActiveThread] = useState<SupportThread | null>(null);
  const [threadMessages, setThreadMessages] = useState<SupportMessage[]>([]);
  const [replyText, setReplyText] = useState('');

  // Action states
  const [playerSearch, setPlayerSearch] = useState('');
  const [banTarget, setBanTarget] = useState<UserProfile | null>(null);
  const [banReason, setBanReason] = useState('');

  // Post commenting as Admin Team
  const [adminCommentPostId, setAdminCommentPostId] = useState<string | null>(null);
  const [adminCommentText, setAdminCommentText] = useState('');

  // Announcements form
  const [newsTitle, setNewsTitle] = useState('');
  const [newsCategory, setNewsCategory] = useState<'Announcement' | 'Patch Notes' | 'Event' | 'Maintenance'>('Announcement');
  const [newsSummary, setNewsSummary] = useState('');
  const [newsContent, setNewsContent] = useState('');
  const [newsImageUrl, setNewsImageUrl] = useState('/src/assets/images/biome_obsidian_bastion_1796288622741.jpg');
  const [flagNewsId, setFlagNewsId] = useState<string | null>(null);
  const [flagNewsReason, setFlagNewsReason] = useState('');

  // Admin application assignment role state
  const [selectedAppRoles, setSelectedAppRoles] = useState<Record<string, AdminRole>>({});
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);

  // Reception Admin Promotion form
  const [promoRequestedRole, setPromoRequestedRole] = useState<AdminRole>('HR Admin');
  const [promoJustification, setPromoJustification] = useState('');

  // Server settings editor
  const [editOnline, setEditOnline] = useState(serverConfigPublic.serverOnline);
  const [editPlayerCount, setEditPlayerCount] = useState(String(serverConfigPublic.onlinePlayers));
  const [editMaxPlayers, setEditMaxPlayers] = useState(String(serverConfigPublic.maxPlayers));
  const [editMotd, setEditMotd] = useState(serverConfigPublic.motd);
  const [editServerIp, setEditServerIp] = useState(serverConfigPrivate.serverIp);
  const [editServerPort, setEditServerPort] = useState(serverConfigPrivate.serverPort);
  const [editServerVersion, setEditServerVersion] = useState(serverConfigPrivate.serverVersion);

  useEffect(() => {
    setEditOnline(serverConfigPublic.serverOnline);
    setEditPlayerCount(String(serverConfigPublic.onlinePlayers));
    setEditMaxPlayers(String(serverConfigPublic.maxPlayers));
    setEditMotd(serverConfigPublic.motd);
  }, [serverConfigPublic]);

  useEffect(() => {
    setEditServerIp(serverConfigPrivate.serverIp);
    setEditServerPort(serverConfigPrivate.serverPort);
    setEditServerVersion(serverConfigPrivate.serverVersion);
  }, [serverConfigPrivate]);

  const role = adminProfile?.role;
  const isSuperAdmin = role === 'Super Admin';
  const isGMSupervisor = role === 'Guild Master Admin Supervisor';
  const isGuildMaster = role === 'Guild Master Admin';
  const isHRSupervisor = role === 'HR Supervisor Admin';
  const isHRAdmin = role === 'HR Admin';
  const isHRAdminSupervisor = role === 'HR Admin Supervisor';
  const isReception = role === 'Reception Admin';

  const canSeeSignups = isSuperAdmin || isGMSupervisor || isGuildMaster || isHRSupervisor || isHRAdmin;
  const canSeePlayers = isSuperAdmin || isGMSupervisor || isGuildMaster || isHRSupervisor || isHRAdmin;
  const canSeeReports = isSuperAdmin || isGMSupervisor || isGuildMaster || isHRSupervisor;
  const canSeeAnnouncements = isSuperAdmin || isGMSupervisor || isGuildMaster;
  const canSeeRecruitment = isSuperAdmin || isGMSupervisor || isGuildMaster || isHRSupervisor || isHRAdminSupervisor;

  const canBanDirectly = isSuperAdmin || isGMSupervisor || isGuildMaster;
  const canSubmitBanRequest = isHRAdmin;
  const canApproveBanRequests = isSuperAdmin || isHRSupervisor;
  const canReviewAdminApps = isSuperAdmin || isHRAdminSupervisor;
  const canToggleRecruitment = isSuperAdmin || isGMSupervisor || isGuildMaster || isHRAdminSupervisor;
  const canModeratePosts = isSuperAdmin || isGMSupervisor || isGuildMaster;
  const canDeleteNewsDirectly = isSuperAdmin || isGMSupervisor;

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5500);
  };

  const writeAuditLog = async (action: string, target: string, details: string) => {
    if (!firebaseUser || !adminProfile) return;
    const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(doc(db, 'audit_logs', logId), {
      actorUid: firebaseUser.uid,
      actorName: adminProfile.username,
      actorRole: adminProfile.role,
      action: action.slice(0, 100),
      target: target.slice(0, 150),
      details: details.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  };

  // Subscribe to Admin Portal Firestore collections based on role
  useEffect(() => {
    if (!firebaseUser || !adminProfile || !isAdminSessionActive) return;
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc')),
        (snap) => setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() } as AuditLog))),
        (err) => console.warn('Audit log read notice:', err.message)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'support_threads'), orderBy('updatedAt', 'desc')),
        (snap) => setSupportThreads(snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportThread))),
        (err) => console.warn('Support threads read notice:', err.message)
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'admins'),
        (snap) => setAdminsList(snap.docs.map((d) => ({ id: d.id, ...d.data() } as AdminAccount))),
        (err) => console.warn('Admins list notice:', err.message)
      )
    );

    if (canSeeSignups || isReception === false) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'pending_users'), orderBy('createdAt', 'desc')),
          (snap) => setPendingUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as PendingUser))),
          (err) => console.warn('Pending users notice:', err.message)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), orderBy('createdAt', 'desc')),
          (snap) => setUsersList(snap.docs.map((d) => ({ id: d.id, ...d.data() } as UserProfile))),
          (err) => console.warn('Users list notice:', err.message)
        )
      );
    }

    if (canSeeReports) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'reports'), orderBy('createdAt', 'desc')),
          (snap) => setReports(snap.docs.map((d) => ({ id: d.id, ...d.data() } as PostReport))),
          (err) => console.warn('Reports notice:', err.message)
        )
      );
    }

    if (canSeeRecruitment) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'admin_applications'), orderBy('createdAt', 'desc')),
          (snap) => setAdminApps(snap.docs.map((d) => ({ id: d.id, ...d.data() } as AdminApplication))),
          (err) => console.warn('Admin apps notice:', err.message)
        )
      );
    }

    if (canApproveBanRequests || canSubmitBanRequest || canBanDirectly) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'ban_requests'), orderBy('createdAt', 'desc')),
          (snap) => setBanRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() } as BanRequest))),
          (err) => console.warn('Ban requests notice:', err.message)
        )
      );
    }

    unsubs.push(
      onSnapshot(
        query(collection(db, 'promotion_requests'), orderBy('createdAt', 'desc')),
        (snap) => setPromoRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() } as PromotionRequest))),
        (err) => console.warn('Promo requests notice:', err.message)
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    firebaseUser,
    adminProfile,
    isAdminSessionActive,
    canSeeSignups,
    canSeeReports,
    canSeeRecruitment,
    canApproveBanRequests,
    canSubmitBanRequest,
    canBanDirectly,
    isReception,
  ]);

  // Active support thread messages
  useEffect(() => {
    if (!activeThread) {
      setThreadMessages([]);
      return;
    }
    const q = query(
      collection(db, 'support_threads', activeThread.id, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(q, (snap) => {
      setThreadMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportMessage)));
    });
    return () => unsub();
  }, [activeThread]);

  const superAdminCount = useMemo(
    () => adminsList.filter((a) => a.active && a.role === 'Super Admin').length,
    [adminsList]
  );
  const gmSupervisorCount = useMemo(
    () => adminsList.filter((a) => a.active && a.role === 'Guild Master Admin Supervisor').length,
    [adminsList]
  );

  if (!firebaseUser || !adminProfile || !isAdminSessionActive) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="voxel-panel p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-[#FFB703] mx-auto" />
          <h1 className="font-pixel text-xl text-white">Staff Authorization Required</h1>
          <p className="text-sm text-[#9AA6B2]">
            Unlock the Admin Portal using your staff ID and password.
          </p>
          <button
            type="button"
            onClick={() => setShowAdminLoginModal(true)}
            className="voxel-btn-gold px-5 py-2.5 text-sm font-bold cursor-pointer"
          >
            Open Admin Login
          </button>
        </div>
      </div>
    );
  }

  // Action Handlers
  const handleApproveSignup = async (pending: PendingUser) => {
    const serverCode = generateServerCode();
    const userId = `usr_${pending.ign.toLowerCase()}_${Date.now().toString(36)}`;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', userId), {
        authUid: '',
        ocName: pending.ocName,
        ign: pending.ign,
        email: pending.email,
        emailLower: pending.emailLower,
        age: pending.age,
        gender: pending.gender,
        country: pending.country,
        passwordHash: pending.passwordHash,
        serverCode,
        serverIp: serverConfigPrivate.serverIp,
        status: 'active',
        banReason: '',
        approvedBy: adminProfile.username,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'pending_users', pending.id), {
        status: 'approved',
        reviewedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await writeAuditLog(
        'PLAYER_APPROVED',
        `${pending.ocName} (${pending.ign})`,
        `Approved registration and assigned Server Code ${serverCode}`
      );

      const emailResult = await sendApprovalEmail({
        toName: pending.ocName,
        toEmail: pending.email,
        ign: pending.ign,
        serverIp: serverConfigPrivate.serverIp,
        serverCode,
      });

      notify(`Approved ${pending.ign} (Code: ${serverCode}). ${emailResult.message}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${userId}`);
    }
  };

  const handleRejectSignup = async (pending: PendingUser) => {
    try {
      await updateDoc(doc(db, 'pending_users', pending.id), {
        status: 'rejected',
        reviewedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('PLAYER_REJECTED', `${pending.ocName} (${pending.ign})`, 'Application declined.');
      notify(`Rejected registration for ${pending.ign}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `pending_users/${pending.id}`);
    }
  };

  const handleBanAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banTarget) return;
    const cleanReason = banReason.trim();
    if (cleanReason.length < 15) {
      notify('Please provide a detailed ban reason (minimum 15 characters).');
      return;
    }

    try {
      if (canBanDirectly) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', banTarget.id), {
          status: 'banned',
          banReason: cleanReason,
          bannedBy: adminProfile.username,
          updatedAt: serverTimestamp(),
        });
        if (banTarget.authUid) {
          batch.update(doc(db, 'users_by_uid', banTarget.authUid), {
            status: 'banned',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        await writeAuditLog('PLAYER_BANNED', `${banTarget.ign}`, `Direct ban: ${cleanReason}`);
        notify(`${banTarget.ign} has been banned.`);
      } else if (canSubmitBanRequest) {
        const banId = `ban_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'ban_requests', banId), {
          targetUserId: banTarget.id,
          targetIgn: banTarget.ign,
          targetOcName: banTarget.ocName,
          reason: cleanReason,
          requestedByUid: firebaseUser.uid,
          requestedByName: adminProfile.username,
          requestedByRole: adminProfile.role,
          status: 'pending',
          reviewedBy: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'BAN_REQUEST_SUBMITTED',
          banTarget.ign,
          `Submitted ban request to HR Supervisor Admin: ${cleanReason}`
        );
        notify(`Ban request for ${banTarget.ign} submitted to Pending Approval queue.`);
      }
      setBanTarget(null);
      setBanReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'ban_action');
    }
  };

  const handleResolveBanRequest = async (req: BanRequest, approve: boolean) => {
    if (!canApproveBanRequests) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'ban_requests', req.id), {
        status: approve ? 'approved' : 'rejected',
        reviewedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      if (approve) {
        const targetUser = usersList.find((u) => u.id === req.targetUserId);
        batch.update(doc(db, 'users', req.targetUserId), {
          status: 'banned',
          banReason: req.reason,
          bannedBy: `${req.requestedByName} (Approved by ${adminProfile.username})`,
          updatedAt: serverTimestamp(),
        });
        if (targetUser?.authUid) {
          batch.update(doc(db, 'users_by_uid', targetUser.authUid), {
            status: 'banned',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      await writeAuditLog(
        approve ? 'BAN_REQUEST_APPROVED' : 'BAN_REQUEST_REJECTED',
        req.targetIgn,
        `Requested by ${req.requestedByName}. Reason: ${req.reason}`
      );
      notify(`Ban request for ${req.targetIgn} ${approve ? 'approved' : 'rejected'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ban_requests/${req.id}`);
    }
  };

  const handleSendAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    const clean = replyText.trim();
    try {
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = writeBatch(db);
      batch.update(doc(db, 'support_threads', activeThread.id), {
        lastMessage: clean.slice(0, 300),
        unreadByAdmin: false,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'support_threads', activeThread.id, 'messages', msgId), {
        senderUid: firebaseUser.uid,
        senderName: `Admin Team · ${adminProfile.username}`,
        senderType: 'admin',
        text: clean.slice(0, 1500),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setReplyText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `support_threads/${activeThread.id}/messages`);
    }
  };

  const handleAdminCommentOnPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminCommentPostId || !adminCommentText.trim()) return;
    const targetPost = communityPosts.find((p) => p.id === adminCommentPostId);
    if (!targetPost) return;
    try {
      const commentId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = writeBatch(db);
      batch.set(doc(db, 'community_posts', adminCommentPostId, 'comments', commentId), {
        authorUid: firebaseUser.uid,
        authorName: 'Admin Team',
        authorBadge: 'Admin Team',
        text: adminCommentText.trim().slice(0, 800),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'community_posts', adminCommentPostId), {
        commentsCount: targetPost.commentsCount + 1,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setAdminCommentPostId(null);
      setAdminCommentText('');
      notify('Comment posted as Admin Team.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `community_posts/${adminCommentPostId}/comments`);
    }
  };

  const handleApproveDeleteReport = async (report: PostReport) => {
    try {
      // Delete image from Firebase Storage if present
      if (report.postStoragePath) {
        try {
          await deleteObject(ref(storage, report.postStoragePath));
        } catch (storageErr) {
          console.warn('Storage delete warning:', storageErr);
        }
      }
      const batch = writeBatch(db);
      batch.delete(doc(db, 'community_posts', report.postId));
      batch.update(doc(db, 'reports', report.id), {
        status: 'deleted',
        resolvedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeAuditLog(
        'REPORT_POST_DELETED',
        report.postTitle,
        `Permanently deleted post by ${report.postAuthorName}. Reason: ${report.reason}`
      );
      notify(`Post "${report.postTitle}" permanently deleted.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `community_posts/${report.postId}`);
    }
  };

  const handleDismissReport = async (report: PostReport) => {
    try {
      await updateDoc(doc(db, 'reports', report.id), {
        status: 'dismissed',
        resolvedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('REPORT_DISMISSED', report.postTitle, `Dismissed report from ${report.reporterName}.`);
      notify('Report dismissed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${report.id}`);
    }
  };

  const handlePublishNews = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const newsId = `news_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await setDoc(doc(db, 'news', newsId), {
        title: newsTitle.trim(),
        category: newsCategory,
        summary: newsSummary.trim(),
        content: newsContent.trim(),
        imageUrl: newsImageUrl.trim(),
        authorName: 'Admin Team',
        authorRole: adminProfile.role,
        authorUid: firebaseUser.uid,
        flaggedForDeletion: false,
        flaggedBy: '',
        flagReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('NEWS_PUBLISHED', newsTitle.trim(), `Category: ${newsCategory}`);
      setNewsTitle('');
      setNewsSummary('');
      setNewsContent('');
      notify('Announcement published to Home and News pages.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'news');
    }
  };

  const handleDeleteNews = async (newsId: string, title: string) => {
    if (!canDeleteNewsDirectly) return;
    try {
      await deleteDoc(doc(db, 'news', newsId));
      await writeAuditLog('NEWS_DELETED', title, 'Deleted announcement.');
      notify(`Deleted announcement "${title}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `news/${newsId}`);
    }
  };

  const handleFlagNewsForDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagNewsId || !flagNewsReason.trim()) return;
    try {
      await updateDoc(doc(db, 'news', flagNewsId), {
        flaggedForDeletion: true,
        flaggedBy: adminProfile.username,
        flagReason: flagNewsReason.trim(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        'NEWS_FLAGGED_FOR_DELETION',
        flagNewsId,
        `Flagged for Guild Master Admin Supervisor review: ${flagNewsReason.trim()}`
      );
      setFlagNewsId(null);
      setFlagNewsReason('');
      notify('Announcement flagged for Guild Master Admin Supervisor review.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `news/${flagNewsId}`);
    }
  };

  const handleToggleRecruitment = async () => {
    if (!canToggleRecruitment) return;
    const nextVal = !serverConfigPublic.recruitmentOpen;
    try {
      await updateDoc(doc(db, 'server_config', 'public'), {
        recruitmentOpen: nextVal,
        updatedAt: serverTimestamp(),
        updatedBy: adminProfile.username,
      });
      await writeAuditLog(
        'RECRUITMENT_TOGGLED',
        'server_config/public',
        `Set Join as Admin on Server visibility to ${nextVal ? 'ON' : 'OFF'}`
      );
      notify(`"Join as Admin on Server" is now ${nextVal ? 'VISIBLE' : 'HIDDEN'} in Player Profiles.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'server_config/public');
    }
  };

  const handleApproveAdminApp = async (app: AdminApplication) => {
    const assignedRole: AdminRole = selectedAppRoles[app.id] || 'Reception Admin';
    if (assignedRole === 'Super Admin' && superAdminCount >= 2) {
      notify('Super Admin limit reached (Max 2 slots total).');
      return;
    }
    if (assignedRole === 'Guild Master Admin Supervisor' && gmSupervisorCount >= 3) {
      notify('Guild Master Admin Supervisor limit reached (Max 3 slots total).');
      return;
    }
    if (!isSuperAdmin && (assignedRole === 'Super Admin' || assignedRole === 'Guild Master Admin Supervisor')) {
      notify('Only Super Admin can assign Super Admin or Guild Master Admin Supervisor slots.');
      return;
    }

    const cleanAdminId = app.desiredAdminUsername.toLowerCase();
    try {
      const batch = writeBatch(db);
      let slotIndex = 0;

      if (assignedRole === 'Super Admin') {
        slotIndex = superAdminCount + 1;
        batch.set(doc(db, 'admin_slots', `super_admin_${slotIndex}`), {
          role: 'Super Admin',
          slotIndex,
          adminId: cleanAdminId,
          assignedAt: serverTimestamp(),
        });
      } else if (assignedRole === 'Guild Master Admin Supervisor') {
        slotIndex = gmSupervisorCount + 1;
        batch.set(doc(db, 'admin_slots', `gms_${slotIndex}`), {
          role: 'Guild Master Admin Supervisor',
          slotIndex,
          adminId: cleanAdminId,
          assignedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'admins', cleanAdminId), {
        adminId: cleanAdminId,
        username: app.desiredAdminUsername,
        email: app.professionalEmail,
        emailLower: app.professionalEmail.toLowerCase(),
        authUid: app.applicantUid,
        role: assignedRole,
        slotIndex,
        passwordHash: app.desiredPasswordHash,
        active: true,
        createdBy: adminProfile.username,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'admins_by_uid', app.applicantUid), {
        adminId: cleanAdminId,
        username: app.desiredAdminUsername,
        role: assignedRole,
        active: true,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'admin_applications', app.id), {
        status: 'approved',
        assignedRole,
        reviewedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await writeAuditLog(
        'ADMIN_HIRED',
        `${app.desiredAdminUsername} (${app.ign})`,
        `Onboarded as ${assignedRole}`
      );
      notify(`Onboarded ${app.desiredAdminUsername} as ${assignedRole}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${cleanAdminId}`);
    }
  };

  const handleRejectAdminApp = async (app: AdminApplication) => {
    try {
      await updateDoc(doc(db, 'admin_applications', app.id), {
        status: 'rejected',
        reviewedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('ADMIN_APP_REJECTED', app.desiredAdminUsername, `Application declined.`);
      notify(`Rejected admin application from ${app.realFullName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admin_applications/${app.id}`);
    }
  };

  const handleSubmitPromotionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (promoJustification.trim().length < 20) {
      notify('Please write at least 20 characters explaining why you are ready for promotion.');
      return;
    }
    try {
      const promoId = `promo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await setDoc(doc(db, 'promotion_requests', promoId), {
        staffUid: firebaseUser.uid,
        staffAdminId: adminProfile.adminId,
        staffUsername: adminProfile.username,
        currentRole: adminProfile.role,
        requestedRole: promoRequestedRole,
        justification: promoJustification.trim(),
        status: 'pending',
        reviewedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('PROMOTION_REQUESTED', adminProfile.username, `Requested ${promoRequestedRole}`);
      setPromoJustification('');
      notify('Promotion request submitted for review.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'promotion_requests');
    }
  };

  const handleResolvePromotion = async (promo: PromotionRequest, approve: boolean) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'promotion_requests', promo.id), {
        status: approve ? 'approved' : 'rejected',
        reviewedBy: adminProfile.username,
        updatedAt: serverTimestamp(),
      });
      if (approve) {
        batch.update(doc(db, 'admins', promo.staffAdminId), {
          role: promo.requestedRole,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'admins_by_uid', promo.staffUid), {
          role: promo.requestedRole,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await writeAuditLog(
        approve ? 'PROMOTION_APPROVED' : 'PROMOTION_REJECTED',
        promo.staffUsername,
        `Requested role: ${promo.requestedRole}`
      );
      notify(`Promotion request ${approve ? 'approved' : 'rejected'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `promotion_requests/${promo.id}`);
    }
  };

  const handleSaveServerSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateDoc(doc(db, 'server_config', 'public'), {
        serverOnline: editOnline,
        onlinePlayers: Math.max(0, Number(editPlayerCount) || 0),
        maxPlayers: Math.max(1, Number(editMaxPlayers) || 100),
        motd: editMotd.trim(),
        updatedAt: serverTimestamp(),
        updatedBy: adminProfile.username,
      });

      if (isSuperAdmin) {
        await setDoc(doc(db, 'server_config', 'private'), {
          serverIp: editServerIp.trim(),
          serverPort: editServerPort.trim(),
          serverVersion: editServerVersion.trim(),
          updatedAt: serverTimestamp(),
        });
      }
      await writeAuditLog('SERVER_CONFIG_UPDATED', 'server_config', 'Updated realm status & connection info');
      notify('Server settings updated in Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'server_config');
    }
  };

  const openPendingSignups = pendingUsers.filter((p) => p.status === 'pending');
  const openReports = reports.filter((r) => r.status === 'open');
  const pendingAdminApps = adminApps.filter((a) => a.status === 'pending');
  const pendingBans = banRequests.filter((b) => b.status === 'pending');
  const pendingPromos = promoRequests.filter((p) => p.status === 'pending');

  const filteredPlayers = usersList.filter((u) => {
    const q = playerSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.ign.toLowerCase().includes(q) ||
      u.ocName.toLowerCase().includes(q) ||
      u.emailLower.includes(q)
    );
  });

  const navTabs: { id: AdminTab; label: string; visible: boolean; count?: number }[] = [
    { id: 'overview', label: 'Overview & Support', visible: true },
    { id: 'signups', label: 'New Users Signup List', visible: canSeeSignups, count: openPendingSignups.length },
    { id: 'players', label: 'Players & Bans', visible: canSeePlayers },
    { id: 'posts', label: 'Post List', visible: true },
    { id: 'reports', label: 'Post Report List', visible: canSeeReports, count: openReports.length },
    { id: 'announcements', label: 'Announcements', visible: canSeeAnnouncements },
    {
      id: 'recruitment',
      label: 'Admins in Hire',
      visible: canSeeRecruitment,
      count: pendingAdminApps.length + pendingBans.length + pendingPromos.length,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header Banner */}
      <div className="voxel-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-2 border-[#FFB703]/60">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#FFB703] font-bold">
            <ShieldCheck className="w-4 h-4" />
            <span>{adminProfile.role}</span>
          </div>
          <h1 className="font-pixel text-2xl text-white">
            The Lost Soles — Command Center
          </h1>
          <p className="text-xs text-[#9AA6B2]">
            Signed in as <strong className="text-white">{adminProfile.username}</strong> ({adminProfile.email})
          </p>
        </div>

        {canToggleRecruitment && (
          <div className="flex items-center gap-3 bg-[#14171A] border border-[#2B3036] px-4 py-2.5">
            <div className="text-xs">
              <p className="font-semibold text-white">Admin Recruitment</p>
              <p className="text-[#8A97A3]">Profile application button</p>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleRecruitment()}
              className={`px-3 py-1.5 text-xs font-bold border cursor-pointer transition-colors ${
                serverConfigPublic.recruitmentOpen
                  ? 'bg-[#38B000] text-[#091404] border-[#52D119]'
                  : 'bg-[#252A2F] text-[#B0BEC5] border-[#3A4149]'
              }`}
            >
              {serverConfigPublic.recruitmentOpen ? 'ON' : 'OFF'}
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div className="p-4 bg-[#38B000]/15 border-2 border-[#38B000] text-sm text-[#E8F5E9] flex items-center justify-between gap-4">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} className="text-xs font-bold cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b-2 border-[#262B31] pb-3">
        {navTabs
          .filter((t) => t.visible)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-[#FFB703] text-[#1A1200] font-bold'
                  : 'bg-[#1A1D20] text-[#B0BEC5] border border-[#2B3036] hover:text-white'
              }`}
            >
              <span>{t.label}</span>
              {typeof t.count === 'number' && t.count > 0 && (
                <span className="px-1.5 py-0.5 text-[11px] font-mono bg-[#121212] text-[#FFB703]">
                  {t.count}
                </span>
              )}
            </button>
          ))}
      </div>

      {/* TAB 1: OVERVIEW & SUPPORT & AUDIT LOG */}
      {tab === 'overview' && (
        <div className="space-y-8">
          {/* Real-Time Stats Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="voxel-panel p-4 space-y-1">
              <p className="text-xs text-[#8A97A3]">Online Players</p>
              <p className="font-mono text-2xl font-bold text-[#66E32B] tabular-nums">
                {serverConfigPublic.serverOnline ? serverConfigPublic.onlinePlayers : 0}
              </p>
            </div>
            <div className="voxel-panel p-4 space-y-1">
              <p className="text-xs text-[#8A97A3]">Registered Players</p>
              <p className="font-mono text-2xl font-bold text-white tabular-nums">
                {usersList.length}
              </p>
            </div>
            <div className="voxel-panel p-4 space-y-1">
              <p className="text-xs text-[#8A97A3]">Pending Applications</p>
              <p className="font-mono text-2xl font-bold text-[#FFB703] tabular-nums">
                {openPendingSignups.length + pendingAdminApps.length}
              </p>
            </div>
            <div className="voxel-panel p-4 space-y-1">
              <p className="text-xs text-[#8A97A3]">Community Posts</p>
              <p className="font-mono text-2xl font-bold text-white tabular-nums">
                {communityPosts.length}
              </p>
            </div>
            <div className="voxel-panel p-4 space-y-1">
              <p className="text-xs text-[#8A97A3]">Active Reports</p>
              <p className="font-mono text-2xl font-bold text-[#FCA5A5] tabular-nums">
                {openReports.length}
              </p>
            </div>
          </div>

          {/* Reception Admin Promotion Application Box */}
          {isReception && (
            <div className="voxel-panel p-6 space-y-4 border border-[#FFB703]/50">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-[#FFB703]" />
                <h2 className="font-pixel text-base text-white">Apply for Promotion</h2>
              </div>
              <p className="text-xs text-[#9AA6B2]">
                Reception Admins who have demonstrated reliable player support may submit a promotion request to senior HR leadership.
              </p>
              <form onSubmit={handleSubmitPromotionRequest} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Requested Rank</label>
                  <select
                    value={promoRequestedRole}
                    onChange={(e) => setPromoRequestedRole(e.target.value as AdminRole)}
                    className="voxel-input w-full px-3 py-2 text-xs"
                  >
                    <option value="HR Admin">HR Admin</option>
                    <option value="Guild Master Admin">Guild Master Admin</option>
                  </select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">
                    Justification &amp; Support Record
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      minLength={20}
                      value={promoJustification}
                      onChange={(e) => setPromoJustification(e.target.value)}
                      placeholder="Summarize your support hours and readiness..."
                      className="voxel-input flex-1 px-3 py-2 text-xs"
                    />
                    <button type="submit" className="voxel-btn-gold px-4 py-2 text-xs font-bold cursor-pointer shrink-0">
                      Submit Request
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Live Admin-Player Support Chat */}
            <div className="lg:col-span-7 voxel-panel p-6 space-y-4 flex flex-col h-[480px]">
              <div className="flex items-center justify-between border-b border-[#262B31] pb-3">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-[#38B000]" />
                  <h2 className="font-pixel text-base text-white">Live Player Support Chat</h2>
                </div>
                <span className="text-xs text-[#8A97A3] font-mono">
                  {supportThreads.length} threads
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 flex-1 min-h-0">
                <div className="sm:col-span-4 border border-[#262B31] bg-[#14171A] overflow-y-auto divide-y divide-[#22272C]">
                  {supportThreads.length === 0 ? (
                    <p className="p-4 text-xs text-[#788591]">No active player messages yet.</p>
                  ) : (
                    supportThreads.map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => setActiveThread(th)}
                        className={`w-full text-left p-3 space-y-1 cursor-pointer transition-colors ${
                          activeThread?.id === th.id ? 'bg-[#20262D]' : 'hover:bg-[#1A1E23]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white truncate">{th.playerName}</span>
                          {th.unreadByAdmin && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-[#FFB703] text-[#1A1200] font-bold">
                              NEW
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-[#8A97A3] truncate">{th.playerIgn}</p>
                        <p className="text-xs text-[#9AA6B2] truncate">{th.lastMessage}</p>
                      </button>
                    ))
                  )}
                </div>

                <div className="sm:col-span-8 flex flex-col border border-[#262B31] bg-[#14171A] min-h-0">
                  {activeThread ? (
                    <>
                      <div className="px-4 py-2.5 border-b border-[#262B31] flex items-center justify-between">
                        <span className="text-xs font-bold text-white">
                          {activeThread.playerName} (@{activeThread.playerIgn})
                        </span>
                        <span className="text-[11px] text-[#38B000]">Replying as Admin Team</span>
                      </div>
                      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                        {threadMessages.map((m) => (
                          <div
                            key={m.id}
                            className={`p-2.5 border text-xs space-y-1 ${
                              m.senderType === 'admin'
                                ? 'bg-[#FFB703]/10 border-[#FFB703]/40 ml-6'
                                : 'bg-[#1B2026] border-[#2C333A] mr-6'
                            }`}
                          >
                            <p
                              className={`font-bold ${
                                m.senderType === 'admin' ? 'text-[#FFB703]' : 'text-[#66E32B]'
                              }`}
                            >
                              {m.senderName}
                            </p>
                            <p className="text-[#ECEFF1]">{m.text}</p>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={handleSendAdminReply} className="p-2.5 border-t border-[#262B31] flex gap-2">
                        <input
                          type="text"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Reply to player..."
                          className="voxel-input flex-1 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={!replyText.trim()}
                          className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    </>
                  ) : (
                    <div className="h-full flex items-center justify-center p-6 text-xs text-[#788591]">
                      Select a player support thread on the left to reply.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Internal Staff Audit Log */}
            <div className="lg:col-span-5 voxel-panel p-6 space-y-4 flex flex-col h-[480px]">
              <div className="flex items-center justify-between border-b border-[#262B31] pb-3">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-[#FFB703]" />
                  <h2 className="font-pixel text-base text-white">Staff Audit Log</h2>
                </div>
                <span className="text-xs text-[#8A97A3]">Immutable</span>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-[#788591]">No audit events recorded yet.</p>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="p-3 bg-[#14171A] border border-[#262B31] space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#FFB703]">{log.action}</span>
                        <span className="text-[11px] text-[#788591]">{formatTime(log.createdAt)}</span>
                      </div>
                      <p className="text-white font-medium">Target: {log.target}</p>
                      <p className="text-[#9AA6B2]">{log.details}</p>
                      <p className="text-[11px] text-[#38B000]">
                        By {log.actorName} ({log.actorRole})
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Live Server Configuration (Super Admin & Guild Master) */}
          {(isSuperAdmin || isGMSupervisor || isGuildMaster) && (
            <form onSubmit={handleSaveServerSettings} className="voxel-panel p-6 space-y-5">
              <div className="flex items-center gap-2 border-b border-[#262B31] pb-3">
                <Settings className="w-5 h-5 text-[#38B000]" />
                <h2 className="font-pixel text-base text-white">Realm Status &amp; Connection Config</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Server Status</label>
                  <select
                    value={editOnline ? 'online' : 'offline'}
                    onChange={(e) => setEditOnline(e.target.value === 'online')}
                    className="voxel-input w-full px-3 py-2 text-xs"
                  >
                    <option value="online">ONLINE</option>
                    <option value="offline">OFFLINE</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Online Players</label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={editPlayerCount}
                    onChange={(e) => setEditPlayerCount(e.target.value)}
                    className="voxel-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Max Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={editMaxPlayers}
                    onChange={(e) => setEditMaxPlayers(e.target.value)}
                    className="voxel-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Hero MOTD</label>
                  <input
                    type="text"
                    maxLength={200}
                    value={editMotd}
                    onChange={(e) => setEditMotd(e.target.value)}
                    className="voxel-input w-full px-3 py-2 text-xs"
                  />
                </div>

                {isSuperAdmin && (
                  <>
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#FFB703]">
                        Official Server IP / ID (Private)
                      </label>
                      <input
                        type="text"
                        value={editServerIp}
                        onChange={(e) => setEditServerIp(e.target.value)}
                        className="voxel-input w-full px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#FFB703]">Port</label>
                      <input
                        type="text"
                        value={editServerPort}
                        onChange={(e) => setEditServerPort(e.target.value)}
                        className="voxel-input w-full px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#FFB703]">Minecraft Version</label>
                      <input
                        type="text"
                        value={editServerVersion}
                        onChange={(e) => setEditServerVersion(e.target.value)}
                        className="voxel-input w-full px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  </>
                )}
              </div>
              <button type="submit" className="voxel-btn-emerald px-5 py-2 text-xs font-bold cursor-pointer">
                Save Realm Configuration
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB 2: NEW USERS SIGNUP LIST */}
      {tab === 'signups' && canSeeSignups && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-pixel text-xl text-white">New Users Signup List</h2>
            <span className="text-xs font-mono text-[#FFB703]">
              {openPendingSignups.length} awaiting review
            </span>
          </div>

          {openPendingSignups.length === 0 ? (
            <div className="voxel-panel p-10 text-center text-sm text-[#9AA6B2]">
              No pending player registrations in the queue.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {openPendingSignups.map((p) => (
                <div key={p.id} className="voxel-panel p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-pixel text-base text-white">{p.ocName}</h3>
                      <p className="text-xs font-mono text-[#38B000]">IGN: {p.ign}</p>
                    </div>
                    <span className="text-xs text-[#9AA6B2]">
                      {getCountryFlag(p.country)} {p.country}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs bg-[#14171A] p-3 border border-[#262B31]">
                    <div>
                      <span className="text-[#788591]">Email:</span>{' '}
                      <span className="text-[#ECEFF1] break-all">{p.email}</span>
                    </div>
                    <div>
                      <span className="text-[#788591]">Age / Gender:</span>{' '}
                      <span className="text-[#ECEFF1]">
                        {p.age} · {p.gender}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleApproveSignup(p)}
                      className="voxel-btn-emerald flex-1 py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Approve &amp; Send EmailJS
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRejectSignup(p)}
                      className="voxel-btn-slate px-4 py-2 text-xs font-semibold text-[#FCA5A5] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PLAYERS & BANS */}
      {tab === 'players' && canSeePlayers && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="font-pixel text-xl text-white">Whitelisted Players</h2>
            <input
              type="text"
              value={playerSearch}
              onChange={(e) => setPlayerSearch(e.target.value)}
              placeholder="Search IGN, OC Name, or email..."
              className="voxel-input px-3.5 py-2 text-xs sm:w-72"
            />
          </div>

          {isHRAdmin && (
            <div className="p-3.5 bg-[#FFB703]/10 border border-[#FFB703]/40 text-xs text-[#FFE082]">
              HR Admin Policy: Initiated bans enter a <strong>Pending Approval</strong> state until approved by an HR Supervisor Admin.
            </div>
          )}

          <div className="voxel-panel overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#2B3036] bg-[#14171A] text-[#8A97A3]">
                <tr>
                  <th className="py-3 px-4">OC Name / IGN</th>
                  <th className="py-3 px-4">Country</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Server Code</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#22272C]">
                {filteredPlayers.map((u) => (
                  <tr key={u.id} className="hover:bg-[#1E2227]">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{u.ocName}</p>
                      <p className="font-mono text-[#38B000]">{u.ign}</p>
                    </td>
                    <td className="py-3 px-4 text-[#CFD8DC]">
                      {getCountryFlag(u.country)} {u.country}
                    </td>
                    <td className="py-3 px-4 text-[#9AA6B2]">{u.email}</td>
                    <td className="py-3 px-4 font-mono text-[#FFB703]">{u.serverCode}</td>
                    <td className="py-3 px-4">
                      {u.status === 'active' ? (
                        <span className="px-2 py-0.5 bg-[#38B000]/15 border border-[#38B000]/50 text-[#66E32B] font-bold">
                          Active
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-[#DC2626]/15 border border-[#DC2626]/60 text-[#FCA5A5] font-bold">
                          Banned
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.status === 'active' && (canBanDirectly || canSubmitBanRequest) && (
                        <button
                          type="button"
                          onClick={() => setBanTarget(u)}
                          className="px-3 py-1.5 bg-[#DC2626]/20 border border-[#DC2626]/60 text-[#FCA5A5] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#DC2626]/30"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {canBanDirectly ? 'Ban Player' : 'Request Ban'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {banTarget && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
              <form onSubmit={handleBanAction} className="voxel-panel-elevated w-full max-w-md p-6 space-y-4">
                <h3 className="font-pixel text-base text-[#FCA5A5]">
                  {canBanDirectly ? 'Issue Permanent Ban' : 'Submit Ban Request for Approval'}
                </h3>
                <p className="text-xs text-[#9AA6B2]">
                  Target: <strong className="text-white">{banTarget.ocName}</strong> (@{banTarget.ign})
                </p>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">
                    Detailed Ban Reason (Min 15 characters)
                  </label>
                  <textarea
                    required
                    minLength={15}
                    maxLength={1000}
                    rows={3}
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="Document exact evidence and rule violated..."
                    className="voxel-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBanTarget(null)}
                    className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#DC2626] text-white text-xs font-bold border border-[#EF4444] cursor-pointer"
                  >
                    {canBanDirectly ? 'Confirm Ban' : 'Submit to HR Supervisor'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: POST LIST & ADMIN TEAM PROFILE */}
      {tab === 'posts' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <h2 className="font-pixel text-xl text-white">Community Post List</h2>
              <p className="text-xs text-[#9AA6B2]">
                Comments submitted here are published under the verified{' '}
                <strong className="text-[#FFB703]">Admin Team</strong> badge.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {communityPosts.map((post) => (
              <div key={post.id} className="voxel-panel overflow-hidden flex flex-col">
                <img
                  src={post.imageUrl}
                  alt={post.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-44 object-cover bg-[#14171A]"
                />
                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-[#8A97A3]">
                      <span>{post.authorName}</span>
                      <span className="tabular-nums">{post.likesCount} likes · {post.commentsCount} comments</span>
                    </div>
                    <h3 className="font-pixel text-sm text-white">{post.title}</h3>
                    <p className="text-xs text-[#B0BEC5] line-clamp-2">{post.caption}</p>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#262B31]">
                    <button
                      type="button"
                      onClick={() => setAdminCommentPostId(post.id)}
                      className="voxel-btn-gold flex-1 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      Comment as Admin Team
                    </button>
                    {canModeratePosts && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (post.storagePath) {
                            try {
                              await deleteObject(ref(storage, post.storagePath));
                            } catch {
                              // ignore storage miss
                            }
                          }
                          await deleteDoc(doc(db, 'community_posts', post.id));
                          await writeAuditLog('POST_MODERATED_DELETE', post.title, `Removed post by ${post.authorName}`);
                          notify(`Deleted community post "${post.title}".`);
                        }}
                        className="p-1.5 bg-[#DC2626]/20 border border-[#DC2626]/60 text-[#FCA5A5] cursor-pointer"
                        title="Delete Post"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {adminCommentPostId && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
              <form onSubmit={handleAdminCommentOnPost} className="voxel-panel-elevated w-full max-w-md p-6 space-y-4">
                <div className="flex items-center gap-2 text-[#FFB703]">
                  <ShieldCheck className="w-5 h-5" />
                  <h3 className="font-pixel text-base">Reply as Admin Team</h3>
                </div>
                <textarea
                  required
                  rows={3}
                  maxLength={800}
                  value={adminCommentText}
                  onChange={(e) => setAdminCommentText(e.target.value)}
                  placeholder="Write an official Admin Team comment..."
                  className="voxel-input w-full px-3 py-2 text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminCommentPostId(null)}
                    className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="voxel-btn-gold px-4 py-2 text-xs font-bold cursor-pointer">
                    Post Official Comment
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: POST REPORT LIST */}
      {tab === 'reports' && canSeeReports && (
        <div className="space-y-6">
          <h2 className="font-pixel text-xl text-white">Post Report Queue</h2>
          {openReports.length === 0 ? (
            <div className="voxel-panel p-10 text-center text-sm text-[#9AA6B2]">
              No open community post reports.
            </div>
          ) : (
            <div className="space-y-4">
              {openReports.map((rep) => (
                <div key={rep.id} className="voxel-panel p-5 flex flex-col md:flex-row gap-5 items-start">
                  {rep.postImageUrl && (
                    <img
                      src={rep.postImageUrl}
                      alt={rep.postTitle}
                      referrerPolicy="no-referrer"
                      className="w-full md:w-44 h-32 object-cover bg-[#14171A] shrink-0"
                    />
                  )}
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center gap-2 text-xs text-[#FCA5A5] font-semibold">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Reported by {rep.reporterName}</span>
                    </div>
                    <h3 className="font-pixel text-base text-white">{rep.postTitle}</h3>
                    <p className="text-xs text-[#9AA6B2]">Author: {rep.postAuthorName}</p>
                    <p className="text-sm text-[#ECEFF1] bg-[#14171A] p-3 border border-[#262B31]">
                      Reason: {rep.reason}
                    </p>
                  </div>
                  <div className="flex flex-row md:flex-col gap-2 shrink-0 w-full md:w-auto">
                    <button
                      type="button"
                      onClick={() => void handleApproveDeleteReport(rep)}
                      className="px-4 py-2 bg-[#DC2626] text-white text-xs font-bold border border-[#EF4444] cursor-pointer"
                    >
                      Approve Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDismissReport(rep)}
                      className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      Dismiss Report
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: ANNOUNCEMENTS PAGE */}
      {tab === 'announcements' && canSeeAnnouncements && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form onSubmit={handlePublishNews} className="lg:col-span-5 voxel-panel p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#262B31] pb-3">
              <Newspaper className="w-5 h-5 text-[#FFB703]" />
              <h2 className="font-pixel text-base text-white">Publish Official News</h2>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">Headline</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={newsTitle}
                onChange={(e) => setNewsTitle(e.target.value)}
                className="voxel-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">Category</label>
              <select
                value={newsCategory}
                onChange={(e) =>
                  setNewsCategory(
                    e.target.value as 'Announcement' | 'Patch Notes' | 'Event' | 'Maintenance'
                  )
                }
                className="voxel-input w-full px-3 py-2 text-xs"
              >
                <option value="Announcement">Announcement</option>
                <option value="Patch Notes">Patch Notes</option>
                <option value="Event">Event</option>
                <option value="Maintenance">Maintenance</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">Banner Image Path</label>
              <input
                type="text"
                value={newsImageUrl}
                onChange={(e) => setNewsImageUrl(e.target.value)}
                className="voxel-input w-full px-3 py-2 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">Summary</label>
              <textarea
                required
                minLength={10}
                maxLength={300}
                rows={2}
                value={newsSummary}
                onChange={(e) => setNewsSummary(e.target.value)}
                className="voxel-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">Full Dispatch Content</label>
              <textarea
                required
                minLength={10}
                maxLength={8000}
                rows={5}
                value={newsContent}
                onChange={(e) => setNewsContent(e.target.value)}
                className="voxel-input w-full px-3 py-2 text-xs"
              />
            </div>

            <button type="submit" className="voxel-btn-emerald w-full py-2.5 text-xs font-bold cursor-pointer">
              Publish Announcement
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <h2 className="font-pixel text-lg text-white">Published Announcements</h2>
            {isGuildMaster && (
              <div className="p-3 bg-[#FFB703]/10 border border-[#FFB703]/40 text-xs text-[#FFE082]">
                Guild Master Admin Restriction: You may flag an announcement for deletion by a Guild Master Admin Supervisor or Super Admin.
              </div>
            )}

            {newsList.map((n) => (
              <div key={n.id} className="voxel-panel p-5 space-y-3">
                {n.flaggedForDeletion && (
                  <div className="p-2.5 bg-[#DC2626]/15 border border-[#DC2626]/60 text-xs text-[#FCA5A5] flex items-center gap-2">
                    <FileWarning className="w-4 h-4 shrink-0" />
                    <span>
                      Flagged for Deletion by <strong>{n.flaggedBy}</strong>: {n.flagReason}
                    </span>
                  </div>
                )}
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-[#FFB703]">
                      {n.category} · {formatTime(n.createdAt)}
                    </p>
                    <h3 className="font-pixel text-base text-white">{n.title}</h3>
                    <p className="text-xs text-[#B0BEC5]">{n.summary}</p>
                  </div>
                  {canDeleteNewsDirectly ? (
                    <button
                      type="button"
                      onClick={() => void handleDeleteNews(n.id, n.title)}
                      className="px-3 py-1.5 bg-[#DC2626]/20 border border-[#DC2626]/60 text-[#FCA5A5] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  ) : (
                    !n.flaggedForDeletion && (
                      <button
                        type="button"
                        onClick={() => setFlagNewsId(n.id)}
                        className="voxel-btn-slate px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5 text-[#FFB703]" />
                        Flag for Deletion
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}

            {flagNewsId && (
              <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
                <form onSubmit={handleFlagNewsForDeletion} className="voxel-panel-elevated w-full max-w-md p-6 space-y-4">
                  <h3 className="font-pixel text-base text-[#FFB703]">
                    Report Announcement to Supervisor
                  </h3>
                  <textarea
                    required
                    minLength={5}
                    maxLength={500}
                    rows={3}
                    value={flagNewsReason}
                    onChange={(e) => setFlagNewsReason(e.target.value)}
                    placeholder="Reason why this announcement should be removed..."
                    className="voxel-input w-full px-3 py-2 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setFlagNewsId(null)}
                      className="voxel-btn-slate px-4 py-2 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="voxel-btn-gold px-4 py-2 text-xs font-bold cursor-pointer">
                      Submit Flag
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: ADMINS IN HIRE (RECRUITMENT, APPLICATIONS, BAN QUEUE, PROMOTIONS, ROSTER) */}
      {tab === 'recruitment' && canSeeRecruitment && (
        <div className="space-y-10">
          {/* Slot Limits & Global Recruitment Toggle */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="voxel-panel p-5 space-y-1">
              <p className="text-xs text-[#8A97A3]">Super Admin Slots</p>
              <p className="font-mono text-xl font-bold text-[#FFB703] tabular-nums">
                {superAdminCount} / {ROLE_SLOT_LIMITS['Super Admin']} Used
              </p>
              <p className="text-[11px] text-[#788591]">Rahin + 1 reserved slot</p>
            </div>
            <div className="voxel-panel p-5 space-y-1">
              <p className="text-xs text-[#8A97A3]">Guild Master Supervisor Slots</p>
              <p className="font-mono text-xl font-bold text-[#38B000] tabular-nums">
                {gmSupervisorCount} / {ROLE_SLOT_LIMITS['Guild Master Admin Supervisor']} Used
              </p>
              <p className="text-[11px] text-[#788591]">Maximum 3 supervisors</p>
            </div>
            <div className="voxel-panel p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-white">Join as Admin Page</p>
                <p className="text-[11px] text-[#8A97A3]">Player Profile Visibility</p>
              </div>
              {canToggleRecruitment && (
                <button
                  type="button"
                  onClick={() => void handleToggleRecruitment()}
                  className={`px-4 py-2 text-xs font-bold border cursor-pointer ${
                    serverConfigPublic.recruitmentOpen
                      ? 'bg-[#38B000] text-[#091404] border-[#52D119]'
                      : 'bg-[#252A2F] text-[#B0BEC5] border-[#3A4149]'
                  }`}
                >
                  {serverConfigPublic.recruitmentOpen ? 'ON' : 'OFF'}
                </button>
              )}
            </div>
          </div>

          {/* Pending Admin Applications */}
          <section className="space-y-4">
            <h2 className="font-pixel text-lg text-white flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#FFB703]" />
              Admin Applications ({pendingAdminApps.length})
            </h2>
            {pendingAdminApps.length === 0 ? (
              <div className="voxel-panel p-6 text-xs text-[#8A97A3]">
                No pending admin applications.
              </div>
            ) : (
              <div className="space-y-4">
                {pendingAdminApps.map((app) => {
                  const expanded = expandedAppId === app.id;
                  const assignableRoles = ADMIN_ROLES.filter((r) => {
                    if (isSuperAdmin) return true;
                    return r !== 'Super Admin' && r !== 'Guild Master Admin Supervisor';
                  });
                  return (
                    <div key={app.id} className="voxel-panel p-5 space-y-4">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <h3 className="font-pixel text-base text-white">
                            {app.realFullName} ·{' '}
                            <span className="font-mono text-[#FFB703]">
                              {app.desiredAdminUsername}
                            </span>
                          </h3>
                          <p className="text-xs text-[#9AA6B2]">
                            IGN: {app.ign} · {getCountryFlag(app.country)} {app.country} · Age {app.age} · Device: {app.primaryDevice} · Fluent English: {app.fluentEnglish ? 'Yes' : 'No'}
                          </p>
                          <p className="text-xs text-[#8A97A3]">{app.professionalEmail}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedAppId(expanded ? null : app.id)}
                          className="voxel-btn-slate px-3.5 py-2 text-xs font-semibold cursor-pointer shrink-0"
                        >
                          {expanded ? 'Hide Vetting Answers' : 'Inspect Full Application'}
                        </button>
                      </div>

                      {expanded && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-[#14171A] p-4 border border-[#262B31]">
                          <div>
                            <p className="font-bold text-[#FFB703]">Languages Spoken</p>
                            <p className="text-[#ECEFF1] mt-0.5">{app.languagesSpoken}</p>
                          </div>
                          <div>
                            <p className="font-bold text-[#FFB703]">Education &amp; Hours/Week</p>
                            <p className="text-[#ECEFF1] mt-0.5">
                              {app.education} · {app.hoursPerWeek}
                            </p>
                          </div>
                          <div className="md:col-span-2">
                            <p className="font-bold text-[#FFB703]">Why Admin?</p>
                            <p className="text-[#CFD8DC] mt-0.5 leading-relaxed">{app.whyAdmin}</p>
                          </div>
                          <div className="md:col-span-2">
                            <p className="font-bold text-[#FFB703]">Moderation Experience</p>
                            <p className="text-[#CFD8DC] mt-0.5 leading-relaxed">
                              {app.moderationExperience}
                            </p>
                          </div>
                          <div className="md:col-span-2">
                            <p className="font-bold text-[#FFB703]">Close Friend Scenario Answer</p>
                            <p className="text-[#CFD8DC] mt-0.5 leading-relaxed">
                              {app.scenarioResponse}
                            </p>
                          </div>
                        </div>
                      )}

                      {canReviewAdminApps && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-[#262B31]">
                          <select
                            value={selectedAppRoles[app.id] || 'Reception Admin'}
                            onChange={(e) =>
                              setSelectedAppRoles((prev) => ({
                                ...prev,
                                [app.id]: e.target.value as AdminRole,
                              }))
                            }
                            className="voxel-input px-3 py-2 text-xs sm:w-64"
                          >
                            {assignableRoles.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleApproveAdminApp(app)}
                            className="voxel-btn-emerald px-4 py-2 text-xs font-bold cursor-pointer"
                          >
                            Approve &amp; Onboard Staff
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRejectAdminApp(app)}
                            className="voxel-btn-slate px-4 py-2 text-xs font-semibold text-[#FCA5A5] cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Ban Approval Queue (HR Admin -> HR Supervisor Admin) */}
          {(canApproveBanRequests || canBanDirectly) && (
            <section className="space-y-4">
              <h2 className="font-pixel text-lg text-white flex items-center gap-2">
                <Ban className="w-5 h-5 text-[#FCA5A5]" />
                Ban Approval Queue ({pendingBans.length})
              </h2>
              {pendingBans.length === 0 ? (
                <div className="voxel-panel p-6 text-xs text-[#8A97A3]">
                  No pending HR ban requests awaiting supervisor review.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingBans.map((b) => (
                    <div key={b.id} className="voxel-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1 text-xs">
                        <p className="font-bold text-white">
                          Target: {b.targetOcName} (@{b.targetIgn})
                        </p>
                        <p className="text-[#9AA6B2]">
                          Requested by {b.requestedByName} ({b.requestedByRole})
                        </p>
                        <p className="text-[#ECEFF1] bg-[#14171A] p-2.5 border border-[#262B31]">
                          {b.reason}
                        </p>
                      </div>
                      {canApproveBanRequests && (
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleResolveBanRequest(b, true)}
                            className="px-3.5 py-2 bg-[#DC2626] text-white text-xs font-bold border border-[#EF4444] cursor-pointer"
                          >
                            Approve Ban
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResolveBanRequest(b, false)}
                            className="voxel-btn-slate px-3.5 py-2 text-xs font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Staff Promotion Requests */}
          <section className="space-y-4">
            <h2 className="font-pixel text-lg text-white flex items-center gap-2">
              <Award className="w-5 h-5 text-[#38B000]" />
              Staff Promotion Requests ({pendingPromos.length})
            </h2>
            {pendingPromos.length === 0 ? (
              <div className="voxel-panel p-6 text-xs text-[#8A97A3]">
                No pending staff promotion requests.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingPromos.map((pr) => (
                  <div key={pr.id} className="voxel-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 text-xs">
                      <p className="font-bold text-white">
                        {pr.staffUsername} · {pr.currentRole} →{' '}
                        <span className="text-[#FFB703]">{pr.requestedRole}</span>
                      </p>
                      <p className="text-[#CFD8DC]">{pr.justification}</p>
                    </div>
                    {(isSuperAdmin || isHRSupervisor || isHRAdminSupervisor) && (
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleResolvePromotion(pr, true)}
                          className="voxel-btn-emerald px-3.5 py-2 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Promote
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolvePromotion(pr, false)}
                          className="voxel-btn-slate px-3.5 py-2 text-xs font-semibold cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Active Staff Roster */}
          <section className="space-y-4">
            <h2 className="font-pixel text-lg text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-[#FFB703]" />
              Active Staff Roster ({adminsList.length})
            </h2>
            <div className="voxel-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#2B3036] bg-[#14171A] text-[#8A97A3]">
                  <tr>
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4">Admin ID</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Onboarded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#22272C]">
                  {adminsList.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3 px-4 font-bold text-white flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-[#FFB703]" />
                        {a.username}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#38B000]">{a.adminId}</td>
                      <td className="py-3 px-4 text-[#FFB703] font-semibold">{a.role}</td>
                      <td className="py-3 px-4 text-[#9AA6B2]">{a.email}</td>
                      <td className="py-3 px-4 text-[#8A97A3]">{a.createdBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
