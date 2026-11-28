import express from 'express';
import { getDb } from '../db.js';
import { optionalAuth, requireAuth, sanitizeUser } from '../auth.js';
import { canViewUserPosts, enrichPosts, getCommentsForPost, getTrendingHashtags } from '../queries.js';
import { extractHashtags, extractMentions } from '../seed.js';
import { broadcastEvent } from '../events.js';
import { answerMention } from '../gemini.js';
import { logActivity } from '../activity.js';

const router = express.Router();

router.get('/trending', optionalAuth, (req, res) => {
  const db = getDb();
  const hashtags = getTrendingHashtags(8);
  const viewerId = req.user?.id || 0;

  const users = db.prepare(`
    SELECT u.*,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id AND f.status = 'accepted') AS followers_count
    FROM users u
    WHERE u.id != ? AND u.username != 'gemini'
      AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
      AND u.id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
    ORDER BY followers_count DESC, u.id ASC
    LIMIT 6
  `).all(viewerId, viewerId, viewerId);

  const suggestedUsers = users.map((u) => {
    let followStatus = 'none';
    if (viewerId) {
      const f = db.prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, u.id);
      if (f) followStatus = f.status;
    }
    return {
      ...sanitizeUser(u),
      followersCount: u.followers_count,
      followStatus,
    };
  });

  return res.json({ hashtags, suggestedUsers });
});

router.get('/', optionalAuth, (req, res) => {
  const db = getDb();
  const viewerId = req.user?.id || null;
  const { feed = 'for_you', tag = '', q = '', username = '', bookmarked = '', liked = '', limit = 30, offset = 0 } = req.query;

  let rows = [];
  const cleanTag = String(tag).trim().toLowerCase().replace(/^#/, '');
  const cleanQuery = String(q).trim().toLowerCase();
  const cleanUsername = String(username).trim().toLowerCase().replace(/^@/, '');

  if (bookmarked === 'true') {
    if (!viewerId) return res.status(401).json({ error: 'Sign in to view bookmarks' });
    rows = db.prepare(`
      SELECT p.* FROM posts p
      JOIN bookmarks b ON b.post_id = p.id
      WHERE b.user_id = ?
      ORDER BY b.created_at DESC
    `).all(viewerId);
  } else if (liked === 'true' && cleanUsername) {
    const target = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
    if (!target) return res.json({ posts: [] });
    rows = db.prepare(`
      SELECT p.* FROM posts p
      JOIN likes l ON l.post_id = p.id
      WHERE l.user_id = ?
      ORDER BY l.created_at DESC
    `).all(target.id);
  } else if (cleanUsername) {
    const target = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUsername);
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (!canViewUserPosts(viewerId, target)) {
      return res.json({ posts: [], privateRestricted: true });
    }
    rows = db.prepare('SELECT * FROM posts WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(target.id);
  } else if (cleanTag) {
    rows = db.prepare(`
      SELECT p.* FROM posts p
      JOIN hashtags h ON h.post_id = p.id
      WHERE h.tag = ?
      ORDER BY p.created_at DESC, p.id DESC
    `).all(cleanTag);
  } else if (cleanQuery) {
    rows = db.prepare(`
      SELECT p.* FROM posts p
      JOIN users u ON u.id = p.user_id
      WHERE LOWER(p.content) LIKE ? OR LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ?
      ORDER BY p.created_at DESC, p.id DESC
    `).all(`%${cleanQuery}%`, `%${cleanQuery}%`, `%${cleanQuery}%`);
  } else if (feed === 'following') {
    if (!viewerId) return res.json({ posts: [] });
    rows = db.prepare(`
      SELECT p.* FROM posts p
      WHERE p.user_id = ?
         OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ? AND status = 'accepted')
      ORDER BY p.created_at DESC, p.id DESC
    `).all(viewerId, viewerId);
  } else {
    rows = db.prepare('SELECT * FROM posts ORDER BY created_at DESC, id DESC LIMIT 120').all();
  }

  let enriched = enrichPosts(rows, viewerId);

  if (feed === 'for_you' && !cleanTag && !cleanQuery && !cleanUsername && bookmarked !== 'true') {
    enriched.sort((a, b) => b.algorithmScore - a.algorithmScore || b.id - a.id);
  }

  const start = Math.max(0, Number(offset) || 0);
  const count = Math.min(50, Math.max(1, Number(limit) || 30));
  return res.json({
    posts: enriched.slice(start, start + count),
    total: enriched.length,
  });
});

router.get('/:id', optionalAuth, (req, res) => {
  const db = getDb();
  const postRow = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!postRow) return res.status(404).json({ error: 'Post not found' });

  const enriched = enrichPosts([postRow], req.user?.id || null);
  if (!enriched.length) return res.status(403).json({ error: 'This post is private' });

  const comments = getCommentsForPost(postRow.id);
  return res.json({ post: enriched[0], comments });
});

router.post('/', requireAuth, (req, res) => {
  const db = getDb();
  const { content, mediaUrl = '', mediaAlt = '', music = null, visibility = 'public', repostOfId = null, geminiGenerated = false } = req.body || {};

  const cleanContent = String(content || '').trim();
  if (!cleanContent && !repostOfId && !mediaUrl && !music) {
    return res.status(400).json({ error: 'Post content, media, or music is required' });
  }
  if (cleanContent.length > 1000) {
    return res.status(400).json({ error: 'Post cannot exceed 1000 characters' });
  }

  const vis = visibility === 'followers' ? 'followers' : 'public';
  const result = db.prepare(`
    INSERT INTO posts (user_id, content, media_url, media_alt, music_json, visibility, repost_of_id, gemini_generated)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    cleanContent,
    String(mediaUrl || '').trim(),
    String(mediaAlt || '').trim().slice(0, 300),
    music ? JSON.stringify(music) : '',
    vis,
    repostOfId ? Number(repostOfId) : null,
    geminiGenerated ? 1 : 0
  );

  const postId = Number(result.lastInsertRowid);
  const tags = extractHashtags(cleanContent);
  const insertTag = db.prepare('INSERT OR IGNORE INTO hashtags (tag, post_id) VALUES (?, ?)');
  for (const tag of tags) {
    insertTag.run(tag, postId);
  }

  // Notify mentioned users
  const mentions = extractMentions(cleanContent);
  for (const handle of mentions) {
    if (handle === req.user.username || handle === 'gemini') continue;
    const target = db.prepare('SELECT id FROM users WHERE username = ?').get(handle);
    if (target) {
      db.prepare(
        'INSERT INTO notifications (recipient_id, actor_id, type, post_id, message) VALUES (?, ?, ?, ?, ?)'
      ).run(target.id, req.user.id, 'mention', postId, `mentioned you in a post`);
      broadcastEvent('notification', { type: 'mention', postId }, target.id);
    }
  }

  const createdRow = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
  const [post] = enrichPosts([createdRow], req.user.id);
  logActivity(req.user.id, 'interaction', 'Published a post', cleanContent.slice(0, 80) || 'Media post', postId);
  if (vis === 'public') {
    broadcastEvent('new_post', { post });
  }
  return res.status(201).json({ post });
});

router.delete('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (Number(post.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Only the author can delete this post' });
  }
  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
  broadcastEvent('post_deleted', { postId: post.id });
  return res.json({ ok: true, postId: post.id });
});

router.post('/:id/like', requireAuth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const existing = db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?').get(req.user.id, post.id);
  let liked = false;
  if (existing) {
    db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, post.id);
  } else {
    db.prepare('INSERT INTO likes (user_id, post_id) VALUES (?, ?)').run(req.user.id, post.id);
    liked = true;
    logActivity(req.user.id, 'interaction', 'Liked a post', post.content.slice(0, 80), post.id);
    if (post.user_id !== req.user.id) {
      db.prepare(
        'INSERT INTO notifications (recipient_id, actor_id, type, post_id, message) VALUES (?, ?, ?, ?, ?)'
      ).run(post.user_id, req.user.id, 'like', post.id, 'liked your post');
      broadcastEvent('notification', { type: 'like', postId: post.id }, post.user_id);
    }
  }

  const likesCount = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE post_id = ?').get(post.id).c;
  broadcastEvent('post_updated', { postId: post.id, likesCount });
  return res.json({ liked, likesCount });
});

router.post('/:id/bookmark', requireAuth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const existing = db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?').get(req.user.id, post.id);
  let bookmarked = false;
  if (existing) {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?').run(req.user.id, post.id);
  } else {
    db.prepare('INSERT INTO bookmarks (user_id, post_id) VALUES (?, ?)').run(req.user.id, post.id);
    bookmarked = true;
    logActivity(req.user.id, 'interaction', 'Bookmarked a post', post.content.slice(0, 80), post.id);
  }

  const bookmarksCount = db.prepare('SELECT COUNT(*) AS c FROM bookmarks WHERE post_id = ?').get(post.id).c;
  return res.json({ bookmarked, bookmarksCount });
});

router.post('/:id/repost', requireAuth, (req, res) => {
  const db = getDb();
  const original = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!original) return res.status(404).json({ error: 'Post not found' });

  const existing = db.prepare('SELECT id FROM posts WHERE user_id = ? AND repost_of_id = ?').get(req.user.id, original.id);
  let reposted = false;
  let repostPost = null;

  if (existing) {
    db.prepare('DELETE FROM posts WHERE id = ?').run(existing.id);
  } else {
    const resInsert = db.prepare(
      'INSERT INTO posts (user_id, content, visibility, repost_of_id) VALUES (?, ?, ?, ?)'
    ).run(req.user.id, req.body?.quote || '', 'public', original.id);
    reposted = true;
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(resInsert.lastInsertRowid);
    [repostPost] = enrichPosts([row], req.user.id);

    if (original.user_id !== req.user.id) {
      db.prepare(
        'INSERT INTO notifications (recipient_id, actor_id, type, post_id, message) VALUES (?, ?, ?, ?, ?)'
      ).run(original.user_id, req.user.id, 'repost', original.id, 'reposted your post');
      broadcastEvent('notification', { type: 'repost', postId: original.id }, original.user_id);
    }
  }

  const repostsCount = db.prepare('SELECT COUNT(*) AS c FROM posts WHERE repost_of_id = ?').get(original.id).c;
  return res.json({ reposted, repostsCount, repostPost });
});

router.get('/:id/comments', optionalAuth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  return res.json({ comments: getCommentsForPost(post.id) });
});

router.post('/:id/comments', requireAuth, async (req, res) => {
  const db = getDb();
  const postRow = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!postRow) return res.status(404).json({ error: 'Post not found' });

  const authorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(postRow.user_id);
  if (authorRow?.allow_comments === 'followers' && authorRow.id !== req.user.id) {
    const follows = db.prepare(
      "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'"
    ).get(req.user.id, authorRow.id);
    if (!follows) {
      return res.status(403).json({ error: 'Only approved followers can comment on this user’s posts' });
    }
  }

  const cleanContent = String(req.body?.content || '').trim();
  if (!cleanContent) return res.status(400).json({ error: 'Comment content is required' });

  const insert = db.prepare('INSERT INTO comments (post_id, user_id, content, is_ai) VALUES (?, ?, ?, 0)')
    .run(postRow.id, req.user.id, cleanContent.slice(0, 500));

  if (postRow.user_id !== req.user.id) {
    db.prepare(
      'INSERT INTO notifications (recipient_id, actor_id, type, post_id, message) VALUES (?, ?, ?, ?, ?)'
    ).run(postRow.user_id, req.user.id, 'comment', postRow.id, `commented: "${cleanContent.slice(0, 60)}"`);
    broadcastEvent('notification', { type: 'comment', postId: postRow.id }, postRow.user_id);
  }

  let aiReplyComment = null;
  if (cleanContent.toLowerCase().includes('@gemini')) {
    const [enrichedPost] = enrichPosts([postRow], req.user.id);
    const allComments = getCommentsForPost(postRow.id);
    const apiKey = req.headers['x-gemini-key'] || '';
    const aiResult = await answerMention({
      post: enrichedPost,
      comments: allComments,
      question: cleanContent,
      apiKey: typeof apiKey === 'string' ? apiKey : '',
    });
    const geminiUser = db.prepare("SELECT id FROM users WHERE username = 'gemini'").get();
    if (geminiUser && aiResult?.reply) {
      const aiInsert = db.prepare('INSERT INTO comments (post_id, user_id, content, is_ai) VALUES (?, ?, ?, 1)')
        .run(postRow.id, geminiUser.id, aiResult.reply);
      db.prepare(
        'INSERT INTO notifications (recipient_id, actor_id, type, post_id, message) VALUES (?, ?, ?, ?, ?)'
      ).run(req.user.id, geminiUser.id, 'gemini_reply', postRow.id, 'replied to your @gemini mention');
      const allAfter = getCommentsForPost(postRow.id);
      aiReplyComment = allAfter.find((c) => c.id === Number(aiInsert.lastInsertRowid)) || null;
    }
  }

  const comments = getCommentsForPost(postRow.id);
  const newComment = comments.find((c) => c.id === Number(insert.lastInsertRowid));
  broadcastEvent('new_comment', { postId: postRow.id, comment: newComment, aiReplyComment });
  return res.status(201).json({ comment: newComment, aiReplyComment, commentsCount: comments.length });
});

export default router;
