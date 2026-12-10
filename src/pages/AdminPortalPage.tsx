import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deleteObject, ref } from 'firebase/storage';
import {
  AlertTriangle,
  Award,
  Ban,
  Check,
  CheckCircle2,
  ClipboardList,
  Cloud,
  Copy,
  Database,
  Download,
  FileWarning,
  Flag,
  Mail,
  MessageSquare,
  Newspaper,
  Pencil,
  RefreshCw,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ALL_COUNTRIES, getCountryFlag } from '../lib/countries';
import {
  EmailJSConfigStatus,
  fetchEmailJSConfigStatus,
  sendApprovalEmail,
} from '../lib/emailjs';
import { storage } from '../lib/firebase';
import {
  mirrorApproveUserToFirebaseFirst,
  mirrorBanStatusToFirebaseFirst,
  mirrorCommentToFirebaseFirst,
  mirrorNewsDeleteToFirebaseFirst,
  mirrorNewsPublishToFirebaseFirst,
  mirrorRecruitmentToggleToFirebaseFirst,
  mirrorRejectUserToFirebaseFirst,
  mirrorServerConfigToFirebaseFirst,
  mirrorUpdateUserToFirebaseFirst,
  pullRecordsFromFirebase,
  syncFullStateToFirebase,
} from '../lib/firebaseSync';
import { parseJsonResponse } from '../lib/http';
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
  ServerConfigPrivate,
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

interface SyncStatus {
  kvEnabled: boolean;
  kvStatus: string;
  kvError: string;
  sheetsEnabled: boolean;
  sheetsStatus: string;
  sheetsError: string;
  lastSheetsSyncAt: string;
  stateVersion: number;
  counts: {
    users: number;
    pendingUsers: number;
    communityPosts: number;
    news: number;
    admins: number;
    auditLogs: number;
  };
}

function formatTime(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'number') {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Just now';
}

export function AdminPortalPage() {
  const {
    authToken,
    firebaseUser,
    adminProfile,
    isAdminSessionActive,
    setShowAdminLoginModal,
    signInAdminWithGoogle,
    serverConfigPublic,
    serverConfigPrivate,
    newsList,
    communityPosts,
    refreshPublicData,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [toast, setToast] = useState<string>('');

  // Admin Portal collections from server API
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

  // Reception Admin Promotion form & Super Admin direct promotion / removal
  const [promoRequestedRole, setPromoRequestedRole] = useState<AdminRole>('HR Admin');
  const [promoJustification, setPromoJustification] = useState('');
  const [directPromoteRoles, setDirectPromoteRoles] = useState<Record<string, AdminRole>>({});
  const [promotingAdminId, setPromotingAdminId] = useState<string | null>(null);
  const [staffActionTarget, setStaffActionTarget] = useState<{
    admin: AdminAccount;
    mode: 'revoke' | 'delete';
  } | null>(null);
  const [staffActionBusy, setStaffActionBusy] = useState(false);
  const [backingUpSheets, setBackingUpSheets] = useState(false);
  const [restoringSheets, setRestoringSheets] = useState(false);
  const [testingSheets, setTestingSheets] = useState(false);
  const [savingSheetsUrl, setSavingSheetsUrl] = useState(false);
  const [copyingCodeGs, setCopyingCodeGs] = useState(false);
  const [sheetsUrlInput, setSheetsUrlInput] = useState('');
  const [syncingFirebase, setSyncingFirebase] = useState(false);
  const [importingFirebase, setImportingFirebase] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [emailConfigStatus, setEmailConfigStatus] = useState<EmailJSConfigStatus | null>(null);
  const [emailServiceInput, setEmailServiceInput] = useState('service_ufjq3ra');
  const [emailTemplateInput, setEmailTemplateInput] = useState('');
  const [emailPublicKeyInput, setEmailPublicKeyInput] = useState('');
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);
  const [emailIssueBanner, setEmailIssueBanner] = useState<string>('');
  const [resendingEmailId, setResendingEmailId] = useState<string | null>(null);

  // Edit player modal state
  const [editPlayerTarget, setEditPlayerTarget] = useState<UserProfile | null>(null);
  const [editPlayerOcName, setEditPlayerOcName] = useState('');
  const [editPlayerIgn, setEditPlayerIgn] = useState('');
  const [editPlayerEmail, setEditPlayerEmail] = useState('');
  const [editPlayerAge, setEditPlayerAge] = useState('');
  const [editPlayerGender, setEditPlayerGender] = useState('Prefer not to say');
  const [editPlayerCountry, setEditPlayerCountry] = useState('');
  const [editPlayerServerCode, setEditPlayerServerCode] = useState('');
  const [editPlayerNewPassword, setEditPlayerNewPassword] = useState('');
  const [savingPlayerEdit, setSavingPlayerEdit] = useState(false);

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

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5500);
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!authToken || !isAdminSessionActive) return;
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) return;
      const data = await parseJsonResponse<{
        pendingUsers?: PendingUser[];
        usersList?: UserProfile[];
        adminsList?: AdminAccount[];
        reports?: PostReport[];
        adminApps?: AdminApplication[];
        banRequests?: BanRequest[];
        promoRequests?: PromotionRequest[];
        auditLogs?: AuditLog[];
        supportThreads?: SupportThread[];
        serverConfigPrivate?: ServerConfigPrivate;
        syncStatus?: SyncStatus;
      }>(res);
      if (Array.isArray(data.pendingUsers)) setPendingUsers(data.pendingUsers);
      if (Array.isArray(data.usersList)) setUsersList(data.usersList);
      if (Array.isArray(data.adminsList)) setAdminsList(data.adminsList);
      if (Array.isArray(data.reports)) setReports(data.reports);
      if (Array.isArray(data.adminApps)) setAdminApps(data.adminApps);
      if (Array.isArray(data.banRequests)) setBanRequests(data.banRequests);
      if (Array.isArray(data.promoRequests)) setPromoRequests(data.promoRequests);
      if (Array.isArray(data.auditLogs)) setAuditLogs(data.auditLogs);
      if (Array.isArray(data.supportThreads)) setSupportThreads(data.supportThreads);
      if (data.syncStatus) setSyncStatus(data.syncStatus);
    } catch {
      // ignore transient network errors
    }
  }, [authToken, isAdminSessionActive]);

  const autoFirebaseSyncedRef = useRef(false);

  useEffect(() => {
    if (!authToken || !adminProfile || !isAdminSessionActive) return;
    void loadDashboard();
    void fetchEmailJSConfigStatus(authToken).then((status) => {
      if (status) {
        setEmailConfigStatus(status);
        if (status.serviceID) setEmailServiceInput(status.serviceID);
        if (status.templateID) setEmailTemplateInput(status.templateID);
      }
    });
    const timer = setInterval(() => {
      void loadDashboard();
    }, 5000);
    return () => clearInterval(timer);
  }, [authToken, adminProfile, isAdminSessionActive, loadDashboard]);

  // 1st Data Server (Firebase) <-> Backend <-> 2nd Data Server (Google Sheets) auto-reconciliation
  useEffect(() => {
    if (
      autoFirebaseSyncedRef.current ||
      !isSuperAdmin ||
      !firebaseUser ||
      !authToken ||
      !syncStatus
    ) {
      return;
    }
    autoFirebaseSyncedRef.current = true;
    void (async () => {
      try {
        const pulled = await pullRecordsFromFirebase();
        const importRes = await fetch('/api/admin/import-firebase', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(pulled),
        });
        if (importRes.ok) {
          const imported = await parseJsonResponse<{ importedCount?: number }>(importRes);
          if (imported.importedCount && imported.importedCount > 0) {
            await refreshPublicData();
            await loadDashboard();
          }
        }
      } catch {
        // Non-blocking pull from Firebase First
      }

      if (usersList.length > 0 || pendingUsers.length > 0 || newsList.length > 0 || communityPosts.length > 0) {
        try {
          await syncFullStateToFirebase({
            serverConfigPublic,
            serverConfigPrivate,
            users: usersList,
            pendingUsers,
            news: newsList,
            communityPosts,
            admins: adminsList,
          });
        } catch {
          // Non-blocking background sync to Firebase
        }
      }
    })();
  }, [
    isSuperAdmin,
    firebaseUser,
    authToken,
    syncStatus,
    usersList,
    pendingUsers,
    newsList,
    communityPosts,
    adminsList,
    serverConfigPublic,
    serverConfigPrivate,
    refreshPublicData,
    loadDashboard,
  ]);

  const loadThreadMessages = useCallback(async () => {
    if (!authToken || !activeThread) {
      setThreadMessages([]);
      return;
    }
    try {
      const res = await fetch(`/api/admin/support/${activeThread.id}/messages`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await parseJsonResponse<{ messages?: SupportMessage[] }>(res);
        if (Array.isArray(data.messages)) setThreadMessages(data.messages);
      }
    } catch {
      // ignore
    }
  }, [authToken, activeThread]);

  useEffect(() => {
    if (!activeThread) {
      setThreadMessages([]);
      return;
    }
    void loadThreadMessages();
    const timer = setInterval(() => {
      void loadThreadMessages();
    }, 4000);
    return () => clearInterval(timer);
  }, [activeThread, loadThreadMessages]);

  const superAdminCount = useMemo(
    () => adminsList.filter((a) => a.active && a.role === 'Super Admin').length,
    [adminsList]
  );
  const gmSupervisorCount = useMemo(
    () => adminsList.filter((a) => a.active && a.role === 'Guild Master Admin Supervisor').length,
    [adminsList]
  );

  if (!authToken || !adminProfile || !isAdminSessionActive) {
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

  // Action Handlers wired to server RBAC endpoints
  const handleApproveSignup = async (pending: PendingUser) => {
    try {
      const res = await fetch('/api/admin/approve-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ pendingId: pending.id }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        serverCode?: string;
        user?: UserProfile;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok || !data.serverCode) {
        throw new Error(data.error || 'Failed to approve registration.');
      }

      if (data.user) {
        await mirrorApproveUserToFirebaseFirst({
          pendingId: pending.id,
          reviewedBy: adminProfile.username,
          user: {
            id: data.user.id,
            ocName: data.user.ocName,
            ign: data.user.ign,
            email: data.user.email,
            age: data.user.age,
            gender: data.user.gender,
            country: data.user.country,
            serverCode: data.serverCode,
            serverIp: data.user.serverIp || serverConfigPrivate.serverIp,
            approvedBy: adminProfile.username,
          },
        });
      }

      const emailResult = await sendApprovalEmail(
        {
          toName: pending.ocName,
          toEmail: pending.email,
          ign: pending.ign,
          serverIp: serverConfigPrivate.serverIp,
          serverCode: data.serverCode,
        },
        authToken
      );

      if (!emailResult.sent) {
        setEmailIssueBanner(emailResult.message);
      } else {
        setEmailIssueBanner('');
      }

      await loadDashboard();
      notify(`Approved ${pending.ign} (Code: ${data.serverCode}). ${emailResult.message}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Approval error.');
    }
  };

  const handleRejectSignup = async (pending: PendingUser) => {
    try {
      const res = await fetch('/api/admin/reject-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ pendingId: pending.id }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to reject registration.');
      }
      await mirrorRejectUserToFirebaseFirst(pending.id, adminProfile.username);
      await loadDashboard();
      notify(`Rejected registration for ${pending.ign}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rejection error.');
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
      const res = await fetch('/api/admin/ban-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ targetUserId: banTarget.id, reason: cleanReason }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; mode?: 'direct' | 'pending'; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Ban action failed.');
      }
      if (data.mode === 'direct') {
        await mirrorBanStatusToFirebaseFirst({
          userId: banTarget.id,
          status: 'banned',
          banReason: cleanReason,
          bannedBy: adminProfile.username,
        });
        notify(`${banTarget.ign} has been banned.`);
      } else {
        notify(`Ban request for ${banTarget.ign} submitted to Pending Approval queue.`);
      }
      setBanTarget(null);
      setBanReason('');
      await loadDashboard();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ban error.');
    }
  };

  const handleResolveBanRequest = async (req: BanRequest, approve: boolean) => {
    if (!canApproveBanRequests) return;
    try {
      const res = await fetch('/api/admin/resolve-ban', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ banId: req.id, approve }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to resolve ban request.');
      }
      await loadDashboard();
      notify(`Ban request for ${req.targetIgn} ${approve ? 'approved' : 'rejected'}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to resolve ban request.');
    }
  };

  const handleSendAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    const clean = replyText.trim();
    try {
      const res = await fetch(`/api/admin/support/${activeThread.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ text: clean }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to send reply.');
      }
      setReplyText('');
      await loadThreadMessages();
      await loadDashboard();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reply error.');
    }
  };

  const handleAdminCommentOnPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminCommentPostId || !adminCommentText.trim()) return;
    try {
      await mirrorCommentToFirebaseFirst({
        postId: adminCommentPostId,
        authorName: 'Admin Team',
        authorBadge: 'Admin Team',
        text: adminCommentText.trim(),
      });
      const res = await fetch(`/api/community/posts/${adminCommentPostId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ text: adminCommentText.trim() }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to post official comment.');
      }
      setAdminCommentPostId(null);
      setAdminCommentText('');
      await refreshPublicData();
      notify('Comment posted as Admin Team.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Comment error.');
    }
  };

  const handleDeleteCommunityPost = async (postId: string, title: string, storagePath?: string) => {
    if (!canModeratePosts) return;
    try {
      if (firebaseUser && storagePath && !storagePath.startsWith('local:')) {
        try {
          await deleteObject(ref(storage, storagePath));
        } catch {
          // ignore storage miss
        }
      }
      const res = await fetch(`/api/admin/posts/${postId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to delete community post.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify(`Deleted community post "${title}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete post error.');
    }
  };

  const handleApproveDeleteReport = async (report: PostReport) => {
    try {
      if (firebaseUser && report.postStoragePath && !report.postStoragePath.startsWith('local:')) {
        try {
          await deleteObject(ref(storage, report.postStoragePath));
        } catch {
          // ignore storage miss
        }
      }
      const res = await fetch(`/api/admin/reports/${report.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ action: 'delete' }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to delete reported post.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify(`Post "${report.postTitle}" permanently deleted.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Report action error.');
    }
  };

  const handleDismissReport = async (report: PostReport) => {
    try {
      const res = await fetch(`/api/admin/reports/${report.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ action: 'dismiss' }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to dismiss report.');
      }
      await loadDashboard();
      notify('Report dismissed.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Dismiss report error.');
    }
  };

  const handlePublishNews = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const randomBytes = new Uint8Array(3);
      crypto.getRandomValues(randomBytes);
      const randomHex = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const newsId = `news_${Date.now()}_${randomHex}`;

      await mirrorNewsPublishToFirebaseFirst({
        newsId,
        title: newsTitle.trim(),
        category: newsCategory,
        summary: newsSummary.trim(),
        content: newsContent.trim(),
        imageUrl: newsImageUrl.trim(),
        authorRole: adminProfile.role,
      });

      const res = await fetch('/api/admin/news', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          newsId,
          title: newsTitle.trim(),
          category: newsCategory,
          summary: newsSummary.trim(),
          content: newsContent.trim(),
          imageUrl: newsImageUrl.trim(),
        }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to publish announcement.');
      }
      setNewsTitle('');
      setNewsSummary('');
      setNewsContent('');
      await refreshPublicData();
      await loadDashboard();
      notify('Announcement published to Home and News pages.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Publish announcement error.');
    }
  };

  const handleDeleteNews = async (newsId: string, title: string) => {
    if (!canDeleteNewsDirectly) return;
    try {
      await mirrorNewsDeleteToFirebaseFirst(newsId);
      const res = await fetch(`/api/admin/news/${newsId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to delete announcement.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify(`Deleted announcement "${title}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete announcement error.');
    }
  };

  const handleFlagNewsForDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagNewsId || !flagNewsReason.trim()) return;
    try {
      const res = await fetch(`/api/admin/news/${flagNewsId}/flag`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ reason: flagNewsReason.trim() }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to flag announcement.');
      }
      setFlagNewsId(null);
      setFlagNewsReason('');
      await refreshPublicData();
      await loadDashboard();
      notify('Announcement flagged for Guild Master Admin Supervisor review.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Flag announcement error.');
    }
  };

  const handleToggleRecruitment = async () => {
    if (!canToggleRecruitment) return;
    try {
      await mirrorRecruitmentToggleToFirebaseFirst(
        !serverConfigPublic.recruitmentOpen,
        adminProfile.username
      );
      const res = await fetch('/api/admin/recruitment/toggle', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await parseJsonResponse<{ ok?: boolean; recruitmentOpen?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to toggle recruitment.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify(`"Join as Admin on Server" is now ${data.recruitmentOpen ? 'VISIBLE' : 'HIDDEN'} in Player Profiles.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Toggle error.');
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

    try {
      const res = await fetch(`/api/admin/applications/${app.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ approve: true, assignedRole }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to approve admin application.');
      }
      await loadDashboard();
      notify(`Onboarded ${app.desiredAdminUsername} as ${assignedRole}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Onboarding error.');
    }
  };

  const handleRejectAdminApp = async (app: AdminApplication) => {
    try {
      const res = await fetch(`/api/admin/applications/${app.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ approve: false }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to reject application.');
      }
      await loadDashboard();
      notify(`Rejected admin application from ${app.realFullName}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rejection error.');
    }
  };

  const handleSubmitPromotionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (promoJustification.trim().length < 20) {
      notify('Please write at least 20 characters explaining why you are ready for promotion.');
      return;
    }
    try {
      const res = await fetch('/api/admin/promotions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          requestedRole: promoRequestedRole,
          justification: promoJustification.trim(),
        }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to submit promotion request.');
      }
      setPromoJustification('');
      await loadDashboard();
      notify('Promotion request submitted for review.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Promotion request error.');
    }
  };

  const handleResolvePromotion = async (promo: PromotionRequest, approve: boolean) => {
    try {
      const res = await fetch(`/api/admin/promotions/${promo.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ approve }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to resolve promotion request.');
      }
      await loadDashboard();
      notify(`Promotion request ${approve ? 'approved' : 'rejected'}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Promotion update error.');
    }
  };

  const handleDirectPromoteAdmin = async (admin: AdminAccount) => {
    if (!isSuperAdmin) return;
    const nextRole = directPromoteRoles[admin.adminId] || admin.role;
    if (nextRole === admin.role) {
      notify(`Select a different rank for ${admin.username} before promoting.`);
      return;
    }
    if (nextRole === 'Super Admin' && superAdminCount >= 2) {
      notify('Super Admin limit reached (Max 2 slots total).');
      return;
    }
    if (nextRole === 'Guild Master Admin Supervisor' && gmSupervisorCount >= 3) {
      notify('Guild Master Admin Supervisor limit reached (Max 3 slots total).');
      return;
    }
    setPromotingAdminId(admin.adminId);
    try {
      const res = await fetch(`/api/admin/staff/${encodeURIComponent(admin.adminId)}/role`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update staff role.');
      }
      await loadDashboard();
      notify(`Directly promoted ${admin.username} to ${nextRole}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Direct promotion error.');
    } finally {
      setPromotingAdminId(null);
    }
  };

  const handleConfirmStaffRemoval = async () => {
    if (!isSuperAdmin || !staffActionTarget) return;
    const { admin, mode } = staffActionTarget;
    setStaffActionBusy(true);
    try {
      const endpoint =
        mode === 'revoke'
          ? `/api/admin/staff/${encodeURIComponent(admin.adminId)}/revoke`
          : `/api/admin/staff/${encodeURIComponent(admin.adminId)}`;
      const res = await fetch(endpoint, {
        method: mode === 'revoke' ? 'POST' : 'DELETE',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update admin account.');
      }
      setStaffActionTarget(null);
      await loadDashboard();
      notify(
        mode === 'revoke'
          ? `Removed ${admin.username} from ${admin.role} and revoked admin access.`
          : `Permanently deleted admin account ${admin.username} (${admin.adminId}).`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Admin removal error.');
    } finally {
      setStaffActionBusy(false);
    }
  };

  const handleSaveServerSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPlayers = Math.max(0, Number(editPlayerCount) || 0);
    const numericMax = Math.max(1, Number(editMaxPlayers) || 100);
    try {
      await mirrorServerConfigToFirebaseFirst({
        serverOnline: editOnline,
        onlinePlayers: numericPlayers,
        maxPlayers: numericMax,
        motd: editMotd.trim(),
        updatedBy: adminProfile.username,
        ...(isSuperAdmin
          ? {
              serverIp: editServerIp.trim(),
              serverPort: editServerPort.trim(),
              serverVersion: editServerVersion.trim(),
            }
          : {}),
      });
      const res = await fetch('/api/admin/server-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          serverOnline: editOnline,
          onlinePlayers: numericPlayers,
          maxPlayers: numericMax,
          motd: editMotd.trim(),
          ...(isSuperAdmin
            ? {
                serverIp: editServerIp.trim(),
                serverPort: editServerPort.trim(),
                serverVersion: editServerVersion.trim(),
              }
            : {}),
        }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save server configuration.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify('Realm status and server settings updated.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Configuration save error.');
    }
  };

  const handleManualSheetsBackup = async () => {
    if (!isSuperAdmin || backingUpSheets) return;
    setBackingUpSheets(true);
    try {
      const res = await fetch('/api/admin/backup-sheets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await parseJsonResponse<{ ok?: boolean; syncedAt?: string; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Google Sheets backup failed.');
      }
      await loadDashboard();
      notify('Full realm backup pushed to Google Sheets.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Sheets backup error.');
    } finally {
      setBackingUpSheets(false);
    }
  };

  const handleRestoreFromSheets = async () => {
    if (!isSuperAdmin || restoringSheets) return;
    setRestoringSheets(true);
    try {
      const res = await fetch('/api/admin/restore-sheets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        counts?: { users?: number; communityPosts?: number };
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Google Sheets restore failed.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify(
        `Restored data from Google Sheets (${data.counts?.users ?? 0} players, ${data.counts?.communityPosts ?? 0} posts).`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Sheets restore error.');
    } finally {
      setRestoringSheets(false);
    }
  };

  const handleTestSheetsConnection = async () => {
    if (!isSuperAdmin || testingSheets) return;
    setTestingSheets(true);
    try {
      const res = await fetch('/api/admin/test-sheets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: sheetsUrlInput.trim() }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        supportsPull?: boolean;
        spreadsheetName?: string;
        error?: string;
      }>(res);
      await loadDashboard();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Google Sheets connection check failed.');
      }
      if (data.supportsPull) {
        notify(`Connected to "${data.spreadsheetName || 'Google Sheets'}" with Pull & Restore enabled.`);
      } else {
        notify(
          `Reached "${data.spreadsheetName || 'Google Sheets'}", but Apps Script is on an older Code.gs. Click "Copy Code.gs", paste into Apps Script, and deploy a New version.`
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Sheets test error.');
    } finally {
      setTestingSheets(false);
    }
  };

  const handleSaveSheetsUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingSheetsUrl) return;
    setSavingSheetsUrl(true);
    try {
      const res = await fetch('/api/admin/sheets-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: sheetsUrlInput.trim() }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        cleared?: boolean;
        supportsPull?: boolean;
        spreadsheetName?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update Google Sheets URL.');
      }
      await loadDashboard();
      if (data.cleared) {
        notify('Cleared runtime Sheets URL override (using Secrets value).');
      } else if (data.supportsPull) {
        notify(`Activated Google Sheets endpoint ("${data.spreadsheetName || 'Spreadsheet'}") with Pull & Restore.`);
      } else {
        notify(
          `Saved endpoint ("${data.spreadsheetName || 'Spreadsheet'}"), but it still runs old Code.gs. Click "Copy Code.gs" and redeploy a New version.`
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save Google Sheets URL.');
    } finally {
      setSavingSheetsUrl(false);
    }
  };

  const handleCopyAppsScriptCode = async () => {
    if (!isSuperAdmin || copyingCodeGs) return;
    setCopyingCodeGs(true);
    try {
      const res = await fetch('/api/admin/apps-script-code', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await parseJsonResponse<{ ok?: boolean; code?: string; error?: string }>(res);
      if (!res.ok || !data.ok || !data.code) {
        throw new Error(data.error || 'Could not load Code.gs.');
      }
      await navigator.clipboard.writeText(data.code);
      notify(
        'Copied updated Code.gs to clipboard! Paste into Apps Script, Save, then Deploy -> Manage deployments -> Edit -> New version.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Clipboard copy failed.');
    } finally {
      setCopyingCodeGs(false);
    }
  };

  const handleSaveEmailJsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingEmailConfig) return;
    setSavingEmailConfig(true);
    try {
      const res = await fetch('/api/admin/emailjs-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          serviceID: emailServiceInput.trim(),
          templateID: emailTemplateInput.trim(),
          publicKey: emailPublicKeyInput.trim(),
        }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        status?: EmailJSConfigStatus;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok || !data.status) {
        throw new Error(data.error || 'Failed to save EmailJS settings.');
      }
      setEmailConfigStatus(data.status);
      setEmailPublicKeyInput('');
      setEmailIssueBanner('');
      await loadDashboard();
      notify('EmailJS credentials saved to backend & Google Sheets Data Server!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save EmailJS configuration.');
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleConnectGoogleFirebase = async () => {
    if (connectingGoogle) return;
    setConnectingGoogle(true);
    try {
      const res = await signInAdminWithGoogle();
      notify(res.message);
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleBackupToFirebase = async () => {
    if (!isSuperAdmin || syncingFirebase) return;
    setSyncingFirebase(true);
    try {
      const res = await syncFullStateToFirebase({
        serverConfigPublic,
        serverConfigPrivate,
        users: usersList,
        pendingUsers,
        news: newsList,
        communityPosts,
        admins: adminsList,
      });
      notify(`Synced ${res.syncedCount} record(s) directly to Firebase Firestore (1st Data Server).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Firebase Firestore sync error.');
    } finally {
      setSyncingFirebase(false);
    }
  };

  const handleImportFromFirebase = async () => {
    if (!isSuperAdmin || importingFirebase) return;
    setImportingFirebase(true);
    try {
      const pulled = await pullRecordsFromFirebase();
      const res = await fetch('/api/admin/import-firebase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(pulled),
      });
      const data = await parseJsonResponse<{ ok?: boolean; importedCount?: number; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to import Firebase records.');
      }
      await refreshPublicData();
      await loadDashboard();
      notify(
        data.importedCount
          ? `Imported ${data.importedCount} missing record(s) from Firebase Firestore into backend & Google Sheets.`
          : 'Backend is already up to date with Firebase Firestore.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Firebase import error.');
    } finally {
      setImportingFirebase(false);
    }
  };

  const openPendingSignups = pendingUsers.filter((p) => p.status === 'pending');
  const openReports = reports.filter((r) => r.status === 'open');
  const pendingAdminApps = adminApps.filter((a) => a.status === 'pending');
  const pendingBans = banRequests.filter((b) => b.status === 'pending');
  const pendingPromos = promoRequests.filter((p) => p.status === 'pending');

  const handleUnbanPlayer = async (targetUser: UserProfile) => {
    try {
      const res = await fetch('/api/admin/unban-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ targetUserId: targetUser.id }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to unban player.');
      }
      await mirrorBanStatusToFirebaseFirst({
        userId: targetUser.id,
        status: 'active',
        banReason: '',
        bannedBy: '',
      });
      await loadDashboard();
      notify(`Player ${targetUser.ign} has been unbanned and restored to Active status.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unban error.');
    }
  };

  const openEditPlayerModal = (player: UserProfile) => {
    setEditPlayerTarget(player);
    setEditPlayerOcName(player.ocName);
    setEditPlayerIgn(player.ign);
    setEditPlayerEmail(player.email);
    setEditPlayerAge(String(player.age));
    setEditPlayerGender(player.gender || 'Prefer not to say');
    setEditPlayerCountry(player.country);
    setEditPlayerServerCode(player.serverCode);
    setEditPlayerNewPassword('');
  };

  const handleSavePlayerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPlayerTarget || savingPlayerEdit) return;
    setSavingPlayerEdit(true);
    try {
      const res = await fetch('/api/admin/update-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          targetUserId: editPlayerTarget.id,
          ocName: editPlayerOcName,
          ign: editPlayerIgn,
          email: editPlayerEmail,
          age: Number(editPlayerAge),
          gender: editPlayerGender,
          country: editPlayerCountry,
          serverCode: editPlayerServerCode,
          newPassword: editPlayerNewPassword,
        }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update player data.');
      }
      await mirrorUpdateUserToFirebaseFirst({
        id: editPlayerTarget.id,
        ocName: editPlayerOcName.trim(),
        ign: editPlayerIgn.trim(),
        email: editPlayerEmail.trim(),
        age: Number(editPlayerAge),
        gender: editPlayerGender.trim(),
        country: editPlayerCountry.trim(),
        serverCode: editPlayerServerCode.trim().toUpperCase(),
        serverIp: editPlayerTarget.serverIp || serverConfigPrivate.serverIp,
      });
      setEditPlayerTarget(null);
      setEditPlayerNewPassword('');
      await loadDashboard();
      notify(`Updated player profile for ${editPlayerIgn} and synced backup.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update player data.');
    } finally {
      setSavingPlayerEdit(false);
    }
  };

  const handleResendApprovalEmail = async (player: UserProfile) => {
    if (resendingEmailId) return;
    setResendingEmailId(player.id);
    try {
      const emailResult = await sendApprovalEmail(
        {
          toName: player.ocName,
          toEmail: player.email,
          ign: player.ign,
          serverIp: player.serverIp || serverConfigPrivate.serverIp,
          serverCode: player.serverCode,
        },
        authToken
      );
      if (!emailResult.sent) {
        setEmailIssueBanner(emailResult.message);
      } else {
        setEmailIssueBanner('');
      }
      notify(emailResult.message);
    } finally {
      setResendingEmailId(null);
    }
  };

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
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className="voxel-btn-emerald px-5 py-2 text-xs font-bold cursor-pointer">
                  Save Realm Configuration
                </button>
                {isSuperAdmin && (
                  <>
                    <button
                      type="button"
                      disabled={backingUpSheets}
                      onClick={() => void handleManualSheetsBackup()}
                      className="voxel-btn-gold px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {backingUpSheets ? 'Syncing to Sheets...' : 'Backup to Google Sheets'}
                    </button>
                    <button
                      type="button"
                      disabled={restoringSheets}
                      onClick={() => void handleRestoreFromSheets()}
                      className="voxel-btn-slate px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {restoringSheets ? 'Restoring...' : 'Restore from Google Sheets'}
                    </button>
                  </>
                )}
              </div>
            </form>
          )}

          {/* Backend, Firebase Firestore & Google Sheets Data Server Panel */}
          {isSuperAdmin && (
            <div className="voxel-panel p-6 space-y-5 border border-[#38B000]/40">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262B31] pb-3">
                <div className="flex items-center gap-2">
                  <Database className="w-5 h-5 text-[#FFB703]" />
                  <h2 className="font-pixel text-base text-white">
                    Data Servers &amp; Backup Center (1st: Firebase · 2nd: Google Sheets)
                  </h2>
                </div>
                <span className="text-xs font-mono text-[#9AA6B2]">
                  Users: {syncStatus?.counts?.users ?? usersList.length} · Pending:{' '}
                  {syncStatus?.counts?.pendingUsers ?? openPendingSignups.length} · Posts:{' '}
                  {syncStatus?.counts?.communityPosts ?? communityPosts.length} · Logs:{' '}
                  {syncStatus?.counts?.auditLogs ?? auditLogs.length}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1st Data Server: Firebase Firestore (Primary) */}
                <div className="bg-[#14171A] border border-[#FFB703]/35 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Cloud className="w-4 h-4 text-[#FFB703]" />
                      1st Data Server · Firebase
                    </span>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 border ${
                        firebaseUser
                          ? 'bg-[#38B000]/15 text-[#66E32B] border-[#38B000]/40'
                          : 'bg-[#FFB703]/15 text-[#FFE082] border-[#FFB703]/40'
                      }`}
                    >
                      {firebaseUser ? 'PRIMARY LIVE' : 'CONNECT GOOGLE'}
                    </span>
                  </div>
                  <p className="text-xs text-[#9AA6B2]">
                    {firebaseUser
                      ? `Connected as ${firebaseUser.email || firebaseUser.uid} — primary database auto-syncing with Google Sheets.`
                      : 'Primary Firestore database. Connect Google to sync protected collections & mirror live changes to Google Sheets.'}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {!firebaseUser && (
                      <button
                        type="button"
                        disabled={connectingGoogle}
                        onClick={() => void handleConnectGoogleFirebase()}
                        className="voxel-btn-gold px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        {connectingGoogle ? 'Connecting...' : 'Connect Google'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={syncingFirebase || !firebaseUser}
                      onClick={() => void handleBackupToFirebase()}
                      className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {syncingFirebase ? 'Syncing...' : 'Push to Firebase'}
                    </button>
                    <button
                      type="button"
                      disabled={importingFirebase || !firebaseUser}
                      onClick={() => void handleImportFromFirebase()}
                      className="voxel-btn-slate px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {importingFirebase ? 'Pulling...' : 'Pull from Firebase'}
                    </button>
                  </div>
                </div>

                {/* 2nd Data Server: Google Sheets (Apps Script) */}
                <div className="bg-[#14171A] border border-[#38B000]/35 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Database className="w-4 h-4 text-[#38B000]" />
                      2nd Data Server · Sheets
                    </span>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 border ${
                        syncStatus?.sheetsStatus === 'ok'
                          ? 'bg-[#38B000]/15 text-[#66E32B] border-[#38B000]/40'
                          : syncStatus?.sheetsStatus === 'error'
                          ? 'bg-[#DC2626]/15 text-[#FCA5A5] border-[#DC2626]/50'
                          : 'bg-[#252A2F] text-[#CBD5E1] border-[#3A4149]'
                      }`}
                    >
                      {(syncStatus?.sheetsStatus || 'pending').toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-[#9AA6B2]">
                    Secondary full data server &amp; failover. Auto-saves every write and restores automatically on cold start (no Google login needed).
                  </p>
                  {syncStatus?.sheetsError && (
                    <p className="text-[11px] text-[#FCA5A5] bg-[#DC2626]/10 border border-[#DC2626]/40 p-2 break-words">
                      {syncStatus.sheetsError}
                    </p>
                  )}
                  {syncStatus?.lastSheetsSyncAt && (
                    <p className="text-[11px] font-mono text-[#788591]">
                      Last sync: {syncStatus.lastSheetsSyncAt}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={backingUpSheets}
                      onClick={() => void handleManualSheetsBackup()}
                      className="voxel-btn-gold px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {backingUpSheets ? 'Pushing...' : 'Push to Sheets'}
                    </button>
                    <button
                      type="button"
                      disabled={restoringSheets}
                      onClick={() => void handleRestoreFromSheets()}
                      className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {restoringSheets ? 'Pulling...' : 'Pull & Restore'}
                    </button>
                    <button
                      type="button"
                      disabled={testingSheets}
                      onClick={() => void handleTestSheetsConnection()}
                      className="voxel-btn-slate px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {testingSheets ? 'Testing...' : 'Test'}
                    </button>
                    <button
                      type="button"
                      disabled={copyingCodeGs}
                      onClick={() => void handleCopyAppsScriptCode()}
                      className="voxel-btn-slate px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copyingCodeGs ? 'Copying...' : 'Copy Code.gs'}
                    </button>
                  </div>
                  <form onSubmit={handleSaveSheetsUrl} className="pt-2 border-t border-[#22272C] space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#CBD5E1]">
                      Switch / Test Apps Script /exec URL
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="url"
                        value={sheetsUrlInput}
                        onChange={(e) => setSheetsUrlInput(e.target.value)}
                        placeholder="https://script.google.com/macros/s/.../exec"
                        className="voxel-input flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono"
                      />
                      <button
                        type="submit"
                        disabled={savingSheetsUrl}
                        className="voxel-btn-emerald px-2.5 py-1.5 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-60"
                      >
                        {savingSheetsUrl ? 'Saving...' : 'Apply'}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Server KV Storage Card */}
                <div className="bg-[#14171A] border border-[#262B31] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <RefreshCw className="w-4 h-4 text-[#9AA6B2]" />
                      Backend Cloud KV Cache
                    </span>
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 border ${
                        syncStatus?.kvStatus === 'ok'
                          ? 'bg-[#38B000]/15 text-[#66E32B] border-[#38B000]/40'
                          : syncStatus?.kvStatus === 'error'
                          ? 'bg-[#DC2626]/15 text-[#FCA5A5] border-[#DC2626]/50'
                          : 'bg-[#252A2F] text-[#CBD5E1] border-[#3A4149]'
                      }`}
                    >
                      {(syncStatus?.kvStatus || 'pending').toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-[#9AA6B2]">
                    State revision:{' '}
                    <span className="font-mono text-white">{syncStatus?.stateVersion || 0}</span>
                  </p>
                  {syncStatus?.kvError && (
                    <p className="text-[11px] text-[#FCA5A5] bg-[#DC2626]/10 border border-[#DC2626]/40 p-2 break-words">
                      {syncStatus.kvError}
                    </p>
                  )}
                  {!syncStatus?.kvError && (
                    <p className="text-[11px] text-[#788591]">
                      KV writes automatically fail over to Google Sheets if unavailable.
                    </p>
                  )}
                </div>
              </div>

              {/* EmailJS & Vercel Environment Variable Configuration */}
              <div className="bg-[#14171A] border border-[#262B31] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-[#FFB703]" />
                    EmailJS Delivery &amp; Vercel Auto-Hosting Config
                  </span>
                  <span
                    className={`text-[11px] font-mono px-2 py-0.5 border ${
                      emailConfigStatus?.configured
                        ? 'bg-[#38B000]/15 text-[#66E32B] border-[#38B000]/40'
                        : 'bg-[#FFB703]/15 text-[#FFE082] border-[#FFB703]/40'
                    }`}
                  >
                    {emailConfigStatus?.configured ? 'EMAILJS READY' : 'NEEDS SETUP'}
                  </span>
                </div>
                <p className="text-xs text-[#9AA6B2]">
                  Secrets stored in AI Studio do not transfer automatically when uploading to Vercel. Either add{' '}
                  <code className="text-[#CBD5E1]">GOOGLE_SHEETS_APP_SCRIPT_URL</code>,{' '}
                  <code className="text-[#CBD5E1]">EMAILJS_SERVICE_ID</code>,{' '}
                  <code className="text-[#CBD5E1]">EMAILJS_TEMPLATE_ID</code>, and{' '}
                  <code className="text-[#CBD5E1]">EMAILJS_PUBLIC_KEY</code> in{' '}
                  <strong>Vercel → Settings → Environment Variables</strong>, or save EmailJS below to persist it in Google Sheets.
                </p>
                <form onSubmit={handleSaveEmailJsConfig} className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-1">
                  <input
                    type="text"
                    value={emailServiceInput}
                    onChange={(e) => setEmailServiceInput(e.target.value)}
                    placeholder="service_xxxxxxx"
                    aria-label="EmailJS Service ID"
                    className="voxel-input px-2.5 py-1.5 text-xs font-mono"
                    required
                  />
                  <input
                    type="text"
                    value={emailTemplateInput}
                    onChange={(e) => setEmailTemplateInput(e.target.value)}
                    placeholder="template_xxxxxxx"
                    aria-label="EmailJS Template ID"
                    className="voxel-input px-2.5 py-1.5 text-xs font-mono"
                    required
                  />
                  <input
                    type="text"
                    value={emailPublicKeyInput}
                    onChange={(e) => setEmailPublicKeyInput(e.target.value)}
                    placeholder={emailConfigStatus?.configured ? 'New Public Key (to update)' : 'EmailJS Public Key'}
                    aria-label="EmailJS Public Key"
                    className="voxel-input px-2.5 py-1.5 text-xs font-mono"
                    required
                  />
                  <button
                    type="submit"
                    disabled={savingEmailConfig}
                    className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {savingEmailConfig ? 'Saving...' : 'Save EmailJS Config'}
                  </button>
                </form>
              </div>
            </div>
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

          {emailConfigStatus && !emailConfigStatus.configured && (
            <div className="p-4 bg-[#FFB703]/10 border border-[#FFB703]/50 text-xs text-[#FFE082] space-y-3">
              <div>
                <strong>EmailJS is not configured on this host yet.</strong> AI Studio Secrets do not copy over when deploying to Vercel. Add{' '}
                <strong>EMAILJS_SERVICE_ID</strong>, <strong>EMAILJS_TEMPLATE_ID</strong>, and{' '}
                <strong>EMAILJS_PUBLIC_KEY</strong> (plus <strong>GOOGLE_SHEETS_APP_SCRIPT_URL</strong>) to Vercel Environment Variables
                {isSuperAdmin ? ', or save your EmailJS IDs right here:' : '.'}
              </div>
              {isSuperAdmin && (
                <form onSubmit={handleSaveEmailJsConfig} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={emailServiceInput}
                    onChange={(e) => setEmailServiceInput(e.target.value)}
                    placeholder="service_xxxxxxx"
                    aria-label="EmailJS Service ID"
                    className="voxel-input px-2.5 py-1.5 text-xs font-mono text-white"
                    required
                  />
                  <input
                    type="text"
                    value={emailTemplateInput}
                    onChange={(e) => setEmailTemplateInput(e.target.value)}
                    placeholder="template_xxxxxxx"
                    aria-label="EmailJS Template ID"
                    className="voxel-input px-2.5 py-1.5 text-xs font-mono text-white"
                    required
                  />
                  <input
                    type="text"
                    value={emailPublicKeyInput}
                    onChange={(e) => setEmailPublicKeyInput(e.target.value)}
                    placeholder="EmailJS Public Key"
                    aria-label="EmailJS Public Key"
                    className="voxel-input px-2.5 py-1.5 text-xs font-mono text-white"
                    required
                  />
                  <button
                    type="submit"
                    disabled={savingEmailConfig}
                    className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {savingEmailConfig ? 'Saving...' : 'Save EmailJS'}
                  </button>
                </form>
              )}
            </div>
          )}

          {emailConfigStatus?.configured && emailConfigStatus.serviceIdLooksInvalid && (
            <div className="p-3.5 bg-[#DC2626]/15 border border-[#DC2626]/60 text-xs text-[#FCA5A5]">
              <strong>EmailJS Warning:</strong> Your <code>EMAILJS_SERVICE_ID</code> does not start with{' '}
              <code>service_</code>. Open <strong>EmailJS → Email Services</strong> and copy your{' '}
              <code>service_xxxxxxx</code> ID (do not put your Private Key in <code>EMAILJS_SERVICE_ID</code>).
            </div>
          )}

          {emailIssueBanner && (
            <div className="p-3.5 bg-[#DC2626]/15 border border-[#DC2626]/60 text-xs text-[#FCA5A5] flex items-start justify-between gap-3">
              <span>{emailIssueBanner}</span>
              <button
                type="button"
                onClick={() => setEmailIssueBanner('')}
                className="text-white/80 hover:text-white font-bold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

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
            <div>
              <h2 className="font-pixel text-xl text-white">Whitelisted Players</h2>
              {emailConfigStatus?.configured && (
                <p className="text-[11px] font-mono text-[#788591] mt-1">
                  EmailJS: <span className="text-[#CBD5E1]">{emailConfigStatus.serviceID}</span> · Template:{' '}
                  <span className="text-[#CBD5E1]">{emailConfigStatus.templateID}</span>
                </p>
              )}
            </div>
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

          {emailIssueBanner && (
            <div className="p-3.5 bg-[#DC2626]/15 border border-[#DC2626]/60 text-xs text-[#FCA5A5] flex items-start justify-between gap-3">
              <span>{emailIssueBanner}</span>
              <button
                type="button"
                onClick={() => setEmailIssueBanner('')}
                className="text-white/80 hover:text-white font-bold cursor-pointer"
              >
                Dismiss
              </button>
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
                      <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEditPlayerModal(u)}
                          className="px-2.5 py-1.5 bg-[#262B31] border border-[#3A424B] text-[#E2E8F0] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#323941]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        {u.status === 'active' && (
                          <button
                            type="button"
                            disabled={resendingEmailId === u.id}
                            onClick={() => void handleResendApprovalEmail(u)}
                            className="px-2.5 py-1.5 bg-[#0EA5E9]/15 border border-[#0EA5E9]/50 text-[#7DD3FC] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#0EA5E9]/25 disabled:opacity-50"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {resendingEmailId === u.id ? 'Sending...' : 'Resend Email'}
                          </button>
                        )}
                        {u.status === 'active' && (canBanDirectly || canSubmitBanRequest) && (
                          <button
                            type="button"
                            onClick={() => setBanTarget(u)}
                            className="px-2.5 py-1.5 bg-[#DC2626]/20 border border-[#DC2626]/60 text-[#FCA5A5] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#DC2626]/30"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            {canBanDirectly ? 'Ban Player' : 'Request Ban'}
                          </button>
                        )}
                        {u.status === 'banned' && (canBanDirectly || isHRSupervisor) && (
                          <button
                            type="button"
                            onClick={() => void handleUnbanPlayer(u)}
                            className="px-2.5 py-1.5 bg-[#38B000]/20 border border-[#38B000]/60 text-[#66E32B] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#38B000]/30"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Unban Player
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editPlayerTarget && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 overflow-y-auto">
              <form
                onSubmit={handleSavePlayerEdit}
                className="voxel-panel-elevated w-full max-w-lg p-6 space-y-4 my-auto"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-pixel text-base text-white">
                    Edit Player Data — @{editPlayerTarget.ign}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditPlayerTarget(null)}
                    className="text-xs text-[#9AA6B2] hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1">
                    <label className="block font-semibold text-[#CBD5E1]">OC Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={50}
                      value={editPlayerOcName}
                      onChange={(e) => setEditPlayerOcName(e.target.value)}
                      className="voxel-input w-full px-3 py-2"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-semibold text-[#CBD5E1]">Minecraft IGN</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      value={editPlayerIgn}
                      onChange={(e) => setEditPlayerIgn(e.target.value)}
                      className="voxel-input w-full px-3 py-2 font-mono"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="block font-semibold text-[#CBD5E1]">Email Address</label>
                    <input
                      type="email"
                      required
                      value={editPlayerEmail}
                      onChange={(e) => setEditPlayerEmail(e.target.value)}
                      className="voxel-input w-full px-3 py-2"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-semibold text-[#CBD5E1]">Age</label>
                    <input
                      type="number"
                      required
                      min={13}
                      max={120}
                      value={editPlayerAge}
                      onChange={(e) => setEditPlayerAge(e.target.value)}
                      className="voxel-input w-full px-3 py-2"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-semibold text-[#CBD5E1]">Gender</label>
                    <select
                      value={editPlayerGender}
                      onChange={(e) => setEditPlayerGender(e.target.value)}
                      className="voxel-input w-full px-3 py-2"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Non-binary">Non-binary</option>
                      <option value="Prefer not to say">Prefer not to say</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block font-semibold text-[#CBD5E1]">Country</label>
                    <select
                      required
                      value={editPlayerCountry}
                      onChange={(e) => setEditPlayerCountry(e.target.value)}
                      className="voxel-input w-full px-3 py-2"
                    >
                      {!ALL_COUNTRIES.some((c) => c.name === editPlayerCountry) && editPlayerCountry && (
                        <option value={editPlayerCountry}>{editPlayerCountry}</option>
                      )}
                      {ALL_COUNTRIES.map((c) => (
                        <option key={c.code} value={c.name}>
                          {c.flag} {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block font-semibold text-[#CBD5E1]">Server Code</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      value={editPlayerServerCode}
                      onChange={(e) => setEditPlayerServerCode(e.target.value.toUpperCase())}
                      className="voxel-input w-full px-3 py-2 font-mono text-[#FFB703]"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="block font-semibold text-[#CBD5E1]">
                      Reset Password <span className="text-[#788591] font-normal">(optional, min 6 chars)</span>
                    </label>
                    <input
                      type="password"
                      minLength={6}
                      maxLength={128}
                      value={editPlayerNewPassword}
                      onChange={(e) => setEditPlayerNewPassword(e.target.value)}
                      placeholder="Leave blank to keep existing password"
                      className="voxel-input w-full px-3 py-2"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditPlayerTarget(null)}
                    className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPlayerEdit}
                    className="voxel-btn-emerald px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingPlayerEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          )}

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
                        onClick={() => void handleDeleteCommunityPost(post.id, post.title, post.storagePath)}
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-pixel text-lg text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-[#FFB703]" />
                Active Staff Roster ({adminsList.filter((a) => a.active).length} active)
              </h2>
              {isSuperAdmin && (
                <span className="text-xs text-[#38B000] font-semibold">
                  Super Admin Control: Promote, remove from role, or delete admin accounts
                </span>
              )}
            </div>
            <div className="voxel-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#2B3036] bg-[#14171A] text-[#8A97A3]">
                  <tr>
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4">Admin ID</th>
                    <th className="py-3 px-4">Role / Status</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Onboarded By</th>
                    {isSuperAdmin && <th className="py-3 px-4 text-right">Super Admin Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#22272C]">
                  {adminsList.map((a) => {
                    const selectedRole = directPromoteRoles[a.adminId] ?? a.role;
                    const isSelf = a.adminId === adminProfile.adminId;
                    return (
                      <tr key={a.id} className={!a.active ? 'opacity-65' : ''}>
                        <td className="py-3 px-4 font-bold text-white flex items-center gap-1.5">
                          <Shield className={`w-3.5 h-3.5 ${a.active ? 'text-[#FFB703]' : 'text-[#788591]'}`} />
                          {a.username}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#38B000]">{a.adminId}</td>
                        <td className="py-3 px-4 font-semibold">
                          {a.active ? (
                            <span className="text-[#FFB703]">{a.role}</span>
                          ) : (
                            <span className="px-2 py-0.5 bg-[#DC2626]/15 border border-[#DC2626]/60 text-[#FCA5A5]">
                              Removed ({a.role})
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[#9AA6B2]">{a.email}</td>
                        <td className="py-3 px-4 text-[#8A97A3]">{a.createdBy}</td>
                        {isSuperAdmin && (
                          <td className="py-3 px-4 text-right">
                            {isSelf ? (
                              <span className="text-[11px] text-[#788591] font-mono">
                                Current Session
                              </span>
                            ) : (
                              <div className="inline-flex flex-wrap items-center justify-end gap-2">
                                {a.active && (
                                  <>
                                    <select
                                      value={selectedRole}
                                      onChange={(e) =>
                                        setDirectPromoteRoles((prev) => ({
                                          ...prev,
                                          [a.adminId]: e.target.value as AdminRole,
                                        }))
                                      }
                                      className="voxel-input px-2.5 py-1.5 text-xs"
                                    >
                                      {ADMIN_ROLES.map((r) => (
                                        <option key={r} value={r}>
                                          {r}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={
                                        promotingAdminId === a.adminId || selectedRole === a.role
                                      }
                                      onClick={() => void handleDirectPromoteAdmin(a)}
                                      className="voxel-btn-gold px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      {promotingAdminId === a.adminId ? 'Saving...' : 'Promote'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setStaffActionTarget({ admin: a, mode: 'revoke' })}
                                      className="px-2.5 py-1.5 bg-[#FFB703]/15 border border-[#FFB703]/50 text-[#FFB703] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#FFB703]/25"
                                      title="Remove from admin role"
                                    >
                                      <UserMinus className="w-3.5 h-3.5" />
                                      Remove
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setStaffActionTarget({ admin: a, mode: 'delete' })}
                                  className="px-2.5 py-1.5 bg-[#DC2626]/20 border border-[#DC2626]/60 text-[#FCA5A5] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#DC2626]/30"
                                  title="Delete admin account permanently"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete Account
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {staffActionTarget && (
              <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
                <div className="voxel-panel-elevated w-full max-w-md p-6 space-y-4 border-2 border-[#DC2626]/60">
                  <div className="flex items-center gap-2 text-[#FCA5A5]">
                    {staffActionTarget.mode === 'revoke' ? (
                      <UserMinus className="w-5 h-5 text-[#FFB703]" />
                    ) : (
                      <Trash2 className="w-5 h-5 text-[#FCA5A5]" />
                    )}
                    <h3 className="font-pixel text-base text-white">
                      {staffActionTarget.mode === 'revoke'
                        ? 'Remove Admin Privileges'
                        : 'Delete Admin Account'}
                    </h3>
                  </div>
                  <p className="text-xs text-[#CFD8DC] leading-relaxed">
                    {staffActionTarget.mode === 'revoke' ? (
                      <>
                        Remove <strong className="text-white">{staffActionTarget.admin.username}</strong> (@
                        <span className="font-mono">{staffActionTarget.admin.adminId}</span>) from{' '}
                        <strong className="text-[#FFB703]">{staffActionTarget.admin.role}</strong> and immediately revoke their Admin Portal access?
                      </>
                    ) : (
                      <>
                        Permanently delete the admin account for{' '}
                        <strong className="text-white">{staffActionTarget.admin.username}</strong> (@
                        <span className="font-mono">{staffActionTarget.admin.adminId}</span>)? They will lose all staff access and their credentials will be removed.
                      </>
                    )}
                  </p>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={staffActionBusy}
                      onClick={() => setStaffActionTarget(null)}
                      className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={staffActionBusy}
                      onClick={() => void handleConfirmStaffRemoval()}
                      className={`px-4 py-2 text-xs font-bold border cursor-pointer disabled:opacity-60 ${
                        staffActionTarget.mode === 'revoke'
                          ? 'bg-[#FFB703] text-[#1A1200] border-[#FFD166]'
                          : 'bg-[#DC2626] text-white border-[#EF4444]'
                      }`}
                    >
                      {staffActionBusy
                        ? 'Processing...'
                        : staffActionTarget.mode === 'revoke'
                        ? 'Confirm Remove'
                        : 'Delete Account'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
