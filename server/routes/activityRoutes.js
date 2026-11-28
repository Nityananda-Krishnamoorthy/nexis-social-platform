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

router.post('/search', requireAuth, (req, res) => {
  const query = String(req.body?.query || '').trim();
  if (!query) return res.json({ ok: true });
  logActivity(req.user.id, 'search', 'Searched NEXIS', query);
  return res.json({ ok: true });
});

router.delete('/search', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare("DELETE FROM activity_logs WHERE user_id = ? AND category = 'search'").run(req.user.id);
  return res.json({ ok: true });
});

export default router;
