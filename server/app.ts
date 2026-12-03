import express, { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);

const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'the-lost-soles-data')
  : path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'realm_state.json');
const UPLOADS_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'the-lost-soles-uploads')
  : path.resolve(process.cwd(), 'uploads');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const KV_STATE_KEY = 'the_lost_soles:realm_state:v1';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DEFAULT_SUPER_ADMIN_ID = (process.env.SUPER_ADMIN_ID || 'Rahin').trim();
const DEFAULT_SUPER_ADMIN_SCRYPT_HASH =
  'scrypt$7f8e9a1b2c3d4e5f6a7b8c9d0e1f2a3b$6f003c74d3214764581bff1567776a3e1af36657a0b62f26f867c73bb90a3170f41859051d8bee7b7879d6897ed0c7b63ff52ffcb256b046c6b25cf47cdccd5e';

export type AdminRole =
  | 'Super Admin'
  | 'Guild Master Admin Supervisor'
  | 'Guild Master Admin'
  | 'HR Supervisor Admin'
  | 'HR Admin'
  | 'HR Admin Supervisor'
  | 'Reception Admin';

interface TokenPayload {
  sub: string;
  kind: 'player' | 'admin';
  role?: AdminRole;
  adminId?: string;
  username?: string;
  email?: string;
  exp: number;
}

interface StoredImage {
  mime: string;
  base64: string;
}

interface RealmState {
  serverConfigPublic: {
    serverOnline: boolean;
    onlinePlayers: number;
    maxPlayers: number;
    recruitmentOpen: boolean;
    motd: string;
    updatedBy: string;
    updatedAt: number;
  };
  serverConfigPrivate: {
    serverIp: string;
    serverPort: string;
    serverVersion: string;
    updatedAt: number;
  };
  pendingUsers: Array<Record<string, unknown> & { id: string; emailLower: string; status: string }>;
  users: Array<Record<string, unknown> & { id: string; emailLower: string; status: string }>;
  admins: Array<{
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
    createdAt: number;
    updatedAt: number;
  }>;
  news: Array<Record<string, unknown> & { id: string }>;
  communityPosts: Array<
    Record<string, unknown> & {
      id: string;
      likesCount: number;
      commentsCount: number;
      likesBy?: string[];
    }
  >;
  postComments: Record<string, Array<Record<string, unknown>>>;
  reports: Array<Record<string, unknown> & { id: string; status: string }>;
  adminApplications: Array<Record<string, unknown> & { id: string; status: string }>;
  banRequests: Array<Record<string, unknown> & { id: string; status: string }>;
  promotionRequests: Array<Record<string, unknown> & { id: string; status: string }>;
  supportThreads: Array<Record<string, unknown> & { id: string; playerUid: string }>;
  supportMessages: Record<string, Array<Record<string, unknown>>>;
  auditLogs: Array<Record<string, unknown> & { id: string }>;
  uploadedImages?: Record<string, StoredImage>;
}

function createInitialState(): RealmState {
  const now = Date.now();
  return {
    serverConfigPublic: {
      serverOnline: true,
      onlinePlayers: 24,
      maxPlayers: 100,
      recruitmentOpen: false,
      motd: 'Season IV: Echoes of the Deepslate · Whitelisted Survival',
      updatedBy: 'System',
      updatedAt: now,
    },
    serverConfigPrivate: {
      serverIp: process.env.SERVER_IP || 'play.thelostsoles.net',
      serverPort: '25565',
      serverVersion: 'Java & Bedrock 1.21.4',
      updatedAt: now,
    },
    pendingUsers: [],
    users: [],
    admins: [
      {
        id: 'rahin',
        adminId: 'rahin',
        username: 'Rahin',
        email: 'rahinemployee@gmail.com',
        emailLower: 'rahinemployee@gmail.com',
        authUid: 'admin_rahin',
        role: 'Super Admin',
        slotIndex: 1,
        passwordHash: DEFAULT_SUPER_ADMIN_SCRYPT_HASH,
        active: true,
        createdBy: 'System',
        createdAt: now,
        updatedAt: now,
      },
    ],
    news: [
      {
        id: 'news_season_iv_launch',
        title: 'Season IV: Echoes of the Deepslate Is Live',
        category: 'Announcement',
        summary: 'Explore newly generated lush crystal caverns, player guild halls, and fortified deepslate frontiers.',
        content:
          'Welcome back, wanderers of The Lost Soles. Season IV introduces custom subterranean crystal caverns beneath Y=0, rebalanced enchanted villager trades, and stricter whitelist verification to protect every build on the realm.\n\nEnsure you keep your Personal Secret Server Code private inside your player profile at all times.',
        imageUrl: '/src/assets/images/biome_crystal_cavern_1796288621670.jpg',
        authorName: 'Admin Team',
        authorRole: 'Super Admin',
        authorUid: 'admin_rahin',
        flaggedForDeletion: false,
        flaggedBy: '',
        flagReason: '',
        createdAt: now - 86400000 * 2,
        updatedAt: now - 86400000 * 2,
      },
      {
        id: 'news_guild_bastion_update',
        title: 'Guild Bastions & Protected Harbor Districts',
        category: 'Patch Notes',
        summary: 'New claim borders, harbor dock protection rules, and weekend survival build showcases.',
        content:
          'Guild Master Admins have finished surveying the northern cliffs and southern harbor. Players may now register guild districts through Live Support and submit their survival builds in the Community Showcase.',
        imageUrl: '/src/assets/images/biome_obsidian_bastion_1796288622741.jpg',
        authorName: 'Admin Team',
        authorRole: 'Super Admin',
        authorUid: 'admin_rahin',
        flaggedForDeletion: false,
        flaggedBy: '',
        flagReason: '',
        createdAt: now - 86400000,
        updatedAt: now - 86400000,
      },
      {
        id: 'news_star_observatory_event',
        title: 'Solstice Build Expo at Dawnbreak Harbor',
        category: 'Event',
        summary: 'Submit your best survival architectural screenshots in the Community gallery for enchanted gold rewards.',
        content:
          'Show off your survival towns, bridges, and redstone observatories in the Community tab. The Admin Team will feature top community builders in next week’s dispatch.',
        imageUrl: '/src/assets/images/showcase_harbor_town_1796288622830.jpg',
        authorName: 'Admin Team',
        authorRole: 'Super Admin',
        authorUid: 'admin_rahin',
        flaggedForDeletion: false,
        flaggedBy: '',
        flagReason: '',
        createdAt: now - 3600000 * 12,
        updatedAt: now - 3600000 * 12,
      },
    ],
    communityPosts: [],
    postComments: {},
    reports: [],
    adminApplications: [],
    banRequests: [],
    promotionRequests: [],
    supportThreads: [],
    supportMessages: {},
    auditLogs: [],
    uploadedImages: {},
  };
}

function ensureDirs() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  } catch {
    // Fallback gracefully in restricted environments
  }
}

function mergeParsedState(parsed: Partial<RealmState>): RealmState {
  const initial = createInitialState();
  return {
    ...initial,
    ...parsed,
    admins: parsed.admins && parsed.admins.length > 0 ? parsed.admins : initial.admins,
    uploadedImages: parsed.uploadedImages || {},
  };
}

function loadStateFromDisk(): RealmState {
  ensureDirs();
  try {
    if (!fs.existsSync(STATE_FILE)) {
      const initial = createInitialState();
      fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return mergeParsedState(JSON.parse(raw) as Partial<RealmState>);
  } catch {
    return createInitialState();
  }
}

let state: RealmState = loadStateFromDisk();
let kvHydrated = false;
let kvHydratePromise: Promise<void> | null = null;

async function hydrateFromKvIfConfigured() {
  if (!KV_URL || !KV_TOKEN || kvHydrated) return;
  if (!kvHydratePromise) {
    kvHydratePromise = (async () => {
      try {
        const res = await fetch(`${KV_URL}/get/${encodeURIComponent(KV_STATE_KEY)}`, {
          headers: { Authorization: `Bearer ${KV_TOKEN}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { result?: string | null };
          if (typeof data.result === 'string' && data.result.length > 2) {
            state = mergeParsedState(JSON.parse(data.result) as Partial<RealmState>);
          }
        }
      } catch {
        // Non-blocking fallback to disk/memory
      } finally {
        kvHydrated = true;
      }
    })();
  }
  await kvHydratePromise;
}

function saveState() {
  ensureDirs();
  const serialized = JSON.stringify(state, null, 2);
  try {
    fs.writeFileSync(STATE_FILE, serialized, 'utf8');
  } catch {
    // Ignore disk write failure in ephemeral memory-only environments
  }
  if (KV_URL && KV_TOKEN) {
    fetch(`${KV_URL}/set/${encodeURIComponent(KV_STATE_KEY)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${KV_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(serialized),
    }).catch(() => {
      // Non-blocking KV sync
    });
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signToken(payload: Omit<TokenPayload, 'exp'>): string {
  const full: TokenPayload = { ...payload, exp: Date.now() + 1000 * 60 * 60 * 24 };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!safeStringEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  session?: TokenPayload;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const session = token ? verifyToken(token) : null;
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  req.session = session;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.session?.kind !== 'admin' || !req.session.role) {
      res.status(403).json({ error: 'Staff authorization required.' });
      return;
    }
    const adminRec = state.admins.find((a) => a.adminId === req.session?.adminId && a.active);
    if (!adminRec) {
      res.status(403).json({ error: 'Admin account is inactive.' });
      return;
    }
    req.session.role = adminRec.role;
    next();
  });
}

function sanitizeUserForClient(u: Record<string, unknown>) {
  const copy = { ...u };
  delete copy.passwordHash;
  return copy;
}

function sanitizeAdminForClient(a: RealmState['admins'][number]) {
  return {
    id: a.id,
    adminId: a.adminId,
    username: a.username,
    email: a.email,
    emailLower: a.emailLower,
    authUid: a.authUid,
    role: a.role,
    slotIndex: a.slotIndex,
    passwordHash: '',
    active: a.active,
    createdBy: a.createdBy,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

function generateServerCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) =>
    Array.from({ length: len }, () => chars[crypto.randomInt(chars.length)]).join('');
  return `TLS-${pick(4)}-${pick(4)}`;
}

function pushAuditLog(
  actorName: string,
  actorRole: string,
  actorUid: string,
  action: string,
  target: string,
  details: string
) {
  state.auditLogs.unshift({
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    actorUid,
    actorName,
    actorRole,
    action,
    target,
    details,
    createdAt: Date.now(),
  });
  state.auditLogs = state.auditLogs.slice(0, 200);
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.use(async (_req, _res, next) => {
    await hydrateFromKvIfConfigured();
    next();
  });

  // Serve uploaded images from disk or serverless state fallback
  app.get('/uploads/:filename', (req, res, next) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      res.status(400).end();
      return;
    }
    const safePath = path.resolve(UPLOADS_DIR, filename);
    if (safePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(safePath)) {
      res.sendFile(safePath);
      return;
    }
    const cached = state.uploadedImages?.[filename];
    if (cached) {
      res.setHeader('Content-Type', cached.mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(Buffer.from(cached.base64, 'base64'));
      return;
    }
    next();
  });
  app.use('/uploads', express.static(UPLOADS_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'the-lost-soles', serverless: IS_SERVERLESS });
  });

  // Public bootstrap data
  app.get('/api/public/bootstrap', (_req, res) => {
    res.json({
      serverConfigPublic: state.serverConfigPublic,
      news: state.news,
      communityPosts: state.communityPosts.map((p) => {
        const copy = { ...p };
        delete copy.likesBy;
        return copy;
      }),
    });
  });

  // Hash & verify helpers
  app.post('/api/auth/hash-password', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }
    res.json({ passwordHash: hashPassword(password) });
  });

  app.post('/api/auth/verify-password', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const passwordHash = typeof req.body?.passwordHash === 'string' ? req.body.passwordHash : '';
    if (!password || !passwordHash) {
      res.status(400).json({ valid: false, error: 'Missing credentials.' });
      return;
    }
    res.json({ valid: verifyScryptHash(password, passwordHash) });
  });

  // Player registration (saves to pending_users)
  app.post('/api/auth/register', (req, res) => {
    const ocName = String(req.body?.ocName || '').trim();
    const ign = String(req.body?.ign || '').trim();
    const email = String(req.body?.email || '').trim();
    const emailLower = email.toLowerCase();
    const age = Number(req.body?.age);
    const gender = String(req.body?.gender || 'Prefer not to say').trim();
    const country = String(req.body?.country || '').trim();
    const password = String(req.body?.password || '');

    if (ocName.length < 2 || ocName.length > 50) {
      res.status(400).json({ error: 'OC Name must be between 2 and 50 characters.' });
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(ign)) {
      res.status(400).json({ error: 'IGN must be 3–32 letters, numbers, or underscores.' });
      return;
    }
    if (!email.includes('@') || email.length < 5) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (!Number.isFinite(age) || age < 13 || age > 120) {
      res.status(400).json({ error: 'Age must be between 13 and 120.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    if (state.users.some((u) => u.emailLower === emailLower)) {
      res.status(409).json({ error: 'An account with this email is already registered.' });
      return;
    }
    if (state.pendingUsers.some((p) => p.emailLower === emailLower && p.status === 'pending')) {
      res.status(409).json({ error: 'An application with this email is already awaiting admin review.' });
      return;
    }

    const now = Date.now();
    const pendingId = `pending_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const passwordHash = hashPassword(password);
    const record = {
      id: pendingId,
      ocName,
      ign,
      email,
      emailLower,
      age,
      gender,
      country,
      passwordHash,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    state.pendingUsers.unshift(record);
    saveState();

    res.json({ ok: true, id: pendingId, passwordHash });
  });

  // Direct Player Email + Password Login
  app.post('/api/auth/login-player', (req, res) => {
    const emailLower = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!emailLower || !password) {
      res.status(400).json({ ok: false, error: 'Email and password are required.' });
      return;
    }

    const user = state.users.find((u) => u.emailLower === emailLower);
    if (!user) {
      const pending = state.pendingUsers.find((p) => p.emailLower === emailLower);
      if (pending) {
        if (pending.status === 'pending') {
          res.status(403).json({
            ok: false,
            error:
              'Your application is currently under review by the admins. Within 1 to 5 working hours, your account will be ready.',
          });
          return;
        }
        if (pending.status === 'rejected') {
          res.status(403).json({ ok: false, error: 'Your registration application was declined by the Admin Team.' });
          return;
        }
      }
      res.status(401).json({ ok: false, error: 'Invalid email or password.' });
      return;
    }

    const storedHash = String(user.passwordHash || '');
    if (!verifyScryptHash(password, storedHash)) {
      res.status(401).json({ ok: false, error: 'Invalid email or password.' });
      return;
    }

    const token = signToken({
      sub: user.id,
      kind: 'player',
      username: String(user.ocName || user.ign),
      email: String(user.email),
    });

    res.json({
      ok: true,
      token,
      playerProfile: sanitizeUserForClient(user),
      serverConfigPrivate: user.status === 'active' ? state.serverConfigPrivate : null,
    });
  });

  // Direct Admin ID + Password Login
  app.post('/api/auth/verify-admin', (req, res) => {
    const adminIdRaw = typeof req.body?.adminId === 'string' ? req.body.adminId.trim() : '';
    const adminIdLower = adminIdRaw.toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const storedHash = typeof req.body?.storedHash === 'string' ? req.body.storedHash : '';

    if (!adminIdRaw || !password) {
      res.status(400).json({ valid: false, error: 'Admin ID and password are required.' });
      return;
    }

    if (storedHash) {
      const valid = verifyScryptHash(password, storedHash);
      res.json({ valid, defaultHash: storedHash });
      return;
    }

    const adminRec = state.admins.find(
      (a) => a.adminId.toLowerCase() === adminIdLower && a.active
    );

    let valid = false;
    if (adminIdLower === DEFAULT_SUPER_ADMIN_ID.toLowerCase()) {
      const envPass = process.env.SUPER_ADMIN_PASSWORD;
      valid = envPass
        ? safeStringEqual(password, envPass)
        : verifyScryptHash(password, adminRec?.passwordHash || DEFAULT_SUPER_ADMIN_SCRYPT_HASH);
    } else if (adminRec) {
      valid = verifyScryptHash(password, adminRec.passwordHash);
    }

    if (!valid || !adminRec) {
      res.status(401).json({ valid: false, error: 'Invalid Admin ID or Password.' });
      return;
    }

    const token = signToken({
      sub: adminRec.authUid || `admin_${adminRec.adminId}`,
      kind: 'admin',
      role: adminRec.role,
      adminId: adminRec.adminId,
      username: adminRec.username,
      email: adminRec.email,
    });

    res.json({
      valid: true,
      token,
      adminProfile: sanitizeAdminForClient(adminRec),
      serverConfigPrivate: state.serverConfigPrivate,
    });
  });

  // Player Profile & Support & Admin Application
  app.get('/api/player/profile', requireAuth, (req: AuthedRequest, res) => {
    const user = state.users.find((u) => u.id === req.session?.sub);
    if (!user) {
      res.status(404).json({ error: 'Player profile not found.' });
      return;
    }
    res.json({
      playerProfile: sanitizeUserForClient(user),
      serverConfigPrivate: user.status === 'active' ? state.serverConfigPrivate : null,
    });
  });

  app.post('/api/player/admin-application', requireAuth, (req: AuthedRequest, res) => {
    if (!state.serverConfigPublic.recruitmentOpen) {
      res.status(403).json({ error: 'Staff recruitment is currently closed.' });
      return;
    }
    const user = state.users.find((u) => u.id === req.session?.sub && u.status === 'active');
    if (!user) {
      res.status(403).json({ error: 'Active membership is required.' });
      return;
    }

    const fluentEnglish = Boolean(req.body?.fluentEnglish);
    if (!fluentEnglish) {
      res.status(400).json({ error: 'Applicant must be a fluent English speaker.' });
      return;
    }
    const desiredAdminUsername = String(req.body?.desiredAdminUsername || '').trim();
    const desiredPassword = String(req.body?.desiredPassword || '');
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(desiredAdminUsername)) {
      res.status(400).json({ error: 'Invalid desired admin username.' });
      return;
    }
    if (desiredPassword.length < 6) {
      res.status(400).json({ error: 'Desired password must be at least 6 characters.' });
      return;
    }

    const now = Date.now();
    const appId = `app_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const desiredPasswordHash = hashPassword(desiredPassword);
    state.adminApplications.unshift({
      id: appId,
      applicantUid: user.id,
      realFullName: String(req.body?.realFullName || '').trim(),
      languagesSpoken: String(req.body?.languagesSpoken || '').trim(),
      fluentEnglish: true,
      age: Number(req.body?.age || user.age),
      country: String(req.body?.country || user.country),
      professionalEmail: String(req.body?.professionalEmail || user.email).trim(),
      ign: String(req.body?.ign || user.ign).trim(),
      primaryDevice: String(req.body?.primaryDevice || 'PC'),
      whyAdmin: String(req.body?.whyAdmin || '').trim(),
      education: String(req.body?.education || '').trim(),
      desiredAdminUsername,
      desiredPasswordHash,
      moderationExperience: String(req.body?.moderationExperience || '').trim(),
      hoursPerWeek: String(req.body?.hoursPerWeek || '').trim(),
      scenarioResponse: String(req.body?.scenarioResponse || '').trim(),
      status: 'pending',
      assignedRole: '',
      reviewedBy: '',
      createdAt: now,
      updatedAt: now,
    });
    saveState();
    res.json({ ok: true, id: appId });
  });

  app.get('/api/support/my-thread', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.session!.sub;
    const messages = state.supportMessages[uid] || [];
    res.json({ messages });
  });

  app.post('/api/support/my-thread/messages', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.session!.sub;
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const user = state.users.find((u) => u.id === uid && u.status === 'active');
    if (!user) {
      res.status(403).json({ error: 'Active membership required.' });
      return;
    }
    const now = Date.now();
    const existingIdx = state.supportThreads.findIndex((t) => t.id === uid);
    const threadObj = {
      id: uid,
      playerUid: uid,
      playerName: String(user.ocName),
      playerIgn: String(user.ign),
      lastMessage: text.slice(0, 300),
      unreadByAdmin: true,
      createdAt: existingIdx >= 0 ? state.supportThreads[existingIdx].createdAt : now,
      updatedAt: now,
    };
    if (existingIdx >= 0) {
      state.supportThreads[existingIdx] = threadObj;
    } else {
      state.supportThreads.unshift(threadObj);
    }

    const msg = {
      id: `msg_${now}_${crypto.randomBytes(2).toString('hex')}`,
      senderUid: uid,
      senderName: String(user.ocName),
      senderType: 'player',
      text: text.slice(0, 1500),
      createdAt: now,
    };
    state.supportMessages[uid] = [...(state.supportMessages[uid] || []), msg];
    saveState();
    res.json({ ok: true, message: msg });
  });

  // Community Image Upload & Interactions
  app.post('/api/community/upload', requireAuth, (req: AuthedRequest, res) => {
    const dataUrl = String(req.body?.dataUrl || '');
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Only PNG, JPG, or WebP images are supported.' });
      return;
    }
    const mime = `image/${match[1] === 'jpg' ? 'jpeg' : match[1]}`;
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 6 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be smaller than 6MB.' });
      return;
    }
    const filename = `${crypto.randomUUID()}.${ext}`;
    ensureDirs();
    const safePath = path.resolve(UPLOADS_DIR, filename);
    if (!safePath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    try {
      fs.writeFileSync(safePath, buf);
    } catch {
      // Fallback to state cache
    }
    if (IS_SERVERLESS) {
      state.uploadedImages = state.uploadedImages || {};
      state.uploadedImages[filename] = { mime, base64: match[2] };
      saveState();
    }
    res.json({ imageUrl: `/uploads/${filename}`, storagePath: `local:${filename}` });
  });

  app.post('/api/community/posts', requireAuth, (req: AuthedRequest, res) => {
    const session = req.session!;
    const isAdmin = session.kind === 'admin';
    const user = !isAdmin ? state.users.find((u) => u.id === session.sub && u.status === 'active') : null;
    if (!isAdmin && !user) {
      res.status(403).json({ error: 'Active membership required to post.' });
      return;
    }
    const title = String(req.body?.title || '').trim();
    const caption = String(req.body?.caption || '').trim();
    const imageUrl = String(req.body?.imageUrl || '').trim();
    const storagePath = String(req.body?.storagePath || '').trim();
    if (title.length < 3 || !caption || !imageUrl) {
      res.status(400).json({ error: 'Title, caption, and image are required.' });
      return;
    }

    const now = Date.now();
    const postId = `post_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const post = {
      id: postId,
      authorUid: session.sub,
      authorName: isAdmin ? 'Admin Team' : String(user?.ocName || 'Member'),
      authorIgn: isAdmin ? 'AdminTeam' : String(user?.ign || 'Member'),
      authorBadge: isAdmin ? 'Admin Team' : 'Member',
      title: title.slice(0, 120),
      caption: caption.slice(0, 1000),
      imageUrl: imageUrl.slice(0, 1000),
      storagePath: storagePath.slice(0, 300),
      likesCount: 0,
      commentsCount: 0,
      likesBy: [],
      createdAt: now,
      updatedAt: now,
    };
    state.communityPosts.unshift(post);
    saveState();
    const { likesBy: _ignoredLikes, ...copy } = post;
    res.json({ ok: true, post: copy });
  });

  app.post('/api/community/posts/:postId/like', requireAuth, (req: AuthedRequest, res) => {
    const post = state.communityPosts.find((p) => p.id === req.params.postId);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const uid = req.session!.sub;
    const likesBy = post.likesBy || [];
    const idx = likesBy.indexOf(uid);
    let liked = false;
    if (idx >= 0) {
      likesBy.splice(idx, 1);
      post.likesCount = Math.max(0, post.likesCount - 1);
    } else {
      likesBy.push(uid);
      post.likesCount += 1;
      liked = true;
    }
    post.likesBy = likesBy;
    post.updatedAt = Date.now();
    saveState();
    res.json({ ok: true, liked, likesCount: post.likesCount });
  });

  app.get('/api/community/posts/:postId/comments', (req, res) => {
    res.json({ comments: state.postComments[req.params.postId] || [] });
  });

  app.post('/api/community/posts/:postId/comments', requireAuth, (req: AuthedRequest, res) => {
    const post = state.communityPosts.find((p) => p.id === req.params.postId);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Comment text is required.' });
      return;
    }
    const session = req.session!;
    const isAdmin = session.kind === 'admin';
    const user = !isAdmin ? state.users.find((u) => u.id === session.sub && u.status === 'active') : null;
    if (!isAdmin && !user) {
      res.status(403).json({ error: 'Active membership required.' });
      return;
    }

    const comment = {
      id: `c_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      authorUid: session.sub,
      authorName: isAdmin ? 'Admin Team' : String(user?.ocName || 'Member'),
      authorBadge: isAdmin ? 'Admin Team' : 'Member',
      text: text.slice(0, 800),
      createdAt: Date.now(),
    };
    state.postComments[post.id] = [...(state.postComments[post.id] || []), comment];
    post.commentsCount += 1;
    post.updatedAt = Date.now();
    saveState();
    res.json({ ok: true, comment, commentsCount: post.commentsCount });
  });

  app.post('/api/community/reports', requireAuth, (req: AuthedRequest, res) => {
    const post = state.communityPosts.find((p) => p.id === req.body?.postId);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      res.status(400).json({ error: 'Report reason must be at least 5 characters.' });
      return;
    }
    const now = Date.now();
    const repId = `rep_${now}_${crypto.randomBytes(3).toString('hex')}`;
    state.reports.unshift({
      id: repId,
      postId: post.id,
      postTitle: String(post.title),
      postAuthorName: String(post.authorName),
      postImageUrl: String(post.imageUrl || ''),
      postStoragePath: String(post.storagePath || ''),
      reporterUid: req.session!.sub,
      reporterName: req.session!.username || 'Member',
      reason: reason.slice(0, 500),
      status: 'open',
      resolvedBy: '',
      createdAt: now,
      updatedAt: now,
    });
    saveState();
    res.json({ ok: true, id: repId });
  });

  // Admin Dashboard & RBAC Endpoints
  app.get('/api/admin/dashboard', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    const isReception = role === 'Reception Admin';
    res.json({
      pendingUsers: isReception ? [] : state.pendingUsers.map(sanitizeUserForClient),
      usersList: isReception ? [] : state.users.map(sanitizeUserForClient),
      adminsList: state.admins.map(sanitizeAdminForClient),
      reports: isReception ? [] : state.reports,
      adminApps:
        role === 'Super Admin' ||
        role === 'HR Admin Supervisor' ||
        role === 'HR Supervisor Admin' ||
        role === 'Guild Master Admin Supervisor' ||
        role === 'Guild Master Admin'
          ? state.adminApplications.map((a) => {
              const copy = { ...a };
              delete copy.desiredPasswordHash;
              return copy;
            })
          : [],
      banRequests: isReception ? [] : state.banRequests,
      promoRequests: state.promotionRequests,
      auditLogs: state.auditLogs,
      supportThreads: state.supportThreads,
      serverConfigPrivate: state.serverConfigPrivate,
    });
  });

  app.post('/api/admin/approve-user', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role === 'Reception Admin' || role === 'HR Admin Supervisor') {
      res.status(403).json({ error: 'Insufficient permissions to approve players.' });
      return;
    }
    const pending = state.pendingUsers.find(
      (p) => p.id === req.body?.pendingId && p.status === 'pending'
    );
    if (!pending) {
      res.status(404).json({ error: 'Pending registration not found.' });
      return;
    }
    const now = Date.now();
    const serverCode = generateServerCode();
    const userId = `usr_${String(pending.ign).toLowerCase()}_${now.toString(36)}`;
    const newUser = {
      id: userId,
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
      serverIp: state.serverConfigPrivate.serverIp,
      status: 'active',
      banReason: '',
      approvedBy: req.session!.username || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    state.users.unshift(newUser);
    pending.status = 'approved';
    pending.reviewedBy = req.session!.username || 'Admin';
    pending.updatedAt = now;
    pushAuditLog(
      req.session!.username || 'Admin',
      role,
      req.session!.sub,
      'PLAYER_APPROVED',
      `${pending.ocName} (${pending.ign})`,
      `Approved registration and assigned Server Code ${serverCode}`
    );
    saveState();
    res.json({ ok: true, user: sanitizeUserForClient(newUser), serverCode });
  });

  app.post('/api/admin/reject-user', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role === 'Reception Admin' || role === 'HR Admin Supervisor') {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    const pending = state.pendingUsers.find(
      (p) => p.id === req.body?.pendingId && p.status === 'pending'
    );
    if (!pending) {
      res.status(404).json({ error: 'Pending registration not found.' });
      return;
    }
    pending.status = 'rejected';
    pending.reviewedBy = req.session!.username || 'Admin';
    pending.updatedAt = Date.now();
    pushAuditLog(
      req.session!.username || 'Admin',
      role,
      req.session!.sub,
      'PLAYER_REJECTED',
      `${pending.ocName} (${pending.ign})`,
      'Application declined.'
    );
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/ban-user', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    const target = state.users.find((u) => u.id === req.body?.targetUserId);
    const reason = String(req.body?.reason || '').trim();
    if (!target) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    if (reason.length < 15) {
      res.status(400).json({ error: 'Detailed ban reason (min 15 chars) required.' });
      return;
    }

    const canDirect =
      role === 'Super Admin' || role === 'Guild Master Admin Supervisor' || role === 'Guild Master Admin';
    if (canDirect) {
      target.status = 'banned';
      target.banReason = reason;
      target.bannedBy = req.session!.username;
      target.updatedAt = Date.now();
      pushAuditLog(
        req.session!.username || 'Admin',
        role,
        req.session!.sub,
        'PLAYER_BANNED',
        String(target.ign),
        `Direct ban: ${reason}`
      );
      saveState();
      res.json({ ok: true, mode: 'direct' });
      return;
    }

    if (role === 'HR Admin' || role === 'HR Supervisor Admin') {
      const now = Date.now();
      const banId = `ban_${now}_${crypto.randomBytes(3).toString('hex')}`;
      state.banRequests.unshift({
        id: banId,
        targetUserId: target.id,
        targetIgn: String(target.ign),
        targetOcName: String(target.ocName),
        reason,
        requestedByUid: req.session!.sub,
        requestedByName: req.session!.username || 'HR Admin',
        requestedByRole: role,
        status: 'pending',
        reviewedBy: '',
        createdAt: now,
        updatedAt: now,
      });
      pushAuditLog(
        req.session!.username || 'Admin',
        role,
        req.session!.sub,
        'BAN_REQUEST_SUBMITTED',
        String(target.ign),
        `Submitted ban request: ${reason}`
      );
      saveState();
      res.json({ ok: true, mode: 'pending' });
      return;
    }

    res.status(403).json({ error: 'Your role cannot ban players.' });
  });

  app.post('/api/admin/resolve-ban', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'HR Supervisor Admin') {
      res.status(403).json({ error: 'Only HR Supervisor Admin or Super Admin can resolve ban requests.' });
      return;
    }
    const banReq = state.banRequests.find((b) => b.id === req.body?.banId && b.status === 'pending');
    if (!banReq) {
      res.status(404).json({ error: 'Ban request not found.' });
      return;
    }
    const approve = Boolean(req.body?.approve);
    banReq.status = approve ? 'approved' : 'rejected';
    banReq.reviewedBy = req.session!.username || 'Supervisor';
    banReq.updatedAt = Date.now();

    if (approve) {
      const target = state.users.find((u) => u.id === banReq.targetUserId);
      if (target) {
        target.status = 'banned';
        target.banReason = banReq.reason;
        target.bannedBy = `${banReq.requestedByName} (Approved by ${req.session!.username})`;
        target.updatedAt = Date.now();
      }
    }
    pushAuditLog(
      req.session!.username || 'Admin',
      role,
      req.session!.sub,
      approve ? 'BAN_REQUEST_APPROVED' : 'BAN_REQUEST_REJECTED',
      String(banReq.targetIgn),
      String(banReq.reason)
    );
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/reports/:reportId/resolve', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'Guild Master Admin Supervisor' && role !== 'Guild Master Admin') {
      res.status(403).json({ error: 'Insufficient permissions to resolve post reports.' });
      return;
    }
    const rep = state.reports.find((r) => r.id === req.params.reportId && r.status === 'open');
    if (!rep) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const action = req.body?.action === 'delete' ? 'delete' : 'dismiss';
    rep.status = action === 'delete' ? 'deleted' : 'dismissed';
    rep.resolvedBy = req.session!.username || 'Admin';
    rep.updatedAt = Date.now();

    if (action === 'delete') {
      const postIdx = state.communityPosts.findIndex((p) => p.id === rep.postId);
      if (postIdx >= 0) {
        const sp = String(state.communityPosts[postIdx].storagePath || '');
        if (sp.startsWith('local:')) {
          const fileName = path.basename(sp.slice(6));
          const filePath = path.resolve(UPLOADS_DIR, fileName);
          if (filePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
          if (state.uploadedImages?.[fileName]) {
            delete state.uploadedImages[fileName];
          }
        }
        state.communityPosts.splice(postIdx, 1);
      }
    }
    pushAuditLog(
      req.session!.username || 'Admin',
      role,
      req.session!.sub,
      action === 'delete' ? 'REPORT_POST_DELETED' : 'REPORT_DISMISSED',
      String(rep.postTitle),
      String(rep.reason)
    );
    saveState();
    res.json({ ok: true });
  });

  app.delete('/api/admin/posts/:postId', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'Guild Master Admin Supervisor' && role !== 'Guild Master Admin') {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    const idx = state.communityPosts.findIndex((p) => p.id === req.params.postId);
    if (idx < 0) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const removed = state.communityPosts[idx];
    const sp = String(removed.storagePath || '');
    if (sp.startsWith('local:')) {
      const fileName = path.basename(sp.slice(6));
      if (state.uploadedImages?.[fileName]) {
        delete state.uploadedImages[fileName];
      }
    }
    state.communityPosts.splice(idx, 1);
    pushAuditLog(
      req.session!.username || 'Admin',
      role,
      req.session!.sub,
      'POST_MODERATED_DELETE',
      String(removed.title),
      `Removed post by ${removed.authorName}`
    );
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/news', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'Guild Master Admin Supervisor' && role !== 'Guild Master Admin') {
      res.status(403).json({ error: 'Insufficient permissions to publish announcements.' });
      return;
    }
    const now = Date.now();
    const id = `news_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const item = {
      id,
      title: String(req.body?.title || '').trim().slice(0, 120),
      category: String(req.body?.category || 'Announcement'),
      summary: String(req.body?.summary || '').trim().slice(0, 300),
      content: String(req.body?.content || '').trim().slice(0, 8000),
      imageUrl: String(req.body?.imageUrl || '').trim().slice(0, 500),
      authorName: 'Admin Team',
      authorRole: role,
      authorUid: req.session!.sub,
      flaggedForDeletion: false,
      flaggedBy: '',
      flagReason: '',
      createdAt: now,
      updatedAt: now,
    };
    state.news.unshift(item);
    pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, 'NEWS_PUBLISHED', item.title, item.category);
    saveState();
    res.json({ ok: true, item });
  });

  app.delete('/api/admin/news/:newsId', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'Guild Master Admin Supervisor') {
      res.status(403).json({ error: 'Guild Master Admin cannot directly delete announcements.' });
      return;
    }
    const idx = state.news.findIndex((n) => n.id === req.params.newsId);
    if (idx < 0) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    const removed = state.news[idx];
    state.news.splice(idx, 1);
    pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, 'NEWS_DELETED', String(removed.title), 'Deleted announcement');
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/news/:newsId/flag', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Guild Master Admin' && role !== 'Guild Master Admin Supervisor' && role !== 'Super Admin') {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    const item = state.news.find((n) => n.id === req.params.newsId);
    if (!item) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    item.flaggedForDeletion = true;
    item.flaggedBy = req.session!.username || 'Admin';
    item.flagReason = String(req.body?.reason || '').trim().slice(0, 500);
    item.updatedAt = Date.now();
    pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, 'NEWS_FLAGGED_FOR_DELETION', String(item.title), String(item.flagReason));
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/recruitment/toggle', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (
      role !== 'Super Admin' &&
      role !== 'Guild Master Admin Supervisor' &&
      role !== 'Guild Master Admin' &&
      role !== 'HR Admin Supervisor'
    ) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    state.serverConfigPublic.recruitmentOpen = !state.serverConfigPublic.recruitmentOpen;
    state.serverConfigPublic.updatedAt = Date.now();
    state.serverConfigPublic.updatedBy = req.session!.username || 'Admin';
    pushAuditLog(
      req.session!.username || 'Admin',
      role,
      req.session!.sub,
      'RECRUITMENT_TOGGLED',
      'server_config/public',
      `Set recruitmentOpen to ${state.serverConfigPublic.recruitmentOpen}`
    );
    saveState();
    res.json({ ok: true, recruitmentOpen: state.serverConfigPublic.recruitmentOpen });
  });

  app.post('/api/admin/applications/:appId/resolve', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'HR Admin Supervisor') {
      res.status(403).json({ error: 'Only Super Admin or HR Admin Supervisor can onboard staff.' });
      return;
    }
    const appItem = state.adminApplications.find((a) => a.id === req.params.appId && a.status === 'pending');
    if (!appItem) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    const approve = Boolean(req.body?.approve);
    const assignedRole = String(req.body?.assignedRole || 'Reception Admin') as AdminRole;

    if (!approve) {
      appItem.status = 'rejected';
      appItem.reviewedBy = req.session!.username || 'Admin';
      appItem.updatedAt = Date.now();
      pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, 'ADMIN_APP_REJECTED', String(appItem.desiredAdminUsername), 'Declined');
      saveState();
      res.json({ ok: true });
      return;
    }

    const superCount = state.admins.filter((a) => a.active && a.role === 'Super Admin').length;
    const gmSupCount = state.admins.filter((a) => a.active && a.role === 'Guild Master Admin Supervisor').length;
    if (assignedRole === 'Super Admin' && superCount >= 2) {
      res.status(400).json({ error: 'Super Admin limit reached (Max 2 slots).' });
      return;
    }
    if (assignedRole === 'Guild Master Admin Supervisor' && gmSupCount >= 3) {
      res.status(400).json({ error: 'Guild Master Admin Supervisor limit reached (Max 3 slots).' });
      return;
    }
    if (role !== 'Super Admin' && (assignedRole === 'Super Admin' || assignedRole === 'Guild Master Admin Supervisor')) {
      res.status(403).json({ error: 'Only Super Admin can assign Super Admin or Guild Master Supervisor.' });
      return;
    }

    const now = Date.now();
    const cleanAdminId = String(appItem.desiredAdminUsername).toLowerCase();
    const newAdmin = {
      id: cleanAdminId,
      adminId: cleanAdminId,
      username: String(appItem.desiredAdminUsername),
      email: String(appItem.professionalEmail),
      emailLower: String(appItem.professionalEmail).toLowerCase(),
      authUid: `admin_${cleanAdminId}_${now}`,
      role: assignedRole,
      slotIndex: assignedRole === 'Super Admin' ? superCount + 1 : assignedRole === 'Guild Master Admin Supervisor' ? gmSupCount + 1 : 0,
      passwordHash: String(appItem.desiredPasswordHash),
      active: true,
      createdBy: req.session!.username || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    state.admins.push(newAdmin);
    appItem.status = 'approved';
    appItem.assignedRole = assignedRole;
    appItem.reviewedBy = req.session!.username || 'Admin';
    appItem.updatedAt = now;
    pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, 'ADMIN_HIRED', `${newAdmin.username} (${appItem.ign})`, `Onboarded as ${assignedRole}`);
    saveState();
    res.json({ ok: true, admin: sanitizeAdminForClient(newAdmin) });
  });

  app.post('/api/admin/promotions', requireAdmin, (req: AuthedRequest, res) => {
    const requestedRole = String(req.body?.requestedRole || '').trim();
    const justification = String(req.body?.justification || '').trim();
    if (justification.length < 20) {
      res.status(400).json({ error: 'Justification must be at least 20 characters.' });
      return;
    }
    const now = Date.now();
    const id = `promo_${now}_${crypto.randomBytes(3).toString('hex')}`;
    state.promotionRequests.unshift({
      id,
      staffUid: req.session!.sub,
      staffAdminId: req.session!.adminId || '',
      staffUsername: req.session!.username || 'Staff',
      currentRole: req.session!.role || 'Reception Admin',
      requestedRole,
      justification,
      status: 'pending',
      reviewedBy: '',
      createdAt: now,
      updatedAt: now,
    });
    pushAuditLog(req.session!.username || 'Admin', req.session!.role!, req.session!.sub, 'PROMOTION_REQUESTED', req.session!.username || '', `Requested ${requestedRole}`);
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/promotions/:promoId/resolve', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'HR Admin Supervisor' && role !== 'HR Supervisor Admin') {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    const promo = state.promotionRequests.find((p) => p.id === req.params.promoId && p.status === 'pending');
    if (!promo) {
      res.status(404).json({ error: 'Promotion request not found.' });
      return;
    }
    const approve = Boolean(req.body?.approve);
    const requestedRole = String(promo.requestedRole) as AdminRole;
    const validRoles: AdminRole[] = [
      'Super Admin',
      'Guild Master Admin Supervisor',
      'Guild Master Admin',
      'HR Supervisor Admin',
      'HR Admin',
      'HR Admin Supervisor',
      'Reception Admin',
    ];
    if (approve && !validRoles.includes(requestedRole)) {
      res.status(400).json({ error: 'Invalid requested role.' });
      return;
    }
    if (approve && role !== 'Super Admin' && (requestedRole === 'Super Admin' || requestedRole === 'Guild Master Admin Supervisor')) {
      res.status(403).json({ error: 'Only Super Admin can promote to Super Admin or Guild Master Admin Supervisor.' });
      return;
    }
    if (approve) {
      const superCount = state.admins.filter((a) => a.active && a.role === 'Super Admin').length;
      const gmSupCount = state.admins.filter((a) => a.active && a.role === 'Guild Master Admin Supervisor').length;
      const staff = state.admins.find((a) => a.adminId === promo.staffAdminId);
      if (requestedRole === 'Super Admin' && staff?.role !== 'Super Admin' && superCount >= 2) {
        res.status(400).json({ error: 'Super Admin limit reached (Max 2 slots).' });
        return;
      }
      if (requestedRole === 'Guild Master Admin Supervisor' && staff?.role !== 'Guild Master Admin Supervisor' && gmSupCount >= 3) {
        res.status(400).json({ error: 'Guild Master Admin Supervisor limit reached (Max 3 slots).' });
        return;
      }
      if (staff) {
        staff.role = requestedRole;
        staff.updatedAt = Date.now();
      }
    }
    promo.status = approve ? 'approved' : 'rejected';
    promo.reviewedBy = req.session!.username || 'Admin';
    promo.updatedAt = Date.now();
    pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, approve ? 'PROMOTION_APPROVED' : 'PROMOTION_REJECTED', String(promo.staffUsername), String(promo.requestedRole));
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/staff/:adminId/role', requireAdmin, (req: AuthedRequest, res) => {
    const actorRole = req.session!.role!;
    if (actorRole !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can directly promote or change staff roles.' });
      return;
    }

    const targetAdminId = String(req.params.adminId || '').trim().toLowerCase();
    const newRole = String(req.body?.role || '').trim() as AdminRole;
    const validRoles: AdminRole[] = [
      'Super Admin',
      'Guild Master Admin Supervisor',
      'Guild Master Admin',
      'HR Supervisor Admin',
      'HR Admin',
      'HR Admin Supervisor',
      'Reception Admin',
    ];

    if (!validRoles.includes(newRole)) {
      res.status(400).json({ error: 'Invalid admin role selected.' });
      return;
    }

    const target = state.admins.find((a) => a.adminId.toLowerCase() === targetAdminId && a.active);
    if (!target) {
      res.status(404).json({ error: 'Active staff account not found.' });
      return;
    }

    if (target.role === newRole) {
      res.json({ ok: true, admin: sanitizeAdminForClient(target), unchanged: true });
      return;
    }

    const superCount = state.admins.filter((a) => a.active && a.role === 'Super Admin').length;
    const gmSupCount = state.admins.filter((a) => a.active && a.role === 'Guild Master Admin Supervisor').length;

    if (target.role === 'Super Admin' && newRole !== 'Super Admin' && superCount <= 1) {
      res.status(400).json({ error: 'At least one Super Admin must remain active.' });
      return;
    }
    if (newRole === 'Super Admin' && target.role !== 'Super Admin' && superCount >= 2) {
      res.status(400).json({ error: 'Super Admin limit reached (Max 2 slots).' });
      return;
    }
    if (
      newRole === 'Guild Master Admin Supervisor' &&
      target.role !== 'Guild Master Admin Supervisor' &&
      gmSupCount >= 3
    ) {
      res.status(400).json({ error: 'Guild Master Admin Supervisor limit reached (Max 3 slots).' });
      return;
    }

    const previousRole = target.role;
    target.role = newRole;
    target.slotIndex =
      newRole === 'Super Admin'
        ? superCount + 1
        : newRole === 'Guild Master Admin Supervisor'
        ? gmSupCount + 1
        : 0;
    target.updatedAt = Date.now();

    pushAuditLog(
      req.session!.username || 'Super Admin',
      actorRole,
      req.session!.sub,
      'ADMIN_DIRECT_PROMOTION',
      `${target.username} (${target.adminId})`,
      `Changed role directly from ${previousRole} to ${newRole}`
    );
    saveState();
    res.json({ ok: true, admin: sanitizeAdminForClient(target) });
  });

  app.post('/api/admin/staff/:adminId/revoke', requireAdmin, (req: AuthedRequest, res) => {
    const actorRole = req.session!.role!;
    if (actorRole !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can remove admins.' });
      return;
    }

    const targetAdminId = String(req.params.adminId || '').trim().toLowerCase();
    if (targetAdminId === String(req.session!.adminId || '').toLowerCase()) {
      res.status(400).json({ error: 'You cannot remove your own active Super Admin session.' });
      return;
    }

    const target = state.admins.find((a) => a.adminId.toLowerCase() === targetAdminId);
    if (!target) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }
    if (!target.active) {
      res.json({ ok: true, admin: sanitizeAdminForClient(target) });
      return;
    }

    const superCount = state.admins.filter((a) => a.active && a.role === 'Super Admin').length;
    if (target.role === 'Super Admin' && superCount <= 1) {
      res.status(400).json({ error: 'At least one Super Admin must remain active.' });
      return;
    }

    const previousRole = target.role;
    target.active = false;
    target.slotIndex = 0;
    target.updatedAt = Date.now();

    pushAuditLog(
      req.session!.username || 'Super Admin',
      actorRole,
      req.session!.sub,
      'ADMIN_REMOVED',
      `${target.username} (${target.adminId})`,
      `Removed from ${previousRole} and revoked Admin Portal access`
    );
    saveState();
    res.json({ ok: true, admin: sanitizeAdminForClient(target) });
  });

  app.delete('/api/admin/staff/:adminId', requireAdmin, (req: AuthedRequest, res) => {
    const actorRole = req.session!.role!;
    if (actorRole !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can delete admin accounts.' });
      return;
    }

    const targetAdminId = String(req.params.adminId || '').trim().toLowerCase();
    if (targetAdminId === String(req.session!.adminId || '').toLowerCase()) {
      res.status(400).json({ error: 'You cannot delete your own active Super Admin session.' });
      return;
    }

    const idx = state.admins.findIndex((a) => a.adminId.toLowerCase() === targetAdminId);
    if (idx < 0) {
      res.status(404).json({ error: 'Admin account not found.' });
      return;
    }

    const target = state.admins[idx];
    const superCount = state.admins.filter((a) => a.active && a.role === 'Super Admin').length;
    if (target.active && target.role === 'Super Admin' && superCount <= 1) {
      res.status(400).json({ error: 'At least one Super Admin account must remain active.' });
      return;
    }

    state.admins.splice(idx, 1);
    for (const promo of state.promotionRequests) {
      if (promo.staffAdminId === target.adminId && promo.status === 'pending') {
        promo.status = 'rejected';
        promo.reviewedBy = req.session!.username || 'Super Admin';
        promo.updatedAt = Date.now();
      }
    }

    pushAuditLog(
      req.session!.username || 'Super Admin',
      actorRole,
      req.session!.sub,
      'ADMIN_ACCOUNT_DELETED',
      `${target.username} (${target.adminId})`,
      `Permanently deleted admin account (previous role: ${target.role})`
    );
    saveState();
    res.json({ ok: true });
  });

  app.get('/api/admin/support/:threadId/messages', requireAdmin, (req, res) => {
    res.json({ messages: state.supportMessages[req.params.threadId] || [] });
  });

  app.post('/api/admin/support/:threadId/messages', requireAdmin, (req: AuthedRequest, res) => {
    const thread = state.supportThreads.find((t) => t.id === req.params.threadId);
    if (!thread) {
      res.status(404).json({ error: 'Support thread not found.' });
      return;
    }
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const now = Date.now();
    const msg = {
      id: `msg_${now}_${crypto.randomBytes(2).toString('hex')}`,
      senderUid: req.session!.sub,
      senderName: `Admin Team · ${req.session!.username}`,
      senderType: 'admin',
      text: text.slice(0, 1500),
      createdAt: now,
    };
    thread.lastMessage = text.slice(0, 300);
    thread.unreadByAdmin = false;
    thread.updatedAt = now;
    state.supportMessages[thread.id] = [...(state.supportMessages[thread.id] || []), msg];
    saveState();
    res.json({ ok: true, message: msg });
  });

  app.post('/api/admin/server-config', requireAdmin, (req: AuthedRequest, res) => {
    const role = req.session!.role!;
    if (role !== 'Super Admin' && role !== 'Guild Master Admin Supervisor' && role !== 'Guild Master Admin') {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    state.serverConfigPublic = {
      ...state.serverConfigPublic,
      serverOnline: Boolean(req.body?.serverOnline),
      onlinePlayers: Math.max(0, Number(req.body?.onlinePlayers || 0)),
      maxPlayers: Math.max(1, Number(req.body?.maxPlayers || 100)),
      motd: String(req.body?.motd || '').trim().slice(0, 200),
      updatedBy: req.session!.username || 'Admin',
      updatedAt: Date.now(),
    };
    if (role === 'Super Admin' && req.body?.serverIp) {
      state.serverConfigPrivate = {
        serverIp: String(req.body.serverIp).trim().slice(0, 120),
        serverPort: String(req.body.serverPort || '25565').trim().slice(0, 16),
        serverVersion: String(req.body.serverVersion || '1.21.4').trim().slice(0, 40),
        updatedAt: Date.now(),
      };
    }
    pushAuditLog(req.session!.username || 'Admin', role, req.session!.sub, 'SERVER_CONFIG_UPDATED', 'server_config', 'Updated realm config');
    saveState();
    res.json({ ok: true, serverConfigPublic: state.serverConfigPublic, serverConfigPrivate: state.serverConfigPrivate });
  });

  return app;
}
