import express from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../auth.js';
import { logActivity } from '../activity.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const uid = req.user.id;
  const category = String(req.query.category || 'all');

  const summary = {
    postsCount: db.prepare('SELECT COUNT(*) AS c FROM posts WHERE user_id = ?').get(uid).c,
    likesGivenCount: db.prepare('SELECT COUNT(*) AS c FROM likes WHERE user_id = ?').get(uid).c,
    commentsCount: db.prepare('SELECT COUNT(*) AS c FROM comments WHERE user_id = ?').get(uid).c,
    bookmarksCount: db.prepare('SELECT COUNT(*) AS c FROM bookmarks WHERE user_id = ?').get(uid).c,
    storiesCount: db.prepare('SELECT COUNT(*) AS c FROM stories WHERE user_id = ?').get(uid).c,
    instantsCount: db.prepare('SELECT COUNT(*) AS c FROM instants WHERE user_id = ?').get(uid).c,
    messagesSentCount: db.prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ?').get(uid).c,
    callsCount: db.prepare('SELECT COUNT(*) AS c FROM call_logs WHERE caller_id = ? OR callee_id = ?').get(uid, uid).c,
    blockedCount: db.prepare('SELECT COUNT(*) AS c FROM blocks WHERE blocker_id = ?').get(uid).c,
  };

  const logs =
    category !== 'all'
      ? db
          .prepare('SELECT * FROM activity_logs WHERE user_id = ? AND category = ? ORDER BY created_at DESC, id DESC LIMIT 60')
          .all(uid, category)
      : db
          .prepare('SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 80')
          .all(uid);

  const likedPosts = db.prepare(`
    SELECT p.id, p.content, p.media_url, u.username, u.display_name, l.created_at AS liked_at
    FROM likes l
    JOIN posts p ON p.id = l.post_id
    JOIN users u ON u.id = p.user_id
    WHERE l.user_id = ?
    ORDER BY l.created_at DESC
    LIMIT 20
  `).all(uid);

  const recentComments = db.prepare(`
    SELECT c.id, c.content, c.post_id, c.created_at, u.username AS post_author
    FROM comments c
    JOIN posts p ON p.id = c.post_id
    JOIN users u ON u.id = p.user_id
    WHERE c.user_id = ?
    ORDER BY c.created_at DESC
    LIMIT 20
  `).all(uid);

  const calls = db.prepare(`
    SELECT cl.*,
      uc.username AS caller_username, uc.display_name AS caller_name, uc.avatar_url AS caller_avatar,
      ur.username AS callee_username, ur.display_name AS callee_name, ur.avatar_url AS callee_avatar
    FROM call_logs cl
    JOIN users uc ON uc.id = cl.caller_id
    JOIN users ur ON ur.id = cl.callee_id
    WHERE cl.caller_id = ? OR cl.callee_id = ?
    ORDER BY cl.started_at DESC, cl.id DESC
    LIMIT 25
  `).all(uid, uid);

  return res.json({
    summary,
    logs: logs.map((l) => ({
      id: l.id,
      category: l.category,
      action: l.action,
      detail: l.detail,
      targetId: l.target_id,
      createdAt: l.created_at,
    })),
    interactions: {
      likedPosts: likedPosts.map((p) => ({
        id: p.id,
        content: p.content,
        mediaUrl: p.media_url,
        authorUsername: p.username,
        authorName: p.display_name,
        likedAt: p.liked_at,
      })),
      recentComments: recentComments.map((c) => ({
        id: c.id,
        content: c.content,
        postId: c.post_id,
        postAuthor: c.post_author,
        createdAt: c.created_at,
      })),
    },
    calls: calls.map((c) => ({
      id: c.id,
      conversationId: c.conversation_id,
      callType: c.call_type,
      status: c.status,
      durationSec: c.duration_sec,
      startedAt: c.started_at,
      direction: Number(c.caller_id) === Number(uid) ? 'outgoing' : 'incoming',
      peer:
        Number(c.caller_id) === Number(uid)
          ? { username: c.callee_username, displayName: c.callee_name, avatarUrl: c.callee_avatar }
          : { username: c.caller_username, displayName: c.caller_name, avatarUrl: c.caller_avatar },
    })),
  });
});

function parseSearchEntry(row) {
  let meta = null;
  try {
    const parsed = JSON.parse(row.detail);
    if (parsed && typeof parsed === 'object') meta = parsed;
  } catch {
    // legacy plain-text query
  }
  return {
    id: row.id,
    type: meta?.type || 'query',
    query: meta?.query || row.detail || '',
    label: meta?.label || meta?.displayName || meta?.query || row.detail || '',
    sublabel: meta?.sublabel || (meta?.username ? `@${meta.username}` : ''),
    username: meta?.username || null,
    avatarUrl: meta?.avatarUrl || null,
    verified: Boolean(meta?.verified),
    tag: meta?.tag || null,
    createdAt: row.created_at,
  };
}

router.get('/search', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, detail, created_at FROM activity_logs WHERE user_id = ? AND category = 'search' ORDER BY created_at DESC, id DESC LIMIT 40"
    )
    .all(req.user.id);

  const seen = new Set();
  const recentSearches = [];
  for (const row of rows) {
    const entry = parseSearchEntry(row);
    const key = `${entry.type}:${(entry.username || entry.tag || entry.query || '').toLowerCase()}`;
    if (!entry.label || seen.has(key)) continue;
    seen.add(key);
    recentSearches.push(entry);
    if (recentSearches.length >= 15) break;
  }

  return res.json({ recentSearches });
});

router.post('/search', requireAuth, (req, res) => {
  const db = getDb();
  const query = String(req.body?.query || '').trim();
  const type = String(req.body?.type || 'query');
  const username = req.body?.username ? String(req.body.username).trim().toLowerCase() : null;
  const tag = req.body?.tag ? String(req.body.tag).trim().toLowerCase().replace(/^#/, '') : null;

  if (!query && !username && !tag) return res.json({ ok: true });

  const payload =
    type === 'account' && username
      ? JSON.stringify({
          type: 'account',
          username,
          displayName: req.body?.displayName || username,
          avatarUrl: req.body?.avatarUrl || '',
          verified: Boolean(req.body?.verified),
          query: `@${username}`,
        })
      : type === 'tag' && tag
      ? JSON.stringify({
          type: 'tag',
          tag,
          label: `#${tag}`,
          sublabel: req.body?.sublabel || 'Hashtag',
          query: `#${tag}`,
        })
      : query;

  // Deduplicate exact prior search so it moves to the top
  db.prepare("DELETE FROM activity_logs WHERE user_id = ? AND category = 'search' AND detail = ?").run(
    req.user.id,
    payload
  );
  logActivity(req.user.id, 'search', 'Searched NEXIS', payload);
  return res.json({ ok: true });
});

router.delete('/search/:id', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare("DELETE FROM activity_logs WHERE id = ? AND user_id = ? AND category = 'search'").run(
    req.params.id,
    req.user.id
  );
  return res.json({ ok: true });
});

router.delete('/search', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare("DELETE FROM activity_logs WHERE user_id = ? AND category = 'search'").run(req.user.id);
  return res.json({ ok: true });
});

export default router;
