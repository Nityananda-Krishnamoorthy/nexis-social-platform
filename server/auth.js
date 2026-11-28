import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { getDb } from './db.js';

const ACCESS_SECRET = () => process.env.JWT_SECRET || 'nexis_dev_access_secret_2026';
const REFRESH_SECRET = () => process.env.JWT_REFRESH_SECRET || 'nexis_dev_refresh_secret_2026';

export const ACCESS_TTL = '15m';
export const REFRESH_TTL_DAYS = 7;

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username },
    ACCESS_SECRET(),
    { expiresIn: ACCESS_TTL }
  );
}

export function signRefreshToken(user) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    { sub: user.id, username: user.username, jti },
    REFRESH_SECRET(),
    { expiresIn: `${REFRESH_TTL_DAYS}d` }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_SECRET());
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, REFRESH_SECRET());
}

export function storeRefreshToken(userId, rawToken) {
  const db = getDb();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
  ).run(userId, hashToken(rawToken), expiresAt);
}

export function setAuthCookies(res, accessToken, refreshToken) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('nexis_access', accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('nexis_refresh', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/api/auth',
    maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res) {
  res.clearCookie('nexis_access', { path: '/' });
  res.clearCookie('nexis_refresh', { path: '/api/auth' });
}

export function sanitizeUser(row) {
  if (!row) return null;
  let links = [];
  try {
    links = row.links_json ? JSON.parse(row.links_json) : [];
    if (!Array.isArray(links)) links = [];
  } catch {
    links = [];
  }
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    bio: row.bio || '',
    pronouns: row.pronouns || '',
    category: row.category || '',
    gender: row.gender || 'prefer_not_to_say',
    links,
    showAccountSuggestions: row.show_account_suggestions !== undefined ? Boolean(row.show_account_suggestions) : true,
    avatarUrl: row.avatar_url || '',
    coverUrl: row.cover_url || '',
    location: row.location || '',
    website: row.website || '',
    verified: Boolean(row.verified),
    isPrivate: Boolean(row.is_private),
    allowComments: row.allow_comments || 'everyone',
    createdAt: row.created_at,
  };
}

function extractAccessToken(req) {
  if (req.cookies?.nexis_access) return req.cookies.nexis_access;
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7);
  }
  return null;
}

export function optionalAuth(req, _res, next) {
  const token = extractAccessToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const payload = verifyAccessToken(token);
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    req.user = user ? sanitizeUser(user) : null;
  } catch {
    req.user = null;
  }
  return next();
}

export function requireAuth(req, res, next) {
  const token = extractAccessToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const payload = verifyAccessToken(token);
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }
    req.user = sanitizeUser(user);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired access token' });
  }
}
