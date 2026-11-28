import express from 'express';
import { getDb } from '../db.js';
import { optionalAuth, requireAuth, sanitizeUser } from '../auth.js';
import { canViewUserPosts } from '../queries.js';
import { logActivity } from '../activity.js';
import { broadcastEvent } from '../events.js';

const router = express.Router();

function enrichInstants(rows, viewerId) {
  const db = getDb();
  return rows
    .map((r) => {
      const author = db.prepare('SELECT * FROM users WHERE id = ?').get(r.user_id);
      if (!author || !canViewUserPosts(viewerId, author)) return null;
      const likesCount = db.prepare('SELECT COUNT(*) AS c FROM instant_likes WHERE instant_id = ?').get(r.id).c;
      const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM instant_comments WHERE instant_id = ?').get(r.id).c;
      const likedByMe = viewerId
        ? Boolean(db.prepare('SELECT 1 FROM instant_likes WHERE user_id = ? AND instant_id = ?').get(viewerId, r.id))
        : false;
      return {
        id: r.id,
        title: r.title,
        caption: r.caption,
        mediaUrl: r.media_url,
        mediaType: r.media_type,
        bgGradient: r.bg_gradient,
        audioTag: r.audio_tag,
        music: (() => {
          try {
            return r.music_json ? JSON.parse(r.music_json) : null;
          } catch {
            return null;
          }
        })(),
        durationSec: r.duration_sec,
        createdAt: r.created_at,
        author: sanitizeUser(author),
        likesCount,
        commentsCount,
        likedByMe,
      };
    })
    .filter(Boolean);
}

router.get('/', optionalAuth, (req, res) => {
  const db = getDb();
  const cleanUser = String(req.query.username || '').trim().toLowerCase().replace(/^@/, '');
  let rows;
  if (cleanUser) {
    const target = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
    if (!target) return res.json({ instants: [] });
    rows = db.prepare('SELECT * FROM instants WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 40').all(target.id);
  } else {
    rows = db.prepare('SELECT * FROM instants ORDER BY created_at DESC, id DESC LIMIT 40').all();
  }
  return res.json({ instants: enrichInstants(rows, req.user?.id || null) });
});

router.post('/', requireAuth, (req, res) => {
  const {
    title,
    caption = '',
    mediaUrl = '',
    mediaType = 'card',
    bgGradient = 'linear-gradient(160deg, #1e1b4b 0%, #090d16 60%, #0891b2 100%)',
    audioTag = 'Original Audio • NEXIS',
    music = null,
    durationSec = 15,
  } = req.body || {};

  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return res.status(400).json({ error: 'Instant title is required' });

  const safeType = ['image', 'video', 'card'].includes(mediaType) ? mediaType : 'card';
  const db = getDb();
  const resolvedAudioTag = music ? `${music.title} • ${music.artist}` : String(audioTag).trim().slice(0, 80);
  const inserted = db.prepare(`
    INSERT INTO instants (user_id, title, caption, media_url, media_type, bg_gradient, audio_tag, music_json, duration_sec)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    cleanTitle.slice(0, 120),
    String(caption).trim().slice(0, 400),
    String(mediaUrl).trim(),
    safeType,
    bgGradient,
    resolvedAudioTag,
    music ? JSON.stringify(music) : '',
    Math.min(180, Math.max(5, Number(durationSec) || 15))
  );

  const row = db.prepare('SELECT * FROM instants WHERE id = ?').get(inserted.lastInsertRowid);
  const [instant] = enrichInstants([row], req.user.id);
  logActivity(req.user.id, 'media', 'Published an Instant', cleanTitle, instant.id);
  return res.status(201).json({ instant });
});

router.post('/:id/like', requireAuth, (req, res) => {
  const db = getDb();
  const inst = db.prepare('SELECT * FROM instants WHERE id = ?').get(req.params.id);
  if (!inst) return res.status(404).json({ error: 'Instant not found' });

  const existing = db.prepare('SELECT 1 FROM instant_likes WHERE user_id = ? AND instant_id = ?').get(req.user.id, inst.id);
  let liked = false;
  if (existing) {
    db.prepare('DELETE FROM instant_likes WHERE user_id = ? AND instant_id = ?').run(req.user.id, inst.id);
  } else {
    db.prepare('INSERT INTO instant_likes (user_id, instant_id) VALUES (?, ?)').run(req.user.id, inst.id);
    liked = true;
    logActivity(req.user.id, 'interaction', 'Liked an Instant', inst.title, inst.id);
    if (Number(inst.user_id) !== Number(req.user.id)) {
      db.prepare('INSERT INTO notifications (recipient_id, actor_id, type, message) VALUES (?, ?, ?, ?)')
        .run(inst.user_id, req.user.id, 'like', `liked your Instant "${inst.title}"`);
      broadcastEvent('notification', { type: 'instant_like' }, inst.user_id);
    }
  }
  const likesCount = db.prepare('SELECT COUNT(*) AS c FROM instant_likes WHERE instant_id = ?').get(inst.id).c;
  return res.json({ liked, likesCount });
});

router.get('/:id/comments', optionalAuth, (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.*, u.username, u.display_name, u.avatar_url, u.verified
    FROM instant_comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.instant_id = ?
    ORDER BY c.created_at ASC, c.id ASC
  `).all(req.params.id);

  return res.json({
    comments: rows.map((r) => ({
      id: r.id,
      content: r.content,
      createdAt: r.created_at,
      author: {
        id: r.user_id,
        username: r.username,
        displayName: r.display_name,
        avatarUrl: r.avatar_url,
        verified: Boolean(r.verified),
      },
    })),
  });
});

router.post('/:id/comments', requireAuth, (req, res) => {
  const db = getDb();
  const inst = db.prepare('SELECT * FROM instants WHERE id = ?').get(req.params.id);
  if (!inst) return res.status(404).json({ error: 'Instant not found' });

  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Comment content required' });

  const ins = db.prepare('INSERT INTO instant_comments (instant_id, user_id, content) VALUES (?, ?, ?)')
    .run(inst.id, req.user.id, content.slice(0, 300));
  logActivity(req.user.id, 'interaction', 'Commented on an Instant', content.slice(0, 80), inst.id);

  const row = db.prepare(`
    SELECT c.*, u.username, u.display_name, u.avatar_url, u.verified
    FROM instant_comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.id = ?
  `).get(ins.lastInsertRowid);

  const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM instant_comments WHERE instant_id = ?').get(inst.id).c;
  return res.status(201).json({
    comment: {
      id: row.id,
      content: row.content,
      createdAt: row.created_at,
      author: {
        id: row.user_id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
        verified: Boolean(row.verified),
      },
    },
    commentsCount,
  });
});

router.delete('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const inst = db.prepare('SELECT * FROM instants WHERE id = ?').get(req.params.id);
  if (!inst) return res.status(404).json({ error: 'Instant not found' });
  if (Number(inst.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Only the creator can delete this Instant' });
  }
  db.prepare('DELETE FROM instants WHERE id = ?').run(inst.id);
  return res.json({ ok: true });
});

export default router;
