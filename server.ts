import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

// Pre-salted scrypt hash for initial Rahin Super Admin bootstrap when SUPER_ADMIN_PASSWORD env var is unset
const DEFAULT_SUPER_ADMIN_ID = (process.env.SUPER_ADMIN_ID || 'Rahin').trim();
const DEFAULT_SUPER_ADMIN_SCRYPT_HASH =
  'scrypt$7f8e9a1b2c3d4e5f6a7b8c9d0e1f2a3b$6f003c74d3214764581bff1567776a3e1af36657a0b62f26f867c73bb90a3170f41859051d8bee7b7879d6897ed0c7b63ff52ffcb256b046c6b25cf47cdccd5e';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'the-lost-soles' });
  });

  app.post('/api/auth/hash-password', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }
    const passwordHash = hashPassword(password);
    res.json({ passwordHash });
  });

  app.post('/api/auth/verify-password', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const passwordHash = typeof req.body?.passwordHash === 'string' ? req.body.passwordHash : '';
    if (!password || !passwordHash) {
      res.status(400).json({ valid: false, error: 'Missing credentials.' });
      return;
    }
    const valid = verifyScryptHash(password, passwordHash);
    res.json({ valid });
  });

  app.post('/api/auth/verify-admin', (req, res) => {
    const adminId = typeof req.body?.adminId === 'string' ? req.body.adminId.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const storedHash = typeof req.body?.storedHash === 'string' ? req.body.storedHash : '';

    if (!adminId || !password) {
      res.status(400).json({ valid: false, error: 'Admin ID and password are required.' });
      return;
    }

    if (storedHash) {
      const valid = verifyScryptHash(password, storedHash);
      res.json({ valid, defaultHash: storedHash });
      return;
    }

    // Default bootstrapped Super Admin (Rahin)
    if (adminId.toLowerCase() === DEFAULT_SUPER_ADMIN_ID.toLowerCase()) {
      const envPass = process.env.SUPER_ADMIN_PASSWORD;
      const valid = envPass
        ? safeStringEqual(password, envPass)
        : verifyScryptHash(password, DEFAULT_SUPER_ADMIN_SCRYPT_HASH);
      res.json({
        valid,
        isDefaultSuperAdmin: true,
        defaultHash: valid ? DEFAULT_SUPER_ADMIN_SCRYPT_HASH : undefined,
      });
      return;
    }

    res.json({ valid: false });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`The Lost Soles server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
