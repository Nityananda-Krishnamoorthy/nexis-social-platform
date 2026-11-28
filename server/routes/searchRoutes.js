import express from 'express';
import { getDb } from '../db.js';
import { optionalAuth, sanitizeUser } from '../auth.js';
import { canViewUserPosts, enrichPosts } from '../queries.js';
import { getBuiltInTracks } from '../musicLibrary.js';

const router = express.Router();

/**
 * Unified Instagram-style search across accounts, tags, reels (instants), audio, and posts.
 */
router.get('/', optionalAuth, (req, res) => {
  const db = getDb();
  const viewerId = req.user?.id || null;
  const rawQuery = String(req.query.q || '').trim();
  const q = rawQuery.toLowerCase();
  const cleanHandle = q.replace(/^@/, '');
  const cleanTag = q.replace(/^#/, '');

  if (!q) {
    return res.json({
      query: '',
      accounts: [],
      tags: [],
      reels: [],
      audio: [],
      posts: [],
    });
  }

  // 1. Accounts
  const userRows = db
    .prepare(
      `
      SELECT u.*,
        (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id AND f.status = 'accepted') AS followers_count
      FROM users u
      WHERE LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ? OR LOWER(u.bio) LIKE ?
      ORDER BY
        CASE WHEN LOWER(u.username) = ? THEN 0
             WHEN LOWER(u.username) LIKE ? THEN 1
             WHEN LOWER(u.display_name) LIKE ? THEN 2
             ELSE 3 END,
        followers_count DESC
      LIMIT 20
    `
    )
    .all(`%${cleanHandle}%`, `%${cleanHandle}%`, `%${q}%`, cleanHandle, `${cleanHandle}%`, `${cleanHandle}%`);

  const accounts = userRows
    .filter((u) => {
      if (!viewerId) return true;
      const blk = db
        .prepare(
          'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
        )
        .get(viewerId, u.id, u.id, viewerId);
      return !blk;
    })
    .map((u) => {
      let followStatus = 'none';
      if (viewerId && Number(viewerId) !== Number(u.id)) {
        const f = db
          .prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?')
          .get(viewerId, u.id);
        if (f) followStatus = f.status;
      }
      return {
        ...sanitizeUser(u),
        followersCount: u.followers_count || 0,
        followStatus,
      };
    });

  // 2. Hashtags
  const tags = db
    .prepare(
      `
      SELECT LOWER(tag) AS tag, COUNT(*) AS count
      FROM hashtags
      WHERE LOWER(tag) LIKE ?
      GROUP BY LOWER(tag)
      ORDER BY
        CASE WHEN LOWER(tag) = ? THEN 0
             WHEN LOWER(tag) LIKE ? THEN 1
             ELSE 2 END,
        count DESC
      LIMIT 15
    `
    )
    .all(`%${cleanTag}%`, cleanTag, `${cleanTag}%`);

  // 3. Reels / Instants
  const instantRows = db
    .prepare(
      `
      SELECT i.*
      FROM instants i
      JOIN users u ON u.id = i.user_id
      WHERE LOWER(i.title) LIKE ? OR LOWER(i.caption) LIKE ? OR LOWER(i.audio_tag) LIKE ?
         OR LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ?
      ORDER BY i.created_at DESC, i.id DESC
      LIMIT 24
    `
    )
    .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${cleanHandle}%`, `%${cleanHandle}%`);

  const reels = instantRows
    .map((r) => {
      const author = db.prepare('SELECT * FROM users WHERE id = ?').get(r.user_id);
      if (!author || !canViewUserPosts(viewerId, author)) return null;
      const likesCount = db.prepare('SELECT COUNT(*) AS c FROM instant_likes WHERE instant_id = ?').get(r.id).c;
      const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM instant_comments WHERE instant_id = ?').get(r.id).c;
      return {
        id: r.id,
        title: r.title,
        caption: r.caption,
        mediaUrl: r.media_url,
        mediaType: r.media_type,
        bgGradient: r.bg_gradient,
        audioTag: r.audio_tag,
        durationSec: r.duration_sec,
        createdAt: r.created_at,
        author: sanitizeUser(author),
        likesCount,
        commentsCount,
      };
    })
    .filter(Boolean);

  // 4. Audio tracks (built-in library)
  const audio = getBuiltInTracks().filter(
    (t) =>
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q) ||
      t.genre.toLowerCase().includes(q)
  );

  // 5. Posts
  const postRows = db
    .prepare(
      `
      SELECT DISTINCT p.*
      FROM posts p
      JOIN users u ON u.id = p.user_id
      LEFT JOIN hashtags h ON h.post_id = p.id
      WHERE LOWER(p.content) LIKE ?
         OR LOWER(u.username) LIKE ?
         OR LOWER(u.display_name) LIKE ?
         OR LOWER(h.tag) LIKE ?
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT 36
    `
    )
    .all(`%${q}%`, `%${cleanHandle}%`, `%${cleanHandle}%`, `%${cleanTag}%`);

  const posts = enrichPosts(postRows, viewerId);

  return res.json({
    query: rawQuery,
    accounts,
    tags,
    reels,
    audio,
    posts,
  });
});

export default router;
