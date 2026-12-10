import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const RAW_KV_BASE = (
  process.env.KV_REST_API_URL ||
  process.env.UPSTASH_REDIS_REST_URL ||
  process.env.REALM_SYNC_KV_URL ||
  ''
)
  .trim()
  .replace(/\/+$/, '');
const KV_BASE = /^https?:\/\/.+/.test(RAW_KV_BASE) ? RAW_KV_BASE : '';
const KV_TOKEN = (
  process.env.KV_REST_API_TOKEN ||
  process.env.UPSTASH_REDIS_REST_TOKEN ||
  process.env.REALM_SYNC_KV_TOKEN ||
  ''
).trim();
const KV_ENABLED = Boolean(KV_BASE && KV_TOKEN);
const KV_MISCONFIGURED_REASON =
  RAW_KV_BASE && !KV_BASE
    ? 'KV_REST_API_URL must be an https:// Upstash/Vercel KV URL (not a Spreadsheet ID).'
    : '';
const KV_STATE_KEY = 'the_lost_soles:realm_state:v1';
const KV_VERSION_KEY = 'the_lost_soles:realm_version:v1';
const KV_IMG_PREFIX = 'the_lost_soles:img:';

export function validateAppsScriptUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (host === 'script.google.com' || host === 'script.googleusercontent.com') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

const SHEETS_APP_SCRIPT_URL = validateAppsScriptUrl(process.env.GOOGLE_SHEETS_APP_SCRIPT_URL);
const SHEETS_SYNC_SECRET = String(process.env.GOOGLE_SHEETS_SYNC_SECRET || '').trim();

function getConfiguredSheetsUrl() {
  const overrideUrl =
    typeof state !== 'undefined' ? validateAppsScriptUrl(state?.sheetsAppScriptUrlOverride) : '';
  return (
    overrideUrl ||
    validateAppsScriptUrl(process.env.GOOGLE_SHEETS_APP_SCRIPT_URL) ||
    SHEETS_APP_SCRIPT_URL
  );
}

function loadFirebaseAppletConfig() {
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(__dirname, '..', 'firebase-applet-config.json'),
    ];
    const found = candidates.find((p) => fs.existsSync(p));
    if (!found) return null;
    const parsed = JSON.parse(fs.readFileSync(found, 'utf8'));
    if (parsed?.projectId && parsed?.firestoreDatabaseId) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

const FIREBASE_APPLET_CONFIG = loadFirebaseAppletConfig();

function decodeFirestoreValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) {
    const ms = Date.parse(String(val.timestampValue));
    return Number.isFinite(ms) ? ms : Date.now();
  }
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(decodeFirestoreValue)
      : [];
  }
  if ('mapValue' in val) {
    const out = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc(docObj) {
  const name = String(docObj?.name || '');
  const id = name.split('/').pop() || '';
  const out = { id };
  const fields = docObj?.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function fetchPublicRecordsFromFirebaseRest() {
  if (!FIREBASE_APPLET_CONFIG) return null;
  const { projectId, firestoreDatabaseId, apiKey } = FIREBASE_APPLET_CONFIG;
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
  const keyQs = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';

  const result = { serverConfigPublic: null, news: [], communityPosts: [] };

  try {
    const pubRes = await fetch(`${base}/server_config/public${keyQs}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (pubRes.ok) {
      const pubJson = await pubRes.json().catch(() => null);
      if (pubJson?.fields) {
        const decoded = decodeFirestoreDoc(pubJson);
        delete decoded.id;
        result.serverConfigPublic = decoded;
      }
    }
  } catch {
    // Non-blocking Firebase REST read
  }

  try {
    const newsRes = await fetch(`${base}/news${apiKey ? `?pageSize=50&key=${encodeURIComponent(apiKey)}` : '?pageSize=50'}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (newsRes.ok) {
      const newsJson = await newsRes.json().catch(() => null);
      if (Array.isArray(newsJson?.documents)) {
        result.news = newsJson.documents.map(decodeFirestoreDoc).filter((x) => x.id && x.title);
      }
    }
  } catch {
    // Non-blocking
  }

  try {
    const postsRes = await fetch(`${base}/community_posts${apiKey ? `?pageSize=50&key=${encodeURIComponent(apiKey)}` : '?pageSize=50'}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (postsRes.ok) {
      const postsJson = await postsRes.json().catch(() => null);
      if (Array.isArray(postsJson?.documents)) {
        result.communityPosts = postsJson.documents
          .map((d) => ({ ...decodeFirestoreDoc(d), likesBy: [] }))
          .filter((x) => x.id && x.imageUrl);
      }
    }
  } catch {
    // Non-blocking
  }

  return result;
}

const DEFAULT_SUPER_ADMIN_ID = (process.env.SUPER_ADMIN_ID || 'Rahin').trim();
const DEFAULT_SUPER_ADMIN_SCRYPT_HASH =
  'scrypt$7f8e9a1b2c3d4e5f6a7b8c9d0e1f2a3b$6f003c74d3214764581bff1567776a3e1af36657a0b62f26f867c73bb90a3170f41859051d8bee7b7879d6897ed0c7b63ff52ffcb256b046c6b25cf47cdccd5e';
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto
    .createHmac('sha256', 'the-lost-soles-session-secret-v1')
    .update(
      String(
        process.env.GOOGLE_SHEETS_APP_SCRIPT_URL ||
          process.env.SUPER_ADMIN_PASSWORD ||
          process.env.KV_REST_API_TOKEN ||
          DEFAULT_SUPER_ADMIN_SCRYPT_HASH
      )
    )
    .digest('hex');

const VALID_ROLES = [
  'Super Admin',
  'Guild Master Admin Supervisor',
  'Guild Master Admin',
  'HR Supervisor Admin',
  'HR Admin',
  'HR Admin Supervisor',
  'Reception Admin',
];

function createInitialState() {
  const now = Date.now();
  return {
    stateVersion: 0,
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
    sheetsAppScriptUrlOverride: '',
    emailjsConfigOverride: {
      serviceID: '',
      templateID: '',
      publicKey: '',
    },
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

function computeLocalDataVersion(s) {
  const explicit = Number(s?.stateVersion || 0);
  if (explicit > 0) return explicit;
  const hasRealData =
    (Array.isArray(s?.users) && s.users.length > 0) ||
    (Array.isArray(s?.pendingUsers) && s.pendingUsers.length > 0) ||
    (Array.isArray(s?.communityPosts) && s.communityPosts.length > 0) ||
    (Array.isArray(s?.admins) && s.admins.length > 1) ||
    (Array.isArray(s?.auditLogs) && s.auditLogs.length > 0);
  return hasRealData ? Math.max(Number(s?.serverConfigPublic?.updatedAt || 0), Date.now()) : 0;
}

function mergeParsedState(parsed) {
  const initial = createInitialState();
  const merged = {
    ...initial,
    ...parsed,
    admins: Array.isArray(parsed?.admins) && parsed.admins.length > 0 ? parsed.admins : initial.admins,
    uploadedImages: parsed?.uploadedImages || {},
    emailjsConfigOverride: {
      ...initial.emailjsConfigOverride,
      ...(parsed?.emailjsConfigOverride && typeof parsed.emailjsConfigOverride === 'object'
        ? parsed.emailjsConfigOverride
        : {}),
    },
  };
  merged.stateVersion = computeLocalDataVersion(merged);
  return merged;
}

function loadStateFromDisk() {
  ensureDirs();
  try {
    if (!fs.existsSync(STATE_FILE)) {
      const initial = createInitialState();
      fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return mergeParsedState(JSON.parse(raw));
  } catch {
    return createInitialState();
  }
}

let state = loadStateFromDisk();
let kvHydrated = false;
let sheetsHydrated = false;
let localSyncedVersion = Number(state.stateVersion || 0);
let kvSyncPromise = null;
let kvWriteChain = Promise.resolve();

let lastKvStatus = KV_ENABLED ? 'pending' : KV_MISCONFIGURED_REASON ? 'error' : 'disabled';
let lastKvError = KV_MISCONFIGURED_REASON;
let lastSheetsStatus = getConfiguredSheetsUrl() ? 'pending' : 'disabled';
let lastSheetsError = '';
let lastSheetsSyncAt = '';
let lastSheetsPollAt = 0;

async function kvGet(key) {
  if (!KV_ENABLED) return null;
  const res = await fetch(`${KV_BASE}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`KV GET failed with HTTP ${res.status}`);
  }
  const data = await res.json();
  if (data?.error) {
    throw new Error(String(data.error));
  }
  return data?.result ?? null;
}

async function kvPipeline(commands) {
  if (!KV_ENABLED) return null;
  const res = await fetch(`${KV_BASE}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`KV pipeline failed with status ${res.status}`);
  }
  return res.json();
}

function guessMimeFromFilename(filename) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function syncLocalUploadsToKv() {
  if (!KV_ENABLED) return;
  try {
    if (!fs.existsSync(UPLOADS_DIR)) return;
    const files = fs.readdirSync(UPLOADS_DIR);
    for (const file of files) {
      if (!/^[a-zA-Z0-9._-]+$/.test(file)) continue;
      const safePath = path.resolve(UPLOADS_DIR, file);
      if (!safePath.startsWith(UPLOADS_DIR + path.sep) || !fs.statSync(safePath).isFile()) continue;
      const base64 = fs.readFileSync(safePath).toString('base64');
      const mime = guessMimeFromFilename(file);
      await kvPipeline([['SET', `${KV_IMG_PREFIX}${file}`, JSON.stringify({ mime, base64 })]]);
    }
  } catch {
    // Non-blocking upload migration
  }
}

function writeStateToDisk(targetState) {
  ensureDirs();
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(targetState, null, 2), 'utf8');
  } catch {
    // Ignore disk write failure in ephemeral memory-only environments
  }
}

function hasMeaningfulData(s) {
  return (
    Number(s?.stateVersion || 0) > 0 ||
    (Array.isArray(s?.users) && s.users.length > 0) ||
    (Array.isArray(s?.pendingUsers) && s.pendingUsers.length > 0) ||
    (Array.isArray(s?.communityPosts) && s.communityPosts.length > 0) ||
    (Array.isArray(s?.admins) && s.admins.length > 1) ||
    (Array.isArray(s?.auditLogs) && s.auditLogs.length > 0)
  );
}

async function syncStateFromKv() {
  if (kvSyncPromise) {
    await kvSyncPromise;
    return;
  }
  kvSyncPromise = (async () => {
    try {
      if (KV_ENABLED) {
        try {
          const rawVer = await kvGet(KV_VERSION_KEY);
          const remoteVersion = Number(rawVer || 0);
          const currentLocalVer = Number(state.stateVersion || 0);

          if (remoteVersion > localSyncedVersion || (!kvHydrated && remoteVersion > 0)) {
            const rawState = await kvGet(KV_STATE_KEY);
            if (typeof rawState === 'string' && rawState.length > 2) {
              const parsed = mergeParsedState(JSON.parse(rawState));
              parsed.stateVersion = Math.max(Number(parsed.stateVersion || 0), remoteVersion);
              state = parsed;
              localSyncedVersion = parsed.stateVersion;
              writeStateToDisk(state);
              lastKvStatus = 'ok';
              lastKvError = '';
            }
          } else if (!kvHydrated && remoteVersion === 0 && currentLocalVer > 0) {
            await syncLocalUploadsToKv();
            await saveState('KV_INITIAL_MIGRATION');
            lastKvStatus = 'ok';
            lastKvError = '';
          } else {
            lastKvStatus = remoteVersion > 0 ? 'ok' : 'empty';
            lastKvError = '';
          }
          kvHydrated = true;
        } catch (kvErr) {
          lastKvStatus = 'error';
          lastKvError = kvErr instanceof Error ? kvErr.message : 'KV sync failed.';
        }
      }

      // Auto-hydrate from 2nd Data Server (Google Sheets) & 1st Data Server (Firebase public REST) on cold start
      const configuredSheetsUrl = getConfiguredSheetsUrl();
      if (configuredSheetsUrl) {
        const shouldColdHydrate = !sheetsHydrated && !hasMeaningfulData(state);
        const shouldPollRemote =
          IS_SERVERLESS &&
          (!KV_ENABLED || lastKvStatus === 'error') &&
          Date.now() - lastSheetsPollAt > 12000;

        if (shouldColdHydrate) {
          sheetsHydrated = true;
          lastSheetsPollAt = Date.now();
          const [pulled, fbPublic] = await Promise.all([
            pullSnapshotFromGoogleSheets(),
            fetchPublicRecordsFromFirebaseRest(),
          ]);
          if (pulled.ok && pulled.snapshot && hasMeaningfulData(pulled.snapshot)) {
            const prevOverride = state.sheetsAppScriptUrlOverride || '';
            const prevEmailOverride = state.emailjsConfigOverride || {};
            const restored = mergeParsedState(pulled.snapshot);
            restored.sheetsAppScriptUrlOverride = prevOverride || restored.sheetsAppScriptUrlOverride || '';
            if (!restored.emailjsConfigOverride?.templateID && prevEmailOverride?.templateID) {
              restored.emailjsConfigOverride = { ...restored.emailjsConfigOverride, ...prevEmailOverride };
            }
            restored.stateVersion = Math.max(Number(pulled.stateVersion || 0), restored.stateVersion || Date.now());
            state = restored;
            localSyncedVersion = restored.stateVersion;
            writeStateToDisk(state);
            if (KV_ENABLED) {
              try {
                const kvPayload = JSON.stringify({ ...state, uploadedImages: {} });
                await kvPipeline([
                  ['SET', KV_STATE_KEY, kvPayload],
                  ['SET', KV_VERSION_KEY, String(state.stateVersion)],
                ]);
                lastKvStatus = 'ok';
                lastKvError = '';
              } catch (seedErr) {
                lastKvStatus = 'error';
                lastKvError = seedErr instanceof Error ? seedErr.message : 'KV seed failed.';
              }
            }
          }

          // Also overlay newer/missing public records from 1st Data Server (Firebase Firestore)
          if (fbPublic) {
            let fbMerged = false;
            if (
              fbPublic.serverConfigPublic &&
              Number(fbPublic.serverConfigPublic.updatedAt || 0) > Number(state.serverConfigPublic?.updatedAt || 0)
            ) {
              state.serverConfigPublic = { ...state.serverConfigPublic, ...fbPublic.serverConfigPublic };
              fbMerged = true;
            }
            const existingNewsIds = new Set(state.news.map((n) => n.id));
            for (const n of fbPublic.news) {
              if (!existingNewsIds.has(n.id)) {
                state.news.unshift(n);
                existingNewsIds.add(n.id);
                fbMerged = true;
              }
            }
            const existingPostIds = new Set(state.communityPosts.map((p) => p.id));
            for (const p of fbPublic.communityPosts) {
              if (!existingPostIds.has(p.id)) {
                state.communityPosts.unshift(p);
                existingPostIds.add(p.id);
                fbMerged = true;
              }
            }
            if (fbMerged) {
              writeStateToDisk(state);
            }
          }
        } else if (shouldPollRemote) {
          sheetsHydrated = true;
          lastSheetsPollAt = Date.now();
          try {
            const capRes = await fetch(configuredSheetsUrl, {
              method: 'GET',
              redirect: 'follow',
              signal: AbortSignal.timeout(5000),
            });
            const capJson = await capRes.json().catch(() => null);
            const remoteVersion = Number(capJson?.stateVersion || 0);
            if (capRes.ok && capJson?.ok && remoteVersion > Number(state.stateVersion || 0)) {
              const pulled = await pullSnapshotFromGoogleSheets();
              if (pulled.ok && pulled.snapshot && hasMeaningfulData(pulled.snapshot)) {
                const prevOverride = state.sheetsAppScriptUrlOverride || '';
                const prevEmailOverride = state.emailjsConfigOverride || {};
                const restored = mergeParsedState(pulled.snapshot);
                restored.sheetsAppScriptUrlOverride = prevOverride || restored.sheetsAppScriptUrlOverride || '';
                if (!restored.emailjsConfigOverride?.templateID && prevEmailOverride?.templateID) {
                  restored.emailjsConfigOverride = { ...restored.emailjsConfigOverride, ...prevEmailOverride };
                }
                restored.stateVersion = Math.max(
                  Number(pulled.stateVersion || 0),
                  remoteVersion,
                  restored.stateVersion || Date.now()
                );
                state = restored;
                localSyncedVersion = restored.stateVersion;
                writeStateToDisk(state);
              }
            }
          } catch {
            // Non-blocking remote poll
          }
        } else {
          sheetsHydrated = true;
        }
      } else {
        const shouldColdHydrateFbOnly = !sheetsHydrated && !hasMeaningfulData(state);
        sheetsHydrated = true;
        if (shouldColdHydrateFbOnly) {
          const fbPublic = await fetchPublicRecordsFromFirebaseRest();
          if (fbPublic) {
            if (fbPublic.serverConfigPublic) {
              state.serverConfigPublic = { ...state.serverConfigPublic, ...fbPublic.serverConfigPublic };
            }
            const existingNewsIds = new Set(state.news.map((n) => n.id));
            for (const n of fbPublic.news) {
              if (!existingNewsIds.has(n.id)) state.news.unshift(n);
            }
            const existingPostIds = new Set(state.communityPosts.map((p) => p.id));
            for (const p of fbPublic.communityPosts) {
              if (!existingPostIds.has(p.id)) state.communityPosts.unshift(p);
            }
            writeStateToDisk(state);
          }
        }
      }
    } finally {
      kvSyncPromise = null;
    }
  })();
  await kvSyncPromise;
}

export function buildSanitizedSheetsSnapshot(sourceState = state) {
  return {
    stateVersion: Number(sourceState?.stateVersion || 0),
    serverConfigPublic: sourceState?.serverConfigPublic || {},
    serverConfigPrivate: sourceState?.serverConfigPrivate || {},
    emailjsConfigOverride: sourceState?.emailjsConfigOverride || {},
    pendingUsers: (sourceState?.pendingUsers || []).map((p) => {
      const copy = { ...p };
      delete copy.passwordHash;
      return copy;
    }),
    users: (sourceState?.users || []).map((u) => {
      const copy = { ...u };
      delete copy.passwordHash;
      return copy;
    }),
    admins: (sourceState?.admins || []).map((a) => {
      const copy = { ...a };
      delete copy.passwordHash;
      return copy;
    }),
    news: sourceState?.news || [],
    communityPosts: (sourceState?.communityPosts || []).map((post) => ({ ...post })),
    postComments: sourceState?.postComments || {},
    reports: sourceState?.reports || [],
    adminApplications: (sourceState?.adminApplications || []).map((app) => {
      const copy = { ...app };
      delete copy.desiredPasswordHash;
      return copy;
    }),
    banRequests: sourceState?.banRequests || [],
    promotionRequests: sourceState?.promotionRequests || [],
    supportThreads: sourceState?.supportThreads || [],
    supportMessages: sourceState?.supportMessages || {},
    auditLogs: sourceState?.auditLogs || [],
  };
}

export async function pushSnapshotToGoogleSheets(
  eventName = 'STATE_SYNC',
  {
    url = getConfiguredSheetsUrl(),
    secret = process.env.GOOGLE_SHEETS_SYNC_SECRET || SHEETS_SYNC_SECRET,
    sourceState = state,
    fetchImpl = fetch,
    forceOverwrite = false,
  } = {}
) {
  const validatedUrl = validateAppsScriptUrl(url);
  if (!validatedUrl) {
    return {
      ok: false,
      skipped: true,
      error: 'GOOGLE_SHEETS_APP_SCRIPT_URL is not configured or invalid.',
    };
  }

  if (!forceOverwrite && !hasMeaningfulData(sourceState)) {
    return {
      ok: true,
      skippedOverwrite: true,
      event: eventName,
      syncedAt: new Date().toISOString(),
    };
  }

  try {
    // Keep up to 350 KB of serverless uploaded images inside lossless state so Vercel images survive cold starts
    const safeImages = {};
    let totalImageBytes = 0;
    for (const [k, v] of Object.entries(sourceState?.uploadedImages || {})) {
      const size = String(v?.base64 || '').length;
      if (size > 0 && totalImageBytes + size <= 350000) {
        safeImages[k] = v;
        totalImageBytes += size;
      }
    }
    const losslessCopy = { ...sourceState, uploadedImages: safeImages, sheetsAppScriptUrlOverride: '' };
    const payload = {
      action: 'push',
      secret: String(secret || '').trim(),
      event: String(eventName || 'STATE_SYNC'),
      stateVersion: Number(sourceState?.stateVersion || Date.now()),
      forceOverwrite: Boolean(forceOverwrite),
      snapshot: buildSanitizedSheetsSnapshot(sourceState),
      fullStateJson: JSON.stringify(losslessCopy),
    };

    const res = await fetchImpl(validatedUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: AbortSignal.timeout(forceOverwrite ? 18000 : IS_SERVERLESS ? 8000 : 18000),
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    if (!parsed && text.trim().startsWith('<')) {
      const errMsg =
        'Google Apps Script returned an access/login page instead of JSON. Set deployment "Who has access" to "Anyone" and redeploy.';
      lastSheetsStatus = 'error';
      lastSheetsError = errMsg;
      console.error('Google Sheets backup error:', errMsg);
      return { ok: false, error: errMsg };
    }

    if (!res.ok || !parsed || parsed.ok !== true) {
      const errMsg = parsed?.error || `Google Sheets sync HTTP ${res.status}`;
      lastSheetsStatus = 'error';
      lastSheetsError = errMsg;
      console.error('Google Sheets backup error:', errMsg);
      return { ok: false, error: errMsg };
    }

    const syncedAt = parsed.syncedAt || new Date().toISOString();
    lastSheetsStatus = 'ok';
    lastSheetsError = '';
    lastSheetsSyncAt = syncedAt;

    return {
      ok: true,
      skippedOverwrite: Boolean(parsed.skippedOverwrite),
      event: parsed.event || eventName,
      syncedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google Sheets sync failed.';
    lastSheetsStatus = 'error';
    lastSheetsError = msg;
    console.error('Google Sheets backup exception:', msg);
    return { ok: false, error: msg };
  }
}

export async function pullSnapshotFromGoogleSheets({
  url = getConfiguredSheetsUrl(),
  secret = process.env.GOOGLE_SHEETS_SYNC_SECRET || SHEETS_SYNC_SECRET,
  fetchImpl = fetch,
} = {}) {
  const validatedUrl = validateAppsScriptUrl(url);
  if (!validatedUrl) {
    return { ok: false, error: 'GOOGLE_SHEETS_APP_SCRIPT_URL is not configured or invalid.' };
  }
  try {
    // Check GET capability first so legacy Apps Script deployments are never hit with an unknown POST action
    const capRes = await fetchImpl(validatedUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
    const capText = await capRes.text();
    let capJson = null;
    try {
      capJson = JSON.parse(capText);
    } catch {
      capJson = null;
    }
    if (!capRes.ok || !capJson || capJson.ok !== true) {
      const errMsg =
        capJson?.error ||
        (capText.trim().startsWith('<')
          ? 'Google Apps Script returned an HTML login page. Set "Who has access" to "Anyone" and redeploy.'
          : `Google Apps Script check failed (HTTP ${capRes.status}).`);
      lastSheetsStatus = 'error';
      lastSheetsError = errMsg;
      return { ok: false, error: errMsg };
    }
    if (!capJson.supportsPull && !capJson.counts) {
      const errMsg =
        'Deployed Google Apps Script is outdated (pull not supported yet). Update Code.gs in Apps Script (Manage deployments -> Edit -> New version -> Deploy).';
      lastSheetsStatus = 'error';
      lastSheetsError = errMsg;
      return { ok: false, error: errMsg };
    }

    const res = await fetchImpl(validatedUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'pull',
        secret: String(secret || '').trim(),
      }),
      redirect: 'follow',
      signal: AbortSignal.timeout(25000),
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (!res.ok || !parsed || parsed.ok !== true || !parsed.snapshot) {
      const errMsg = parsed?.error || `Google Sheets restore failed (HTTP ${res.status}).`;
      lastSheetsStatus = 'error';
      lastSheetsError = errMsg;
      return { ok: false, error: errMsg };
    }
    lastSheetsStatus = 'ok';
    lastSheetsError = '';
    lastSheetsSyncAt = parsed.pulledAt || new Date().toISOString();
    return {
      ok: true,
      stateVersion: Number(parsed.stateVersion || 0),
      snapshot: parsed.snapshot,
      counts: parsed.counts || {},
      pulledAt: lastSheetsSyncAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google Sheets pull failed.';
    lastSheetsStatus = 'error';
    lastSheetsError = msg;
    return { ok: false, error: msg };
  }
}

async function saveState(eventName = 'STATE_SYNC', options = {}) {
  const nextVersion = Math.max(Date.now(), Number(state.stateVersion || 0) + 1);
  state.stateVersion = nextVersion;
  localSyncedVersion = nextVersion;
  writeStateToDisk(state);

  // Primary persistence (Disk + KV) with automatic failover to Google Sheets if primary fails
  let primarySuccess = true;
  if (KV_ENABLED) {
    const kvStatePayload = { ...state, uploadedImages: {} };
    const serialized = JSON.stringify(kvStatePayload);

    try {
      kvWriteChain = kvWriteChain
        .catch(() => {})
        .then(() =>
          kvPipeline([
            ['SET', KV_STATE_KEY, serialized],
            ['SET', KV_VERSION_KEY, String(nextVersion)],
          ])
        );
      await kvWriteChain;
      lastKvStatus = 'ok';
      lastKvError = '';
    } catch (err) {
      lastKvStatus = 'error';
      lastKvError = err instanceof Error ? err.message : 'KV write failed.';
      console.error('Primary KV/Firebase sync error, triggering automatic Google Sheets failover backup:', err);
      primarySuccess = false;
    }
  }

  // Secondary backup runs strictly after primary persistence completes, or automatically if primary failed
  if (options.syncSheets !== false && (getConfiguredSheetsUrl() || !primarySuccess)) {
    const backupRes = await pushSnapshotToGoogleSheets(
      `${eventName}${primarySuccess ? '' : '_FAILOVER_BACKUP'}`,
      { forceOverwrite: Boolean(options.forceOverwrite) }
    );
    if (!backupRes.ok && !primarySuccess) {
      console.error('Critical: Both primary persistence and Google Sheets backup failover failed.');
    }
  }
}

async function saveUploadedImage(filename, mime, base64, buf) {
  ensureDirs();
  const safePath = path.resolve(UPLOADS_DIR, filename);
  if (safePath.startsWith(UPLOADS_DIR + path.sep)) {
    try {
      fs.writeFileSync(safePath, buf);
    } catch {
      // Fallback gracefully in read-only runtimes
    }
  }
  if (KV_ENABLED) {
    try {
      await kvPipeline([['SET', `${KV_IMG_PREFIX}${filename}`, JSON.stringify({ mime, base64 })]]);
      return;
    } catch (err) {
      console.error('KV image save error:', err);
    }
  }
  if (IS_SERVERLESS) {
    state.uploadedImages = state.uploadedImages || {};
    state.uploadedImages[filename] = { mime, base64 };
    await saveState('IMAGE_UPLOADED', { syncSheets: false });
  }
}

async function deleteUploadedImage(filename) {
  const cleanName = path.basename(String(filename || ''));
  if (!cleanName || !/^[a-zA-Z0-9._-]+$/.test(cleanName)) return;
  const safePath = path.resolve(UPLOADS_DIR, cleanName);
  if (safePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(safePath)) {
    try {
      fs.unlinkSync(safePath);
    } catch {
      // ignore
    }
  }
  if (state.uploadedImages?.[cleanName]) {
    delete state.uploadedImages[cleanName];
  }
  if (KV_ENABLED) {
    try {
      await kvPipeline([['DEL', `${KV_IMG_PREFIX}${cleanName}`]]);
    } catch {
      // ignore
    }
  }
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptHash(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function safeStringEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signToken(payload) {
  const full = { ...payload, exp: Date.now() + 1000 * 60 * 60 * 24 };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!safeStringEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed?.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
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

function requireAdmin(req, res, next) {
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

function sanitizeUserForClient(u) {
  const copy = { ...u };
  delete copy.passwordHash;
  return copy;
}

function sanitizeAdminForClient(a) {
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

function generateServerCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len) =>
    Array.from({ length: len }, () => chars[crypto.randomInt(chars.length)]).join('');
  return `TLS-${pick(4)}-${pick(4)}`;
}

function pushAuditLog(actorName, actorRole, actorUid, action, target, details) {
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
  const jsonParser = express.json({ limit: '8mb' });
  app.use((req, res, next) => {
    let existingBody;
    try {
      existingBody = req.body;
    } catch (err) {
      res.status(400).json({ error: err?.message || 'Invalid request body.' });
      return;
    }
    if (existingBody !== undefined) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  app.use(async (_req, _res, next) => {
    try {
      await syncStateFromKv();
    } catch {
      // ignore hydration errors
    }
    next();
  });

  app.get('/uploads/:filename', asyncHandler(async (req, res) => {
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
    if (KV_ENABLED) {
      try {
        const rawImg = await kvGet(`${KV_IMG_PREFIX}${filename}`);
        if (typeof rawImg === 'string' && rawImg.length > 2) {
          const parsedImg = JSON.parse(rawImg);
          if (parsedImg?.base64 && parsedImg?.mime) {
            const buf = Buffer.from(parsedImg.base64, 'base64');
            ensureDirs();
            if (safePath.startsWith(UPLOADS_DIR + path.sep)) {
              try {
                fs.writeFileSync(safePath, buf);
              } catch {
                // ignore
              }
            }
            res.setHeader('Content-Type', parsedImg.mime);
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.send(buf);
            return;
          }
        }
      } catch {
        // ignore KV image fetch error
      }
    }
    res.status(404).end();
  }));

  function getRuntimeEmailJsConfig() {
    const clean = (val, placeholder) => {
      const s = String(val || '').trim();
      return !s || s === placeholder ? '' : s;
    };
    const saved = state?.emailjsConfigOverride || {};
    const rawServiceID =
      clean(process.env.VITE_EMAILJS_SERVICE_ID || process.env.EMAILJS_SERVICE_ID, 'YOUR_EMAILJS_SERVICE_ID') ||
      clean(saved.serviceID, 'YOUR_EMAILJS_SERVICE_ID');
    const serviceID = rawServiceID.startsWith('service_') ? rawServiceID : 'service_ufjq3ra';
    const templateID =
      clean(process.env.VITE_EMAILJS_TEMPLATE_ID || process.env.EMAILJS_TEMPLATE_ID, 'YOUR_EMAILJS_TEMPLATE_ID') ||
      clean(saved.templateID, 'YOUR_EMAILJS_TEMPLATE_ID');
    const publicKey =
      clean(process.env.VITE_EMAILJS_PUBLIC_KEY || process.env.EMAILJS_PUBLIC_KEY, 'YOUR_EMAILJS_PUBLIC_KEY') ||
      clean(saved.publicKey, 'YOUR_EMAILJS_PUBLIC_KEY');
    return {
      configured: Boolean(serviceID && templateID && publicKey),
      serviceIdLooksInvalid: Boolean(serviceID && !serviceID.startsWith('service_')),
      templateIdLooksInvalid: Boolean(templateID && !templateID.startsWith('template_')),
      serviceID,
      templateID,
      publicKey,
    };
  }

  function getSyncStatusSnapshot() {
    return {
      primaryServer: 'firebase',
      secondaryServer: 'google_sheets',
      firebaseProjectId: FIREBASE_APPLET_CONFIG?.projectId || '',
      firebaseDatabaseId: FIREBASE_APPLET_CONFIG?.firestoreDatabaseId || '',
      kvEnabled: KV_ENABLED,
      kvStatus: KV_ENABLED ? lastKvStatus : KV_MISCONFIGURED_REASON ? 'error' : 'disabled',
      kvError: lastKvError,
      sheetsEnabled: Boolean(getConfiguredSheetsUrl()),
      sheetsHasOverride: Boolean(state?.sheetsAppScriptUrlOverride),
      sheetsStatus: getConfiguredSheetsUrl() ? lastSheetsStatus : 'disabled',
      sheetsError: lastSheetsError,
      lastSheetsSyncAt,
      stateVersion: state.stateVersion || 0,
      counts: {
        users: state.users.length,
        pendingUsers: state.pendingUsers.filter((p) => p.status === 'pending').length,
        communityPosts: state.communityPosts.length,
        news: state.news.length,
        admins: state.admins.length,
        auditLogs: state.auditLogs.length,
      },
    };
  }

  app.get('/api/health', (_req, res) => {
    const sync = getSyncStatusSnapshot();
    res.json({
      ok: true,
      service: 'the-lost-soles',
      primaryServer: sync.primaryServer,
      secondaryServer: sync.secondaryServer,
      firebaseDatabaseId: sync.firebaseDatabaseId,
      serverless: IS_SERVERLESS,
      cloudSync: KV_ENABLED,
      kvStatus: sync.kvStatus,
      kvError: sync.kvError,
      sheetsBackup: sync.sheetsEnabled,
      sheetsStatus: sync.sheetsStatus,
      sheetsError: sync.sheetsError,
      lastSheetsSyncAt: sync.lastSheetsSyncAt,
      emailjsConfigured: getRuntimeEmailJsConfig().configured,
      stateVersion: sync.stateVersion,
      counts: sync.counts,
    });
  });

  app.get('/api/admin/emailjs-config', requireAdmin, (_req, res) => {
    res.json(getRuntimeEmailJsConfig());
  });

  app.post('/api/admin/emailjs-config', requireAdmin, asyncHandler(async (req, res) => {
    if (req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can save EmailJS configuration.' });
      return;
    }
    const serviceID = String(req.body?.serviceID || '').trim();
    const templateID = String(req.body?.templateID || '').trim();
    const publicKey = String(req.body?.publicKey || '').trim();

    if (!serviceID.startsWith('service_')) {
      res.status(400).json({ error: 'EmailJS Service ID must start with "service_".' });
      return;
    }
    if (!templateID.startsWith('template_')) {
      res.status(400).json({ error: 'EmailJS Template ID must start with "template_".' });
      return;
    }
    if (publicKey.length < 6) {
      res.status(400).json({ error: 'EmailJS Public Key is required.' });
      return;
    }

    state.emailjsConfigOverride = { serviceID, templateID, publicKey };
    pushAuditLog(
      req.session.username || 'Super Admin',
      req.session.role,
      req.session.sub,
      'EMAILJS_CONFIG_UPDATED',
      'EmailJS',
      `Configured EmailJS (${serviceID} / ${templateID}) in backend & Sheets`
    );
    await saveState('EMAILJS_CONFIG_UPDATED');
    res.json({ ok: true, status: getRuntimeEmailJsConfig() });
  }));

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

  app.post('/api/auth/register', asyncHandler(async (req, res) => {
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
    const requestedPendingId = typeof req.body?.pendingId === 'string' ? req.body.pendingId.trim() : '';
    const validCustomId =
      /^pending_[0-9]+_[a-f0-9]{6}$/.test(requestedPendingId) &&
      !state.pendingUsers.some((p) => p.id === requestedPendingId);
    const pendingId = validCustomId
      ? requestedPendingId
      : `pending_${now}_${crypto.randomBytes(3).toString('hex')}`;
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
    await saveState('PLAYER_REGISTERED');

    res.json({ ok: true, id: pendingId, passwordHash });
  }));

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

  app.get('/api/auth/me', requireAuth, (req, res) => {
    if (req.session?.kind === 'admin') {
      const adminRec = state.admins.find(
        (a) => a.adminId === req.session?.adminId && a.active
      );
      if (!adminRec) {
        res.status(401).json({ ok: false, error: 'Admin session is no longer active.' });
        return;
      }
      res.json({
        ok: true,
        kind: 'admin',
        adminProfile: sanitizeAdminForClient(adminRec),
        serverConfigPrivate: state.serverConfigPrivate,
      });
      return;
    }
    const user = state.users.find((u) => u.id === req.session?.sub);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Player session not found.' });
      return;
    }
    res.json({
      ok: true,
      kind: 'player',
      playerProfile: sanitizeUserForClient(user),
      serverConfigPrivate: user.status === 'active' ? state.serverConfigPrivate : null,
    });
  });

  app.get('/api/player/profile', requireAuth, (req, res) => {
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

  app.post('/api/player/admin-application', requireAuth, asyncHandler(async (req, res) => {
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
    await saveState('ADMIN_APP_SUBMITTED');
    res.json({ ok: true, id: appId });
  }));

  app.get('/api/support/my-thread', requireAuth, (req, res) => {
    const uid = req.session.sub;
    const messages = state.supportMessages[uid] || [];
    res.json({ messages });
  });

  app.post('/api/support/my-thread/messages', requireAuth, asyncHandler(async (req, res) => {
    const uid = req.session.sub;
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
    await saveState('SUPPORT_MESSAGE');
    res.json({ ok: true, message: msg });
  }));

  app.post('/api/community/upload', requireAuth, asyncHandler(async (req, res) => {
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
    await saveUploadedImage(filename, mime, match[2], buf);
    res.json({ imageUrl: `/uploads/${filename}`, storagePath: `local:${filename}` });
  }));

  app.post('/api/community/posts', requireAuth, asyncHandler(async (req, res) => {
    const session = req.session;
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
    const requestedPostId = typeof req.body?.postId === 'string' ? req.body.postId.trim() : '';
    const validCustomPostId =
      /^post_[0-9]+_[a-f0-9]{6}$/.test(requestedPostId) &&
      !state.communityPosts.some((p) => p.id === requestedPostId);
    const postId = validCustomPostId
      ? requestedPostId
      : `post_${now}_${crypto.randomBytes(3).toString('hex')}`;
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
    await saveState('POST_CREATED');
    const { likesBy: _ignoredLikes, ...copy } = post;
    res.json({ ok: true, post: copy });
  }));

  app.post('/api/community/posts/:postId/like', requireAuth, asyncHandler(async (req, res) => {
    const post = state.communityPosts.find((p) => p.id === req.params.postId);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const uid = req.session.sub;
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
    await saveState('POST_LIKED');
    res.json({ ok: true, liked, likesCount: post.likesCount });
  }));

  app.get('/api/community/posts/:postId/comments', (req, res) => {
    res.json({ comments: state.postComments[req.params.postId] || [] });
  });

  app.post('/api/community/posts/:postId/comments', requireAuth, asyncHandler(async (req, res) => {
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
    const session = req.session;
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
    await saveState('POST_COMMENTED');
    res.json({ ok: true, comment, commentsCount: post.commentsCount });
  }));

  app.post('/api/community/reports', requireAuth, asyncHandler(async (req, res) => {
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
      reporterUid: req.session.sub,
      reporterName: req.session.username || 'Member',
      reason: reason.slice(0, 500),
      status: 'open',
      resolvedBy: '',
      createdAt: now,
      updatedAt: now,
    });
    await saveState('POST_REPORTED');
    res.json({ ok: true, id: repId });
  }));

  app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
    const role = req.session.role;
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
      syncStatus: getSyncStatusSnapshot(),
    });
  });

  app.post('/api/admin/approve-user', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
      approvedBy: req.session.username || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    state.users.unshift(newUser);
    pending.status = 'approved';
    pending.reviewedBy = req.session.username || 'Admin';
    pending.updatedAt = now;
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      'PLAYER_APPROVED',
      `${pending.ocName} (${pending.ign})`,
      `Approved registration and assigned Server Code ${serverCode}`
    );
    await saveState('PLAYER_APPROVED');
    res.json({ ok: true, user: sanitizeUserForClient(newUser), serverCode });
  }));

  app.post('/api/admin/reject-user', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    pending.reviewedBy = req.session.username || 'Admin';
    pending.updatedAt = Date.now();
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      'PLAYER_REJECTED',
      `${pending.ocName} (${pending.ign})`,
      'Application declined.'
    );
    await saveState('PLAYER_REJECTED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/ban-user', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
      target.bannedBy = req.session.username;
      target.updatedAt = Date.now();
      pushAuditLog(
        req.session.username || 'Admin',
        role,
        req.session.sub,
        'PLAYER_BANNED',
        String(target.ign),
        `Direct ban: ${reason}`
      );
      await saveState('PLAYER_BANNED');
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
        requestedByUid: req.session.sub,
        requestedByName: req.session.username || 'HR Admin',
        requestedByRole: role,
        status: 'pending',
        reviewedBy: '',
        createdAt: now,
        updatedAt: now,
      });
      pushAuditLog(
        req.session.username || 'Admin',
        role,
        req.session.sub,
        'BAN_REQUEST_SUBMITTED',
        String(target.ign),
        `Submitted ban request: ${reason}`
      );
      await saveState('BAN_REQUEST_SUBMITTED');
      res.json({ ok: true, mode: 'pending' });
      return;
    }

    res.status(403).json({ error: 'Your role cannot ban players.' });
  }));

  app.post('/api/admin/unban-user', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
    if (
      role !== 'Super Admin' &&
      role !== 'Guild Master Admin Supervisor' &&
      role !== 'Guild Master Admin' &&
      role !== 'HR Supervisor Admin'
    ) {
      res.status(403).json({ error: 'Insufficient permissions to unban players.' });
      return;
    }
    const target = state.users.find((u) => u.id === req.body?.targetUserId);
    if (!target) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    target.status = 'active';
    target.banReason = '';
    target.bannedBy = '';
    target.updatedAt = Date.now();
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      'PLAYER_UNBANNED',
      String(target.ign),
      'Unbanned player account and restored active status'
    );
    await saveState('PLAYER_UNBANNED');
    res.json({ ok: true, user: sanitizeUserForClient(target) });
  }));

  app.post('/api/admin/update-user', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
    if (role === 'Reception Admin' || role === 'HR Admin Supervisor') {
      res.status(403).json({ error: 'Insufficient permissions to edit player data.' });
      return;
    }

    const target = state.users.find((u) => u.id === req.body?.targetUserId);
    if (!target) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }

    const ocName = String(req.body?.ocName ?? target.ocName ?? '').trim();
    const ign = String(req.body?.ign ?? target.ign ?? '').trim();
    const email = String(req.body?.email ?? target.email ?? '').trim();
    const emailLower = email.toLowerCase();
    const age = Number(req.body?.age ?? target.age);
    const gender = String(req.body?.gender ?? target.gender ?? '').trim();
    const country = String(req.body?.country ?? target.country ?? '').trim();
    const serverCode = String(req.body?.serverCode ?? target.serverCode ?? '').trim().toUpperCase();
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (ocName.length < 2 || ocName.length > 50) {
      res.status(400).json({ error: 'OC Name must be between 2 and 50 characters.' });
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(ign)) {
      res.status(400).json({ error: 'IGN must be 3–32 letters, numbers, or underscores.' });
      return;
    }
    if (!email.includes('@') || email.length < 5 || email.length > 120) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (!Number.isFinite(age) || age < 13 || age > 120) {
      res.status(400).json({ error: 'Age must be between 13 and 120.' });
      return;
    }
    if (!gender || gender.length > 40) {
      res.status(400).json({ error: 'Valid gender selection is required.' });
      return;
    }
    if (country.length < 2 || country.length > 80) {
      res.status(400).json({ error: 'Country is required.' });
      return;
    }
    if (serverCode.length < 3 || serverCode.length > 32) {
      res.status(400).json({ error: 'Server Code must be 3–32 characters.' });
      return;
    }
    if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
      res.status(400).json({ error: 'New password must be 6–128 characters.' });
      return;
    }

    const duplicateEmail = state.users.some(
      (u) => u.id !== target.id && u.emailLower === emailLower
    );
    if (duplicateEmail) {
      res.status(409).json({ error: 'Another player account already uses that email.' });
      return;
    }

    const changes = [];
    if (target.ocName !== ocName) changes.push(`ocName: ${target.ocName} -> ${ocName}`);
    if (target.ign !== ign) changes.push(`ign: ${target.ign} -> ${ign}`);
    if (target.email !== email) changes.push(`email: ${target.email} -> ${email}`);
    if (Number(target.age) !== age) changes.push(`age: ${target.age} -> ${age}`);
    if (target.gender !== gender) changes.push(`gender: ${target.gender} -> ${gender}`);
    if (target.country !== country) changes.push(`country: ${target.country} -> ${country}`);
    if (target.serverCode !== serverCode) changes.push(`serverCode updated`);
    if (newPassword) changes.push('password reset');

    target.ocName = ocName;
    target.ign = ign;
    target.email = email;
    target.emailLower = emailLower;
    target.age = age;
    target.gender = gender;
    target.country = country;
    target.serverCode = serverCode;
    if (newPassword) {
      target.passwordHash = hashPassword(newPassword);
    }
    target.updatedAt = Date.now();

    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      'PLAYER_UPDATED',
      `${ocName} (${ign})`,
      changes.length ? `Updated fields: ${changes.join(', ')}` : 'Saved player profile'
    );
    await saveState('PLAYER_UPDATED');
    res.json({ ok: true, user: sanitizeUserForClient(target) });
  }));

  app.post('/api/admin/resolve-ban', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    banReq.reviewedBy = req.session.username || 'Supervisor';
    banReq.updatedAt = Date.now();

    if (approve) {
      const target = state.users.find((u) => u.id === banReq.targetUserId);
      if (target) {
        target.status = 'banned';
        target.banReason = banReq.reason;
        target.bannedBy = `${banReq.requestedByName} (Approved by ${req.session.username})`;
        target.updatedAt = Date.now();
      }
    }
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      approve ? 'BAN_REQUEST_APPROVED' : 'BAN_REQUEST_REJECTED',
      String(banReq.targetIgn),
      String(banReq.reason)
    );
    await saveState('BAN_RESOLVED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/reports/:reportId/resolve', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    rep.resolvedBy = req.session.username || 'Admin';
    rep.updatedAt = Date.now();

    if (action === 'delete') {
      const postIdx = state.communityPosts.findIndex((p) => p.id === rep.postId);
      if (postIdx >= 0) {
        const sp = String(state.communityPosts[postIdx].storagePath || '');
        if (sp.startsWith('local:')) {
          await deleteUploadedImage(sp.slice(6));
        }
        state.communityPosts.splice(postIdx, 1);
      }
    }
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      action === 'delete' ? 'REPORT_POST_DELETED' : 'REPORT_DISMISSED',
      String(rep.postTitle),
      String(rep.reason)
    );
    await saveState('REPORT_RESOLVED');
    res.json({ ok: true });
  }));

  app.delete('/api/admin/posts/:postId', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
      await deleteUploadedImage(sp.slice(6));
    }
    state.communityPosts.splice(idx, 1);
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      'POST_MODERATED_DELETE',
      String(removed.title),
      `Removed post by ${removed.authorName}`
    );
    await saveState('POST_DELETED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/news', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
    if (role !== 'Super Admin' && role !== 'Guild Master Admin Supervisor' && role !== 'Guild Master Admin') {
      res.status(403).json({ error: 'Insufficient permissions to publish announcements.' });
      return;
    }
    const now = Date.now();
    const requestedNewsId = typeof req.body?.newsId === 'string' ? req.body.newsId.trim() : '';
    const validCustomNewsId =
      /^news_[0-9]+_[a-f0-9]{6}$/.test(requestedNewsId) &&
      !state.news.some((n) => n.id === requestedNewsId);
    const id = validCustomNewsId
      ? requestedNewsId
      : `news_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const item = {
      id,
      title: String(req.body?.title || '').trim().slice(0, 120),
      category: String(req.body?.category || 'Announcement'),
      summary: String(req.body?.summary || '').trim().slice(0, 300),
      content: String(req.body?.content || '').trim().slice(0, 8000),
      imageUrl: String(req.body?.imageUrl || '').trim().slice(0, 500),
      authorName: 'Admin Team',
      authorRole: role,
      authorUid: req.session.sub,
      flaggedForDeletion: false,
      flaggedBy: '',
      flagReason: '',
      createdAt: now,
      updatedAt: now,
    };
    state.news.unshift(item);
    pushAuditLog(req.session.username || 'Admin', role, req.session.sub, 'NEWS_PUBLISHED', item.title, item.category);
    await saveState('NEWS_PUBLISHED');
    res.json({ ok: true, item });
  }));

  app.delete('/api/admin/news/:newsId', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    pushAuditLog(req.session.username || 'Admin', role, req.session.sub, 'NEWS_DELETED', String(removed.title), 'Deleted announcement');
    await saveState('NEWS_DELETED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/news/:newsId/flag', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    item.flaggedBy = req.session.username || 'Admin';
    item.flagReason = String(req.body?.reason || '').trim().slice(0, 500);
    item.updatedAt = Date.now();
    pushAuditLog(req.session.username || 'Admin', role, req.session.sub, 'NEWS_FLAGGED_FOR_DELETION', String(item.title), String(item.flagReason));
    await saveState('NEWS_FLAGGED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/recruitment/toggle', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    state.serverConfigPublic.updatedBy = req.session.username || 'Admin';
    pushAuditLog(
      req.session.username || 'Admin',
      role,
      req.session.sub,
      'RECRUITMENT_TOGGLED',
      'server_config/public',
      `Set recruitmentOpen to ${state.serverConfigPublic.recruitmentOpen}`
    );
    await saveState('RECRUITMENT_TOGGLED');
    res.json({ ok: true, recruitmentOpen: state.serverConfigPublic.recruitmentOpen });
  }));

  app.post('/api/admin/applications/:appId/resolve', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    const assignedRole = String(req.body?.assignedRole || 'Reception Admin');

    if (!approve) {
      appItem.status = 'rejected';
      appItem.reviewedBy = req.session.username || 'Admin';
      appItem.updatedAt = Date.now();
      pushAuditLog(req.session.username || 'Admin', role, req.session.sub, 'ADMIN_APP_REJECTED', String(appItem.desiredAdminUsername), 'Declined');
      await saveState('ADMIN_APP_RESOLVED');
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
      createdBy: req.session.username || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    state.admins.push(newAdmin);
    appItem.status = 'approved';
    appItem.assignedRole = assignedRole;
    appItem.reviewedBy = req.session.username || 'Admin';
    appItem.updatedAt = now;
    pushAuditLog(req.session.username || 'Admin', role, req.session.sub, 'ADMIN_HIRED', `${newAdmin.username} (${appItem.ign})`, `Onboarded as ${assignedRole}`);
    await saveState('ADMIN_APP_RESOLVED');
    res.json({ ok: true, admin: sanitizeAdminForClient(newAdmin) });
  }));

  app.post('/api/admin/promotions', requireAdmin, asyncHandler(async (req, res) => {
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
      staffUid: req.session.sub,
      staffAdminId: req.session.adminId || '',
      staffUsername: req.session.username || 'Staff',
      currentRole: req.session.role || 'Reception Admin',
      requestedRole,
      justification,
      status: 'pending',
      reviewedBy: '',
      createdAt: now,
      updatedAt: now,
    });
    pushAuditLog(req.session.username || 'Admin', req.session.role, req.session.sub, 'PROMOTION_REQUESTED', req.session.username || '', `Requested ${requestedRole}`);
    await saveState('PROMOTION_REQUESTED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/promotions/:promoId/resolve', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
    const requestedRole = String(promo.requestedRole);
    if (approve && !VALID_ROLES.includes(requestedRole)) {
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
    promo.reviewedBy = req.session.username || 'Admin';
    promo.updatedAt = Date.now();
    pushAuditLog(req.session.username || 'Admin', role, req.session.sub, approve ? 'PROMOTION_APPROVED' : 'PROMOTION_REJECTED', String(promo.staffUsername), String(promo.requestedRole));
    await saveState('PROMOTION_RESOLVED');
    res.json({ ok: true });
  }));

  app.post('/api/admin/staff/:adminId/role', requireAdmin, asyncHandler(async (req, res) => {
    const actorRole = req.session.role;
    if (actorRole !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can directly promote or change staff roles.' });
      return;
    }

    const targetAdminId = String(req.params.adminId || '').trim().toLowerCase();
    const newRole = String(req.body?.role || '').trim();
    if (!VALID_ROLES.includes(newRole)) {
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
      req.session.username || 'Super Admin',
      actorRole,
      req.session.sub,
      'ADMIN_DIRECT_PROMOTION',
      `${target.username} (${target.adminId})`,
      `Changed role directly from ${previousRole} to ${newRole}`
    );
    await saveState('STAFF_PROMOTED');
    res.json({ ok: true, admin: sanitizeAdminForClient(target) });
  }));

  app.post('/api/admin/staff/:adminId/revoke', requireAdmin, asyncHandler(async (req, res) => {
    const actorRole = req.session.role;
    if (actorRole !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can remove admins.' });
      return;
    }

    const targetAdminId = String(req.params.adminId || '').trim().toLowerCase();
    if (targetAdminId === String(req.session.adminId || '').toLowerCase()) {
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
      req.session.username || 'Super Admin',
      actorRole,
      req.session.sub,
      'ADMIN_REMOVED',
      `${target.username} (${target.adminId})`,
      `Removed from ${previousRole} and revoked Admin Portal access`
    );
    await saveState('STAFF_REMOVED');
    res.json({ ok: true, admin: sanitizeAdminForClient(target) });
  }));

  app.delete('/api/admin/staff/:adminId', requireAdmin, asyncHandler(async (req, res) => {
    const actorRole = req.session.role;
    if (actorRole !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can delete admin accounts.' });
      return;
    }

    const targetAdminId = String(req.params.adminId || '').trim().toLowerCase();
    if (targetAdminId === String(req.session.adminId || '').toLowerCase()) {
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
        promo.reviewedBy = req.session.username || 'Super Admin';
        promo.updatedAt = Date.now();
      }
    }

    pushAuditLog(
      req.session.username || 'Super Admin',
      actorRole,
      req.session.sub,
      'ADMIN_ACCOUNT_DELETED',
      `${target.username} (${target.adminId})`,
      `Permanently deleted admin account (previous role: ${target.role})`
    );
    await saveState('STAFF_DELETED');
    res.json({ ok: true });
  }));

  app.get('/api/admin/support/:threadId/messages', requireAdmin, (req, res) => {
    res.json({ messages: state.supportMessages[req.params.threadId] || [] });
  });

  app.post('/api/admin/support/:threadId/messages', requireAdmin, asyncHandler(async (req, res) => {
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
      senderUid: req.session.sub,
      senderName: `Admin Team · ${req.session.username}`,
      senderType: 'admin',
      text: text.slice(0, 1500),
      createdAt: now,
    };
    thread.lastMessage = text.slice(0, 300);
    thread.unreadByAdmin = false;
    thread.updatedAt = now;
    state.supportMessages[thread.id] = [...(state.supportMessages[thread.id] || []), msg];
    await saveState('SUPPORT_MESSAGE');
    res.json({ ok: true, message: msg });
  }));

  app.post('/api/admin/server-config', requireAdmin, asyncHandler(async (req, res) => {
    const role = req.session.role;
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
      updatedBy: req.session.username || 'Admin',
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
    pushAuditLog(req.session.username || 'Admin', role, req.session.sub, 'SERVER_CONFIG_UPDATED', 'server_config', 'Updated realm config');
    await saveState('SERVER_CONFIG_UPDATED');
    res.json({ ok: true, serverConfigPublic: state.serverConfigPublic, serverConfigPrivate: state.serverConfigPrivate });
  }));

  app.post('/api/admin/backup-sheets', requireAdmin, asyncHandler(async (req, res) => {
    if (req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can trigger manual Google Sheets backup.' });
      return;
    }
    if (!getConfiguredSheetsUrl()) {
      res.status(400).json({
        error: 'GOOGLE_SHEETS_APP_SCRIPT_URL is not configured in environment secrets.',
      });
      return;
    }
    await syncStateFromKv();
    const result = await pushSnapshotToGoogleSheets('MANUAL_BACKUP', { forceOverwrite: true });
    if (!result.ok) {
      res.status(502).json({ error: result.error || 'Google Sheets backup failed.' });
      return;
    }
    pushAuditLog(
      req.session.username || 'Super Admin',
      req.session.role,
      req.session.sub,
      'SHEETS_MANUAL_BACKUP',
      'Google Sheets',
      'Manually pushed full realm backup to Google Sheets'
    );
    await saveState('AUDIT_ONLY', { syncSheets: false });
    res.json({ ok: true, syncedAt: result.syncedAt });
  }));

  app.post('/api/admin/restore-sheets', requireAdmin, asyncHandler(async (req, res) => {
    if (req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can restore data from Google Sheets.' });
      return;
    }
    if (!getConfiguredSheetsUrl()) {
      res.status(400).json({
        error: 'GOOGLE_SHEETS_APP_SCRIPT_URL is not configured in environment secrets.',
      });
      return;
    }
    const pulled = await pullSnapshotFromGoogleSheets();
    if (!pulled.ok || !pulled.snapshot) {
      res.status(502).json({ error: pulled.error || 'Failed to read backup from Google Sheets.' });
      return;
    }
    const prevOverride = state.sheetsAppScriptUrlOverride || '';
    const prevEmailOverride = state.emailjsConfigOverride || {};
    const restored = mergeParsedState(pulled.snapshot);
    restored.sheetsAppScriptUrlOverride = prevOverride || restored.sheetsAppScriptUrlOverride || '';
    if (!restored.emailjsConfigOverride?.templateID && prevEmailOverride?.templateID) {
      restored.emailjsConfigOverride = { ...restored.emailjsConfigOverride, ...prevEmailOverride };
    }
    restored.stateVersion = Math.max(Number(pulled.stateVersion || 0), restored.stateVersion || Date.now());
    state = restored;
    localSyncedVersion = state.stateVersion;
    pushAuditLog(
      req.session.username || 'Super Admin',
      req.session.role,
      req.session.sub,
      'SHEETS_RESTORED',
      'Google Sheets',
      `Restored realm state (${state.users.length} users, ${state.communityPosts.length} posts) from Google Sheets`
    );
    await saveState('SHEETS_RESTORED', { syncSheets: false });
    res.json({ ok: true, pulledAt: pulled.pulledAt, counts: getSyncStatusSnapshot().counts });
  }));

  app.post('/api/admin/import-firebase', requireAdmin, asyncHandler(async (req, res) => {
    if (req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can import records from Firebase Firestore.' });
      return;
    }
    const incoming = req.body || {};
    let importedCount = 0;

    if (
      incoming.serverConfigPublic &&
      Number(incoming.serverConfigPublic.updatedAt || 0) > Number(state.serverConfigPublic?.updatedAt || 0)
    ) {
      state.serverConfigPublic = { ...state.serverConfigPublic, ...incoming.serverConfigPublic };
      importedCount++;
    }
    if (
      incoming.serverConfigPrivate &&
      Number(incoming.serverConfigPrivate.updatedAt || 0) > Number(state.serverConfigPrivate?.updatedAt || 0)
    ) {
      state.serverConfigPrivate = { ...state.serverConfigPrivate, ...incoming.serverConfigPrivate };
      importedCount++;
    }
    if (Array.isArray(incoming.users)) {
      const existingIds = new Set(state.users.map((u) => u.id));
      for (const u of incoming.users) {
        if (u?.id && !existingIds.has(u.id)) {
          state.users.push(u);
          existingIds.add(u.id);
          importedCount++;
        }
      }
    }
    if (Array.isArray(incoming.pendingUsers)) {
      const existingIds = new Set(state.pendingUsers.map((p) => p.id));
      for (const p of incoming.pendingUsers) {
        if (p?.id && !existingIds.has(p.id)) {
          state.pendingUsers.push(p);
          existingIds.add(p.id);
          importedCount++;
        }
      }
    }
    if (Array.isArray(incoming.news)) {
      const existingIds = new Set(state.news.map((n) => n.id));
      for (const n of incoming.news) {
        if (n?.id && !existingIds.has(n.id)) {
          state.news.push(n);
          existingIds.add(n.id);
          importedCount++;
        }
      }
    }
    if (Array.isArray(incoming.communityPosts)) {
      const existingIds = new Set(state.communityPosts.map((c) => c.id));
      for (const c of incoming.communityPosts) {
        if (c?.id && !existingIds.has(c.id)) {
          state.communityPosts.push({ likesBy: [], ...c });
          existingIds.add(c.id);
          importedCount++;
        }
      }
    }
    if (Array.isArray(incoming.admins)) {
      const existingIds = new Set(state.admins.map((a) => a.adminId));
      for (const a of incoming.admins) {
        if (a?.adminId && a.adminId !== 'rahin' && !existingIds.has(a.adminId)) {
          state.admins.push(a);
          existingIds.add(a.adminId);
          importedCount++;
        }
      }
    }

    if (importedCount > 0) {
      pushAuditLog(
        req.session.username || 'Super Admin',
        req.session.role,
        req.session.sub,
        'FIREBASE_IMPORTED',
        'Firebase Firestore',
        `Imported ${importedCount} record(s) from Firebase Firestore into backend & Sheets`
      );
      await saveState('FIREBASE_IMPORTED', { forceOverwrite: true });
    }
    res.json({ ok: true, importedCount, counts: getSyncStatusSnapshot().counts });
  }));

  app.get('/api/admin/apps-script-code', requireAdmin, (_req, res) => {
    if (_req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can view the Apps Script source.' });
      return;
    }
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const candidates = [
      path.resolve(process.cwd(), 'google-apps-script', 'Code.gs'),
      path.resolve(__dirname, '..', 'google-apps-script', 'Code.gs'),
    ];
    const scriptPath = candidates.find((p) => fs.existsSync(p));
    if (!scriptPath) {
      res.status(404).json({ error: 'google-apps-script/Code.gs not found on server.' });
      return;
    }
    res.json({ ok: true, code: fs.readFileSync(scriptPath, 'utf8') });
  });

  async function probeSheetsEndpoint(url) {
    const validated = validateAppsScriptUrl(url);
    if (!validated) {
      return {
        ok: false,
        error: 'URL must be a valid https://script.google.com/macros/s/.../exec web app URL.',
      };
    }
    try {
      const capRes = await fetch(validated, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      const text = await capRes.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (!capRes.ok || !json || json.ok !== true) {
        const err =
          json?.error ||
          (text.trim().startsWith('<')
            ? 'Google Apps Script returned an HTML login page. Set "Who has access" to "Anyone" and redeploy.'
            : `Google Apps Script HTTP ${capRes.status}`);
        return { ok: false, error: err };
      }
      return {
        ok: true,
        url: validated,
        supportsPull: Boolean(json.supportsPull || json.counts),
        spreadsheetName: String(json.spreadsheetName || ''),
        sheetsCount: Number(json.sheetsCount || 0),
        counts: json.counts || null,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to reach Google Apps Script URL.',
      };
    }
  }

  app.post('/api/admin/test-sheets', requireAdmin, asyncHandler(async (req, res) => {
    if (req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can test Google Sheets connection.' });
      return;
    }
    const targetUrl = String(req.body?.url || '').trim() || getConfiguredSheetsUrl();
    if (!targetUrl) {
      res.status(400).json({ error: 'No Google Apps Script Web App URL provided or configured.' });
      return;
    }
    const probe = await probeSheetsEndpoint(targetUrl);
    if (!probe.ok) {
      lastSheetsStatus = 'error';
      lastSheetsError = probe.error;
      res.status(502).json(probe);
      return;
    }
    if (!probe.supportsPull) {
      lastSheetsStatus = 'error';
      lastSheetsError =
        'Connected to spreadsheet, but Apps Script is on an older Code.gs version (pull/restore missing). Paste the new Code.gs and deploy a New version.';
    } else {
      lastSheetsStatus = 'ok';
      lastSheetsError = '';
    }
    res.json(probe);
  }));

  app.post('/api/admin/sheets-config', requireAdmin, asyncHandler(async (req, res) => {
    if (req.session.role !== 'Super Admin') {
      res.status(403).json({ error: 'Only Super Admin can update the Google Sheets endpoint.' });
      return;
    }
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      state.sheetsAppScriptUrlOverride = '';
      await saveState('SHEETS_URL_CLEARED', { syncSheets: false });
      res.json({ ok: true, cleared: true });
      return;
    }
    const probe = await probeSheetsEndpoint(rawUrl);
    if (!probe.ok) {
      res.status(400).json({ error: probe.error });
      return;
    }
    state.sheetsAppScriptUrlOverride = probe.url;
    lastSheetsStatus = probe.supportsPull ? 'ok' : 'error';
    lastSheetsError = probe.supportsPull
      ? ''
      : 'Connected to spreadsheet, but Apps Script needs the updated Code.gs (Manage deployments -> Edit -> New version).';
    pushAuditLog(
      req.session.username || 'Super Admin',
      req.session.role,
      req.session.sub,
      'SHEETS_URL_UPDATED',
      'Google Sheets Data Server',
      `Updated active Apps Script Web App URL (${probe.spreadsheetName || 'Spreadsheet'})`
    );
    await saveState('SHEETS_URL_UPDATED', { syncSheets: false });
    res.json({
      ok: true,
      supportsPull: probe.supportsPull,
      spreadsheetName: probe.spreadsheetName,
      counts: probe.counts,
    });
  }));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err, _req, res, _next) => {
    console.error('API Error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err?.message || 'Internal server error.' });
    }
  });

  return app;
}

let cachedApp;

export default function handler(req, res) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }
    if (req.url && req.url.includes('__path=')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const originalPath = urlObj.searchParams.get('__path');
      if (originalPath) {
        const normalizedPath = originalPath.startsWith('/') ? originalPath : `/${originalPath}`;
        urlObj.searchParams.delete('__path');
        const qs = urlObj.searchParams.toString();
        req.url = normalizedPath + (qs ? `?${qs}` : '');
      }
    }
    return cachedApp(req, res);
  } catch (err) {
    console.error('Handler Error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err?.message || 'Serverless invocation error.' }));
    }
  }
}
