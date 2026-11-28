import express from 'express';
import { getDb } from '../db.js';
import { optionalAuth, requireAuth, sanitizeUser } from '../auth.js';
import { canViewPost } from '../queries.js';
import { logActivity } from '../activity.js';
import { broadcastEvent } from '../events.js';

const router = express.Router();

function parseStickers(raw) {
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getPollResults(db, storyId, viewerId, stickers) {
  if (!stickers?.poll?.question || !Array.isArray(stickers.poll.options)) return null;
  const rows = db
    .prepare('SELECT option_index, COUNT(*) AS cnt FROM story_poll_votes WHERE story_id = ? GROUP BY option_index')
    .all(storyId);
  const counts = [0, 0];
  for (const r of rows) {
    if (r.option_index === 0 || r.option_index === 1) counts[r.option_index] = r.cnt;
  }
  const myRow = viewerId
    ? db.prepare('SELECT option_index FROM story_poll_votes WHERE story_id = ? AND user_id = ?').get(storyId, viewerId)
    : null;
  return {
    counts,
    total: counts[0] + counts[1],
    myVote: myRow ? myRow.option_index : null,
  };
}

router.get('/', optionalAuth, (req, res) => {
  const db = getDb();
  const viewerId = req.user?.id || null;

  const rows = db.prepare(`
    SELECT s.* FROM stories s
    WHERE s.expires_at > datetime('now')
    ORDER BY s.created_at ASC, s.id ASC
  `).all();

  const userMap = new Map();
  const grouped = new Map();

  for (const s of rows) {
    let author = userMap.get(s.user_id);
    if (!author) {
      author = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
      if (author) userMap.set(s.user_id, author);
    }
    if (!author || !canViewPost(viewerId, s, author)) continue;

    const viewedByMe = viewerId
      ? Boolean(db.prepare('SELECT 1 FROM story_views WHERE story_id = ? AND viewer_id = ?').get(s.id, viewerId))
      : false;
    const viewsCount = db.prepare('SELECT COUNT(*) AS c FROM story_views WHERE story_id = ?').get(s.id).c;
    const reactionsCount = db.prepare('SELECT COUNT(*) AS c FROM story_reactions WHERE story_id = ?').get(s.id).c;

    const stickers = parseStickers(s.stickers_json);
    const pollResults = getPollResults(db, s.id, viewerId, stickers);

    const formatted = {
      id: s.id,
      mediaUrl: s.media_url || '',
      mediaType: s.media_type || 'image',
      durationSec: Math.min(60, Math.max(15, Number(s.duration_sec) || 15)),
      bgGradient: s.bg_gradient,
      textOverlay: s.text_overlay || '',
      caption: s.caption || '',
      stickers,
      pollResults,
      music: (() => {
        try {
          return s.music_json ? JSON.parse(s.music_json) : null;
        } catch {
          return null;
        }
      })(),
      visibility: s.visibility,
      expiresAt: s.expires_at,
      createdAt: s.created_at,
      viewedByMe,
      viewsCount,
      reactionsCount,
    };

    if (!grouped.has(s.user_id)) {
      grouped.set(s.user_id, {
        author: sanitizeUser(author),
        stories: [],
        hasUnviewed: false,
        hasCloseFriends: false,
      });
    }
    const bucket = grouped.get(s.user_id);
    bucket.stories.push(formatted);
    if (!viewedByMe) bucket.hasUnviewed = true;
    if (s.visibility === 'close_friends') bucket.hasCloseFriends = true;
  }

  // Put current user's stories first, then unviewed stories first
  const groups = Array.from(grouped.values()).sort((a, b) => {
    if (viewerId && a.author.id === viewerId) return -1;
    if (viewerId && b.author.id === viewerId) return 1;
    if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
    return b.stories[b.stories.length - 1].id - a.stories[a.stories.length - 1].id;
  });

  return res.json({ groups });
});

router.post('/', requireAuth, (req, res) => {
  const {
    mediaUrl = '',
    mediaType = 'image',
    durationSec = null,
    bgGradient = '',
    textOverlay = '',
    caption = '',
    music = null,
    stickers = {},
    visibility = 'public',
  } = req.body || {};
  const hasPoll = Boolean(stickers?.poll?.question && Array.isArray(stickers?.poll?.options) && stickers.poll.options.length >= 2);
  if (!mediaUrl && !String(textOverlay).trim() && !hasPoll) {
    return res.status(400).json({ error: 'Story needs an image, video, text overlay, or sticker' });
  }

  const db = getDb();
  const vis = ['followers', 'close_friends'].includes(visibility) ? visibility : 'public';
  const grad = bgGradient || 'linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%)';
  const safeMediaType = ['image', 'video'].includes(mediaType) ? mediaType : 'image';

  const safeStickers = {
    textStyle: ['classic', 'modern', 'neon', 'typewriter'].includes(stickers?.textStyle) ? stickers.textStyle : 'classic',
    textColor: String(stickers?.textColor || '#ffffff').slice(0, 20),
    location: String(stickers?.location || '').trim().slice(0, 50),
    mention: String(stickers?.mention || '').trim().replace(/^@/, '').slice(0, 30),
    link: String(stickers?.link || '').trim().slice(0, 160),
    poll: hasPoll
      ? {
          question: String(stickers.poll.question).trim().slice(0, 80),
          options: [
            String(stickers.poll.options[0] || 'Yes').trim().slice(0, 32),
            String(stickers.poll.options[1] || 'No').trim().slice(0, 32),
          ],
        }
      : null,
  };

  // Compute Story playback duration: min 15s (or 30s with music/video), max 60s depending on content
  let computedDuration = 15;
  if (durationSec !== null && durationSec !== undefined) {
    computedDuration = Number(durationSec);
  } else if (music?.clipDurationSec) {
    computedDuration = Math.max(15, Number(music.clipDurationSec));
  } else if (music) {
    computedDuration = 30;
  } else if (safeMediaType === 'video') {
    computedDuration = 30;
  } else if (String(textOverlay).length > 80 || String(caption).length > 80) {
    computedDuration = 25;
  }
  computedDuration = Math.min(60, Math.max(15, Math.round(computedDuration)));

  const inserted = db.prepare(`
    INSERT INTO stories (user_id, media_url, media_type, duration_sec, bg_gradient, text_overlay, caption, music_json, stickers_json, visibility, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'))
  `).run(
    req.user.id,
    String(mediaUrl).trim(),
    safeMediaType,
    computedDuration,
    grad,
    String(textOverlay).trim().slice(0, 220),
    String(caption).trim().slice(0, 240),
    music ? JSON.stringify(music) : '',
    JSON.stringify(safeStickers),
    vis
  );

  const s = db.prepare('SELECT * FROM stories WHERE id = ?').get(inserted.lastInsertRowid);
  logActivity(req.user.id, 'media', 'Shared a 24h Story', s.text_overlay || s.caption || 'Story', s.id);
  broadcastEvent('story_created', { userId: req.user.id, storyId: s.id });

  return res.status(201).json({
    story: {
      id: s.id,
      mediaUrl: s.media_url,
      mediaType: s.media_type,
      durationSec: s.duration_sec,
      bgGradient: s.bg_gradient,
      textOverlay: s.text_overlay,
      caption: s.caption,
      stickers: safeStickers,
      pollResults: safeStickers.poll ? { counts: [0, 0], total: 0, myVote: null } : null,
      music: music || null,
      visibility: s.visibility,
      expiresAt: s.expires_at,
      createdAt: s.created_at,
      viewedByMe: true,
      viewsCount: 0,
      reactionsCount: 0,
    },
  });
});

router.post('/:id/view', requireAuth, (req, res) => {
  const db = getDb();
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  if (Number(story.user_id) !== Number(req.user.id)) {
    db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)').run(story.id, req.user.id);
  }
  const viewsCount = db.prepare('SELECT COUNT(*) AS c FROM story_views WHERE story_id = ?').get(story.id).c;
  return res.json({ ok: true, viewsCount });
});

router.post('/:id/react', requireAuth, (req, res) => {
  const db = getDb();
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const emoji = String(req.body?.emoji || '❤️').slice(0, 8);
  db.prepare('INSERT INTO story_reactions (story_id, user_id, emoji) VALUES (?, ?, ?)').run(
    story.id,
    req.user.id,
    emoji
  );

  if (Number(story.user_id) !== Number(req.user.id)) {
    db.prepare(
      'INSERT INTO notifications (recipient_id, actor_id, type, message) VALUES (?, ?, ?, ?)'
    ).run(story.user_id, req.user.id, 'like', `reacted ${emoji} to your story`);
    broadcastEvent('notification', { type: 'story_reaction' }, story.user_id);
  }
  logActivity(req.user.id, 'interaction', `Reacted ${emoji} to a story`, story.caption || '', story.id);
  const reactionsCount = db.prepare('SELECT COUNT(*) AS c FROM story_reactions WHERE story_id = ?').get(story.id).c;
  return res.json({ ok: true, reactionsCount });
});

router.post('/:id/poll-vote', requireAuth, (req, res) => {
  const db = getDb();
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const stickers = parseStickers(story.stickers_json);
  if (!stickers?.poll?.question) {
    return res.status(400).json({ error: 'This story does not have a poll' });
  }

  const optionIndex = Number(req.body?.optionIndex);
  if (optionIndex !== 0 && optionIndex !== 1) {
    return res.status(400).json({ error: 'Invalid poll option' });
  }

  db.prepare(`
    INSERT INTO story_poll_votes (story_id, user_id, option_index)
    VALUES (?, ?, ?)
    ON CONFLICT(story_id, user_id) DO UPDATE SET option_index = excluded.option_index
  `).run(story.id, req.user.id, optionIndex);

  const pollResults = getPollResults(db, story.id, req.user.id, stickers);
  return res.json({ ok: true, pollResults });
});

router.get('/:id/viewers', requireAuth, (req, res) => {
  const db = getDb();
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (Number(story.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Only the story owner can inspect viewers' });
  }

  const viewers = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_url, v.viewed_at,
      (SELECT r.emoji FROM story_reactions r WHERE r.story_id = ? AND r.user_id = u.id ORDER BY r.id DESC LIMIT 1) AS reaction
    FROM story_views v
    JOIN users u ON u.id = v.viewer_id
    WHERE v.story_id = ?
    ORDER BY v.viewed_at DESC
  `).all(story.id, story.id);

  return res.json({
    viewers: viewers.map((v) => ({
      id: v.id,
      username: v.username,
      displayName: v.display_name,
      avatarUrl: v.avatar_url,
      viewedAt: v.viewed_at,
      reaction: v.reaction || '',
    })),
  });
});

router.delete('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (Number(story.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Only the owner can delete this story' });
  }
  db.prepare('DELETE FROM stories WHERE id = ?').run(story.id);
  return res.json({ ok: true });
});

export default router;
