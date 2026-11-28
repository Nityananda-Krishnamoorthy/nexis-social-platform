import { getDb } from './db.js';
import { sanitizeUser } from './auth.js';

export function canViewUserPosts(viewerId, authorRow) {
  if (!authorRow) return false;
  if (viewerId && Number(viewerId) === Number(authorRow.id)) return true;

  const db = getDb();
  if (viewerId) {
    const blocked = db.prepare(
      'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    ).get(viewerId, authorRow.id, authorRow.id, viewerId);
    if (blocked) return false;
  }

  if (!authorRow.is_private) return true;
  if (!viewerId) return false;
  const follow = db.prepare(
    "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'"
  ).get(viewerId, authorRow.id);
  return Boolean(follow);
}

export function canViewPost(viewerId, postRow, authorRow) {
  if (!postRow || !authorRow) return false;
  if (viewerId && Number(viewerId) === Number(authorRow.id)) return true;
  if (!canViewUserPosts(viewerId, authorRow)) return false;

  if (postRow.visibility === 'followers') {
    if (!viewerId) return false;
    const db = getDb();
    const follow = db.prepare(
      "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'"
    ).get(viewerId, authorRow.id);
    return Boolean(follow);
  }
  return true;
}

export function enrichPosts(postRows, viewerId = null) {
  const db = getDb();
  if (!postRows.length) return [];

  const userIds = [...new Set(postRows.map((p) => p.user_id))];
  const userMap = new Map();
  for (const uid of userIds) {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    if (row) userMap.set(uid, row);
  }

  const visibleRows = postRows.filter((post) => canViewPost(viewerId, post, userMap.get(post.user_id)));

  const followingSet = new Set();
  if (viewerId) {
    const fRows = db.prepare("SELECT following_id FROM follows WHERE follower_id = ? AND status = 'accepted'").all(viewerId);
    for (const f of fRows) followingSet.add(f.following_id);
  }

  return visibleRows.map((post) => {
    const authorRow = userMap.get(post.user_id);
    const likesCount = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE post_id = ?').get(post.id).c;
    const bookmarksCount = db.prepare('SELECT COUNT(*) AS c FROM bookmarks WHERE post_id = ?').get(post.id).c;
    const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM comments WHERE post_id = ?').get(post.id).c;
    const repostsCount = db.prepare('SELECT COUNT(*) AS c FROM posts WHERE repost_of_id = ?').get(post.id).c;
    const hashtags = db.prepare('SELECT tag FROM hashtags WHERE post_id = ?').all(post.id).map((r) => r.tag);

    let likedByMe = false;
    let bookmarkedByMe = false;
    let repostedByMe = false;
    if (viewerId) {
      likedByMe = Boolean(db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?').get(viewerId, post.id));
      bookmarkedByMe = Boolean(db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?').get(viewerId, post.id));
      repostedByMe = Boolean(db.prepare('SELECT 1 FROM posts WHERE user_id = ? AND repost_of_id = ?').get(viewerId, post.id));
    }

    let repostOf = null;
    if (post.repost_of_id) {
      const orig = db.prepare('SELECT * FROM posts WHERE id = ?').get(post.repost_of_id);
      if (orig) {
        const origAuthor = db.prepare('SELECT * FROM users WHERE id = ?').get(orig.user_id);
        if (origAuthor && canViewPost(viewerId, orig, origAuthor)) {
          repostOf = {
            id: orig.id,
            content: orig.content,
            mediaUrl: orig.media_url,
            mediaAlt: orig.media_alt,
            createdAt: orig.created_at,
            author: sanitizeUser(origAuthor),
          };
        }
      }
    }

    // Algorithmic relevance score
    const ageHours = Math.max(0.25, (Date.now() - new Date(post.created_at + 'Z').getTime()) / (1000 * 60 * 60));
    const engagement = likesCount * 2 + commentsCount * 3 + repostsCount * 2.5 + bookmarksCount * 1.5 + 1;
    const affinityBoost = viewerId === post.user_id ? 1.25 : followingSet.has(post.user_id) ? 1.55 : 1.0;
    const algorithmScore = Number(((engagement * affinityBoost) / Math.pow(ageHours + 2, 1.35)).toFixed(3));

    return {
      id: post.id,
      content: post.content,
      mediaUrl: post.media_url || '',
      mediaAlt: post.media_alt || '',
      music: (() => {
        try {
          return post.music_json ? JSON.parse(post.music_json) : null;
        } catch {
          return null;
        }
      })(),
      visibility: post.visibility,
      geminiGenerated: Boolean(post.gemini_generated),
      repostOfId: post.repost_of_id,
      repostOf,
      createdAt: post.created_at,
      updatedAt: post.updated_at,
      author: sanitizeUser(authorRow),
      hashtags,
      likesCount,
      bookmarksCount,
      commentsCount,
      repostsCount,
      likedByMe,
      bookmarkedByMe,
      repostedByMe,
      algorithmScore,
    };
  });
}

export function getCommentsForPost(postId) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.*, u.username, u.display_name, u.avatar_url, u.verified
    FROM comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ?
    ORDER BY c.created_at ASC, c.id ASC
  `).all(postId);

  return rows.map((r) => ({
    id: r.id,
    postId: r.post_id,
    content: r.content,
    isAi: Boolean(r.is_ai),
    createdAt: r.created_at,
    author: {
      id: r.user_id,
      username: r.username,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      verified: Boolean(r.verified),
    },
  }));
}

export function getTrendingHashtags(limit = 8) {
  const db = getDb();
  return db.prepare(`
    SELECT h.tag, COUNT(*) AS count
    FROM hashtags h
    JOIN posts p ON p.id = h.post_id
    WHERE p.visibility = 'public'
    GROUP BY h.tag
    ORDER BY count DESC, h.tag ASC
    LIMIT ?
  `).all(limit);
}

export function getUserStats(userId) {
  const db = getDb();
  const postsCount = db.prepare('SELECT COUNT(*) AS c FROM posts WHERE user_id = ?').get(userId).c;
  const followersCount = db.prepare("SELECT COUNT(*) AS c FROM follows WHERE following_id = ? AND status = 'accepted'").get(userId).c;
  const followingCount = db.prepare("SELECT COUNT(*) AS c FROM follows WHERE follower_id = ? AND status = 'accepted'").get(userId).c;
  const likesReceived = db.prepare(
    'SELECT COUNT(*) AS c FROM likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = ?'
  ).get(userId).c;
  return { postsCount, followersCount, followingCount, likesReceived };
}
