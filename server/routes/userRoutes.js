import express from 'express';
import { getDb } from '../db.js';
import { optionalAuth, requireAuth, sanitizeUser, signAccessToken } from '../auth.js';
import { getUserStats } from '../queries.js';
import { broadcastEvent } from '../events.js';
import { logActivity } from '../activity.js';

const router = express.Router();

router.get('/blocked', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT u.*, b.created_at AS blocked_at
    FROM blocks b
    JOIN users u ON u.id = b.blocked_id
    WHERE b.blocker_id = ?
    ORDER BY b.created_at DESC
  `).all(req.user.id);

  return res.json({
    blockedUsers: rows.map((r) => ({
      ...sanitizeUser(r),
      blockedAt: r.blocked_at,
    })),
  });
});

router.get('/search', optionalAuth, (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ users: [] });

  const rows = db.prepare(`
    SELECT * FROM users
    WHERE LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR LOWER(bio) LIKE ?
    LIMIT 12
  `).all(`%${q}%`, `%${q}%`, `%${q}%`);

  const viewerId = req.user?.id;
  const filtered = viewerId
    ? rows.filter((u) => {
        const blk = db.prepare(
          'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
        ).get(viewerId, u.id, u.id, viewerId);
        return !blk;
      })
    : rows;

  return res.json({ users: filtered.map(sanitizeUser) });
});

router.get('/notifications', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT n.*, u.username AS actor_username, u.display_name AS actor_display_name, u.avatar_url AS actor_avatar_url, u.verified AS actor_verified
    FROM notifications n
    JOIN users u ON u.id = n.actor_id
    WHERE n.recipient_id = ?
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 40
  `).all(req.user.id);

  const followRequests = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio, f.created_at
    FROM follows f
    JOIN users u ON u.id = f.follower_id
    WHERE f.following_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(req.user.id);

  const unreadCount = db.prepare(
    'SELECT COUNT(*) AS c FROM notifications WHERE recipient_id = ? AND is_read = 0'
  ).get(req.user.id).c;

  return res.json({
    notifications: rows.map((r) => ({
      id: r.id,
      type: r.type,
      postId: r.post_id,
      message: r.message,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
      actor: {
        id: r.actor_id,
        username: r.actor_username,
        displayName: r.actor_display_name,
        avatarUrl: r.actor_avatar_url,
        verified: Boolean(r.actor_verified),
      },
    })),
    followRequests: followRequests.map((f) => ({
      id: f.id,
      username: f.username,
      displayName: f.display_name,
      avatarUrl: f.avatar_url,
      bio: f.bio,
      createdAt: f.created_at,
    })),
    unreadCount,
  });
});

router.post('/notifications/read', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE recipient_id = ?').run(req.user.id);
  return res.json({ ok: true });
});

router.patch('/me', requireAuth, (req, res) => {
  const db = getDb();
  const {
    username,
    displayName,
    bio,
    pronouns,
    category,
    gender,
    links,
    showAccountSuggestions,
    location,
    website,
    avatarUrl,
    coverUrl,
    isPrivate,
    allowComments,
  } = req.body || {};

  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!current) return res.status(404).json({ error: 'User not found' });

  let nextUsername = current.username;
  if (username !== undefined) {
    const cleanHandle = String(username).trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{3,30}$/.test(cleanHandle)) {
      return res.status(400).json({ error: 'Username must be 3-30 lowercase letters, numbers, or underscores' });
    }
    if (cleanHandle !== current.username) {
      const taken = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(cleanHandle, req.user.id);
      if (taken) {
        return res.status(409).json({ error: 'That username is already taken' });
      }
      nextUsername = cleanHandle;
    }
  }

  let nextLinksJson = current.links_json || '[]';
  let nextWebsite = website !== undefined ? String(website).trim().slice(0, 160) : current.website;
  if (Array.isArray(links)) {
    const cleanedLinks = links
      .filter((l) => l && String(l.url || '').trim())
      .slice(0, 5)
      .map((l) => ({
        title: String(l.title || '').trim().slice(0, 40),
        url: String(l.url || '').trim().slice(0, 200),
      }));
    nextLinksJson = JSON.stringify(cleanedLinks);
    if (website === undefined && cleanedLinks.length > 0) {
      nextWebsite = cleanedLinks[0].url;
    } else if (website === undefined && cleanedLinks.length === 0) {
      nextWebsite = '';
    }
  }

  const allowedGenders = new Set(['prefer_not_to_say', 'male', 'female', 'custom']);
  const nextGender = gender !== undefined && allowedGenders.has(gender) ? gender : current.gender || 'prefer_not_to_say';

  db.prepare(`
    UPDATE users SET
      username = ?,
      display_name = ?,
      bio = ?,
      pronouns = ?,
      category = ?,
      gender = ?,
      links_json = ?,
      show_account_suggestions = ?,
      location = ?,
      website = ?,
      avatar_url = ?,
      cover_url = ?,
      is_private = ?,
      allow_comments = ?
    WHERE id = ?
  `).run(
    nextUsername,
    displayName !== undefined ? String(displayName).trim().slice(0, 60) : current.display_name,
    bio !== undefined ? String(bio).trim().slice(0, 150) : current.bio,
    pronouns !== undefined ? String(pronouns).trim().slice(0, 24) : current.pronouns || '',
    category !== undefined ? String(category).trim().slice(0, 40) : current.category || '',
    nextGender,
    nextLinksJson,
    showAccountSuggestions !== undefined
      ? showAccountSuggestions
        ? 1
        : 0
      : current.show_account_suggestions ?? 1,
    location !== undefined ? String(location).trim().slice(0, 80) : current.location,
    nextWebsite,
    avatarUrl !== undefined ? String(avatarUrl).trim() : current.avatar_url,
    coverUrl !== undefined ? String(coverUrl).trim() : current.cover_url,
    isPrivate !== undefined ? (isPrivate ? 1 : 0) : current.is_private,
    allowComments === 'followers' ? 'followers' : allowComments === 'everyone' ? 'everyone' : current.allow_comments,
    req.user.id
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (nextUsername !== current.username) {
    const newAccessToken = signAccessToken(updated);
    res.cookie('nexis_access', newAccessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 15 * 60 * 1000,
    });
  }
  return res.json({ user: sanitizeUser(updated) });
});

router.post('/follow-requests/:followerId', requireAuth, (req, res) => {
  const db = getDb();
  const action = req.body?.action;
  const followerId = Number(req.params.followerId);

  if (action === 'accept') {
    db.prepare("UPDATE follows SET status = 'accepted' WHERE follower_id = ? AND following_id = ?")
      .run(followerId, req.user.id);
    db.prepare(
      'INSERT INTO notifications (recipient_id, actor_id, type, message) VALUES (?, ?, ?, ?)'
    ).run(followerId, req.user.id, 'follow', 'accepted your follow request');
    broadcastEvent('notification', { type: 'follow' }, followerId);
    return res.json({ status: 'accepted' });
  }

  db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(followerId, req.user.id);
  return res.json({ status: 'declined' });
});

router.get('/:username', optionalAuth, (req, res) => {
  const db = getDb();
  const handle = String(req.params.username).toLowerCase().replace(/^@/, '');
  const userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(handle);
  if (!userRow) return res.status(404).json({ error: 'Profile not found' });

  const stats = getUserStats(userRow.id);
  let followStatus = 'none';
  let isBlocked = false;
  if (req.user) {
    const f = db.prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?')
      .get(req.user.id, userRow.id);
    if (f) followStatus = f.status;
    isBlocked = Boolean(
      db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(req.user.id, userRow.id)
    );
  }

  return res.json({
    profile: {
      ...sanitizeUser(userRow),
      ...stats,
      followStatus,
      isBlocked,
    },
  });
});

router.get('/:username/connections', optionalAuth, (req, res) => {
  const db = getDb();
  const handle = String(req.params.username).toLowerCase().replace(/^@/, '');
  const target = db.prepare('SELECT * FROM users WHERE username = ?').get(handle);
  if (!target) return res.status(404).json({ error: 'User not found' });

  const type = req.query.type === 'following' ? 'following' : 'followers';
  const rows =
    type === 'followers'
      ? db.prepare(`
          SELECT u.* FROM follows f
          JOIN users u ON u.id = f.follower_id
          WHERE f.following_id = ? AND f.status = 'accepted'
          ORDER BY f.created_at DESC
        `).all(target.id)
      : db.prepare(`
          SELECT u.* FROM follows f
          JOIN users u ON u.id = f.following_id
          WHERE f.follower_id = ? AND f.status = 'accepted'
          ORDER BY f.created_at DESC
        `).all(target.id);

  const viewerId = req.user?.id || null;
  const users = rows.map((u) => {
    let followStatus = 'none';
    if (viewerId && Number(viewerId) !== Number(u.id)) {
      const f = db.prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, u.id);
      if (f) followStatus = f.status;
    }
    return { ...sanitizeUser(u), followStatus };
  });

  return res.json({ users, type });
});

router.post('/:username/follow', requireAuth, (req, res) => {
  const db = getDb();
  const handle = String(req.params.username).toLowerCase().replace(/^@/, '');
  const target = db.prepare('SELECT * FROM users WHERE username = ?').get(handle);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'Cannot follow yourself' });

  const existing = db.prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user.id, target.id);

  let followStatus = 'none';
  if (existing) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.user.id, target.id);
  } else {
    followStatus = target.is_private ? 'pending' : 'accepted';
    db.prepare('INSERT INTO follows (follower_id, following_id, status) VALUES (?, ?, ?)')
      .run(req.user.id, target.id, followStatus);
    const notifType = followStatus === 'pending' ? 'follow_request' : 'follow';
    const msg = followStatus === 'pending' ? 'requested to follow you' : 'started following you';
    db.prepare('INSERT INTO notifications (recipient_id, actor_id, type, message) VALUES (?, ?, ?, ?)')
      .run(target.id, req.user.id, notifType, msg);
    broadcastEvent('notification', { type: notifType }, target.id);
  }

  const stats = getUserStats(target.id);
  return res.json({ followStatus, followersCount: stats.followersCount });
});

router.post('/:username/block', requireAuth, (req, res) => {
  const db = getDb();
  const handle = String(req.params.username).toLowerCase().replace(/^@/, '');
  const target = db.prepare('SELECT * FROM users WHERE username = ?').get(handle);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'Cannot block yourself' });

  const existing = db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .get(req.user.id, target.id);
  let blocked = false;
  if (existing) {
    db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user.id, target.id);
    logActivity(req.user.id, 'privacy', `Unblocked @${target.username}`, '', target.id);
  } else {
    db.prepare('INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.user.id, target.id);
    db.prepare('DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)')
      .run(req.user.id, target.id, target.id, req.user.id);
    blocked = true;
    logActivity(req.user.id, 'privacy', `Blocked @${target.username}`, '', target.id);
  }
  return res.json({ blocked });
});

export default router;
