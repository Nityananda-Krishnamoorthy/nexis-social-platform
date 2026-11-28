import express from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db.js';
import {
  clearAuthCookies,
  hashToken,
  optionalAuth,
  requireAuth,
  sanitizeUser,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  storeRefreshToken,
  verifyRefreshToken,
} from '../auth.js';
import { logActivity } from '../activity.js';

const router = express.Router();

function issueSession(res, userRow) {
  const accessToken = signAccessToken(userRow);
  const refreshToken = signRefreshToken(userRow);
  storeRefreshToken(userRow.id, refreshToken);
  setAuthCookies(res, accessToken, refreshToken);
  return { user: sanitizeUser(userRow), accessToken };
}

router.post('/register', (req, res) => {
  const db = getDb();
  const { username, displayName, email, password, bio = '' } = req.body || {};

  const cleanUsername = String(username || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanDisplay = String(displayName || '').trim();

  if (!cleanUsername || cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters' });
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required' });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  if (cleanUsername === 'gemini') {
    return res.status(400).json({ error: 'Username @gemini is reserved for NEXIS AI' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(cleanUsername, cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'Username or email is already registered' });
  }

  const passwordHash = bcrypt.hashSync(String(password), 10);
  const avatarUrl = `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(cleanUsername)}&backgroundColor=6366f1`;
  const coverUrl = 'linear-gradient(135deg, #1e1b4b 0%, #0f172a 55%, #164e63 100%)';

  const result = db.prepare(`
    INSERT INTO users (username, display_name, email, password_hash, bio, avatar_url, cover_url)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(cleanUsername, cleanDisplay || cleanUsername, cleanEmail, passwordHash, String(bio).slice(0, 260), avatarUrl, coverUrl);

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  const session = issueSession(res, userRow);
  logActivity(userRow.id, 'auth', 'Registered NEXIS account', `@${userRow.username}`);
  return res.status(201).json(session);
});

router.post('/login', (req, res) => {
  const db = getDb();
  const { identifier, password } = req.body || {};
  const cleanId = String(identifier || '').trim().toLowerCase().replace(/^@/, '');

  if (!cleanId || !password) {
    return res.status(400).json({ error: 'Username/email and password are required' });
  }

  const userRow = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(cleanId, cleanId);
  if (!userRow || !bcrypt.compareSync(String(password), userRow.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const session = issueSession(res, userRow);
  logActivity(userRow.id, 'auth', 'Signed in with password', `@${userRow.username}`);
  return res.json(session);
});

router.post('/demo', (req, res) => {
  const db = getDb();
  const target = String(req.body?.username || 'nityananda').toLowerCase().replace(/^@/, '');
  const allowed = new Set(['nityananda', 'maya_ai', 'arjun_dev', 'elena_design']);
  const username = allowed.has(target) ? target : 'nityananda';
  const userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!userRow) {
    return res.status(404).json({ error: 'Demo account not found' });
  }
  const session = issueSession(res, userRow);
  const privRow = db.prepare('SELECT private_key_jwk FROM demo_e2ee_keys WHERE user_id = ?').get(userRow.id);
  if (privRow) {
    const privateKeyJwk = JSON.parse(privRow.private_key_jwk);
    const { d: _secret, ...rest } = privateKeyJwk;
    const publicKeyJwk = { ...rest, key_ops: [] };
    db.prepare(`
      INSERT INTO user_e2ee_keys (user_id, public_key_jwk, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET
        public_key_jwk = excluded.public_key_jwk,
        updated_at = datetime('now')
    `).run(userRow.id, JSON.stringify(publicKeyJwk));
    session.demoKeyPair = { publicKeyJwk, privateKeyJwk };
  }
  return res.json(session);
});

router.post('/refresh', (req, res) => {
  const rawToken = req.cookies?.nexis_refresh || req.body?.refreshToken;
  if (!rawToken) {
    return res.status(401).json({ error: 'Refresh token missing' });
  }

  let payload;
  try {
    payload = verifyRefreshToken(rawToken);
  } catch {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Invalid or expired refresh token' });
  }

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const stored = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(tokenHash);

  if (!stored || stored.revoked || new Date(stored.expires_at).getTime() < Date.now()) {
    // Reuse detection: revoke all tokens for this user if an already-revoked token is replayed
    if (stored?.revoked) {
      db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?').run(payload.sub);
    }
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Refresh token revoked or expired' });
  }

  // Rotate refresh token
  db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE id = ?').run(stored.id);

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!userRow) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'User not found' });
  }

  const session = issueSession(res, userRow);
  logActivity(userRow.id, 'auth', 'Signed in with password', `@${userRow.username}`);
  return res.json(session);
});

router.post('/logout', (req, res) => {
  const rawToken = req.cookies?.nexis_refresh;
  if (rawToken) {
    const db = getDb();
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?').run(hashToken(rawToken));
  }
  clearAuthCookies(res);
  return res.json({ ok: true });
});

router.get('/session', optionalAuth, (req, res) => {
  return res.json({ user: req.user || null });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

export default router;
