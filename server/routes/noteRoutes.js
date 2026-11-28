import express from 'express';
import { getDb } from '../db.js';
import { optionalAuth, requireAuth, sanitizeUser } from '../auth.js';
import { canViewUserPosts } from '../queries.js';
import { logActivity } from '../activity.js';
import { broadcastEvent } from '../events.js';

const router = express.Router();

function parseMusic(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

router.get('/', optionalAuth, (req, res) => {
  const db = getDb();
  const viewerId = req.user?.id || null;

  const rows = db.prepare(`
    SELECT n.*, u.*
    FROM notes n
    JOIN users u ON u.id = n.user_id
    WHERE n.expires_at > datetime('now')
    ORDER BY n.created_at DESC
  `).all();

  const notes = [];
  for (const r of rows) {
    // r has both note and user fields; fetch clean user row for privacy check
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(r.user_id);
    if (!userRow || !canViewUserPosts(viewerId, userRow)) continue;
    if (r.visibility === 'followers' && viewerId !== r.user_id) {
      if (!viewerId) continue;
      const f = db.prepare(
        "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'"
      ).get(viewerId, r.user_id);
      if (!f) continue;
    }

    const noteRow = db.prepare('SELECT * FROM notes WHERE user_id = ?').get(r.user_id);
    notes.push({
      id: noteRow.id,
      text: noteRow.text,
      music: parseMusic(noteRow.music_json),
      visibility: noteRow.visibility,
      expiresAt: noteRow.expires_at,
      createdAt: noteRow.created_at,
      author: sanitizeUser(userRow),
    });
  }

  // Put current user's note first
  notes.sort((a, b) => {
    if (viewerId && a.author.id === viewerId) return -1;
    if (viewerId && b.author.id === viewerId) return 1;
    return b.id - a.id;
  });

  return res.json({ notes });
});

router.post('/', requireAuth, (req, res) => {
  const { text = '', music = null, visibility = 'public' } = req.body || {};
  const cleanText = String(text || '').trim().slice(0, 60);
  if (!cleanText && !music) {
    return res.status(400).json({ error: 'Note text or music is required' });
  }

  const db = getDb();
  const vis = visibility === 'followers' ? 'followers' : 'public';
  const musicJson = music ? JSON.stringify(music) : '';

  db.prepare(`
    INSERT INTO notes (user_id, text, music_json, visibility, expires_at, created_at)
    VALUES (?, ?, ?, ?, datetime('now', '+24 hours'), datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      text = excluded.text,
      music_json = excluded.music_json,
      visibility = excluded.visibility,
      expires_at = datetime('now', '+24 hours'),
      created_at = datetime('now')
  `).run(req.user.id, cleanText, musicJson, vis);

  const noteRow = db.prepare('SELECT * FROM notes WHERE user_id = ?').get(req.user.id);
  logActivity(
    req.user.id,
    'interaction',
    'Shared an Instagram-style Note',
    music ? `${cleanText || 'Music note'} ♫ ${music.title}` : cleanText,
    noteRow.id
  );
  broadcastEvent('note_updated', { userId: req.user.id });

  return res.status(201).json({
    note: {
      id: noteRow.id,
      text: noteRow.text,
      music: parseMusic(noteRow.music_json),
      visibility: noteRow.visibility,
      expiresAt: noteRow.expires_at,
      createdAt: noteRow.created_at,
      author: req.user,
    },
  });
});

router.delete('/', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM notes WHERE user_id = ?').run(req.user.id);
  broadcastEvent('note_updated', { userId: req.user.id });
  return res.json({ ok: true });
});

export default router;
