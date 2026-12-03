export type AdminRole =
  | 'Super Admin'
  | 'Guild Master Admin Supervisor'
  | 'Guild Master Admin'
  | 'HR Supervisor Admin'
  | 'HR Admin'
  | 'HR Admin Supervisor'
  | 'Reception Admin';

export const ADMIN_ROLES: AdminRole[] = [
  'Super Admin',
  'Guild Master Admin Supervisor',
  'Guild Master Admin',
  'HR Supervisor Admin',
  'HR Admin',
  'HR Admin Supervisor',
  'Reception Admin',
];

export const ROLE_RANK: Record<AdminRole, number> = {
  'Super Admin': 7,
  'Guild Master Admin Supervisor': 6,
  'Guild Master Admin': 5,
  'HR Supervisor Admin': 4,
  'HR Admin Supervisor': 4,
  'HR Admin': 3,
  'Reception Admin': 1,
};

export const ROLE_SLOT_LIMITS: Partial<Record<AdminRole, number>> = {
  'Super Admin': 2,
  'Guild Master Admin Supervisor': 3,
};

export interface ServerConfigPublic {
  serverOnline: boolean;
  onlinePlayers: number;
  maxPlayers: number;
  recruitmentOpen: boolean;
  motd: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface ServerConfigPrivate {
  serverIp: string;
  serverPort: string;
  serverVersion: string;
  updatedAt?: unknown;
}

export interface PendingUser {
  id: string;
  ocName: string;
  ign: string;
  email: string;
  emailLower: string;
  age: number;
  gender: string;
  country: string;
  passwordHash: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  id: string;
  authUid: string;
  ocName: string;
  ign: string;
  email: string;
  emailLower: string;
  age: number;
  gender: string;
  country: string;
  passwordHash: string;
  serverCode: string;
  serverIp: string;
  status: 'active' | 'banned';
  banReason: string;
  bannedBy?: string;
  approvedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminAccount {
  id: string;
  adminId: string;
  username: string;
  email: string;
  emailLower: string;
  authUid: string;
  role: AdminRole;
  slotIndex: number;
  passwordHash: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewsPost {
  id: string;
  title: string;
  category: 'Patch Notes' | 'Announcement' | 'Event' | 'Maintenance';
  summary: string;
  content: string;
  imageUrl: string;
  authorName: string;
  authorRole: string;
  authorUid: string;
  flaggedForDeletion: boolean;
  flaggedBy: string;
  flagReason: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityPost {
  id: string;
  authorUid: string;
  authorName: string;
  authorIgn: string;
  authorBadge: 'Member' | 'Admin Team';
  title: string;
  caption: string;
  imageUrl: string;
  storagePath: string;
  likesCount: number;
  commentsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PostComment {
  id: string;
  authorUid: string;
  authorName: string;
  authorBadge: 'Member' | 'Admin Team';
  text: string;
  createdAt?: unknown;
}

export interface PostReport {
  id: string;
  postId: string;
  postTitle: string;
  postAuthorName: string;
  postImageUrl: string;
  postStoragePath: string;
  reporterUid: string;
  reporterName: string;
  reason: string;
  status: 'open' | 'deleted' | 'dismissed';
  resolvedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminApplication {
  id: string;
  applicantUid: string;
  realFullName: string;
  languagesSpoken: string;
  fluentEnglish: boolean;
  age: number;
  country: string;
  professionalEmail: string;
  ign: string;
  primaryDevice: 'PC' | 'Mobile' | 'Console';
  whyAdmin: string;
  education: string;
  desiredAdminUsername: string;
  desiredPasswordHash: string;
  moderationExperience: string;
  hoursPerWeek: string;
  scenarioResponse: string;
  status: 'pending' | 'approved' | 'rejected';
  assignedRole: string;
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BanRequest {
  id: string;
  targetUserId: string;
  targetIgn: string;
  targetOcName: string;
  reason: string;
  requestedByUid: string;
  requestedByName: string;
  requestedByRole: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromotionRequest {
  id: string;
  staffUid: string;
  staffAdminId: string;
  staffUsername: string;
  currentRole: string;
  requestedRole: string;
  justification: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportThread {
  id: string;
  playerUid: string;
  playerName: string;
  playerIgn: string;
  lastMessage: string;
  unreadByAdmin: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderType: 'player' | 'admin';
  text: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  details: string;
  createdAt?: unknown;
}

export type AppPage =
  | 'home'
  | 'news'
  | 'community'
  | 'auth'
  | 'profile'
  | 'join-admin'
  | 'admin-portal';
