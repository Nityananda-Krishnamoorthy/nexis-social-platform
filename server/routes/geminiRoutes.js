import express from 'express';
import path from 'node:path';
import { getDb } from '../db.js';
import { optionalAuth, requireAuth } from '../auth.js';
import { enrichPosts, getCommentsForPost, getTrendingHashtags, getUserStats } from '../queries.js';
import {
  analyzePost,
  chatStudio,
  composePost,
  generateAltText,
  generateFeedPulse,
  getGeminiStatus,
  suggestHashtags,
} from '../gemini.js';
import { UPLOADS_DIR } from './uploadRoutes.js';

const router = express.Router();

router.get('/status', (_req, res) => {
  return res.json(getGeminiStatus());
});

router.post('/compose', requireAuth, async (req, res) => {
  const { prompt = '', tone = 'insightful', existingDraft = '' } = req.body || {};
  if (!prompt && !existingDraft) {
    return res.status(400).json({ error: 'Provide a prompt or draft to enhance' });
  }
  const result = await composePost({
    prompt,
    tone,
    existingDraft,
  });
  return res.json(result);
});

router.post('/hashtags', requireAuth, async (req, res) => {
  const { content = '' } = req.body || {};
  if (!content.trim()) {
    return res.status(400).json({ error: 'Provide post content to suggest hashtags' });
  }
  const result = await suggestHashtags({
    content,
  });
  return res.json(result);
});

router.post('/alt-text', requireAuth, async (req, res) => {
  const { mediaUrl = '', mimeType = 'image/png', context = '' } = req.body || {};
  let imagePath = '';
  if (mediaUrl.startsWith('/uploads/')) {
    const filename = path.basename(mediaUrl);
    imagePath = path.join(UPLOADS_DIR, filename);
  }
  const result = await generateAltText({
    imagePath,
    mimeType,
    context,
  });
  return res.json(result);
});

router.post('/analyze-post', optionalAuth, async (req, res) => {
  const db = getDb();
  const { postId } = req.body || {};
  const postRow = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
  if (!postRow) return res.status(404).json({ error: 'Post not found' });

  const enriched = enrichPosts([postRow], req.user?.id || null);
  if (!enriched.length) return res.status(403).json({ error: 'Post is private' });

  const comments = getCommentsForPost(postRow.id);
  const analysis = await analyzePost({
    post: enriched[0],
    comments,
  });
  return res.json(analysis);
});

router.get('/pulse', optionalAuth, async (req, res) => {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM posts WHERE visibility = 'public' ORDER BY created_at DESC LIMIT 20").all();
  const posts = enrichPosts(rows, req.user?.id || null);
  const trendingTags = getTrendingHashtags(6);
  const pulse = await generateFeedPulse({
    posts,
    trendingTags,
  });
  return res.json(pulse);
});

router.post('/chat', requireAuth, async (req, res) => {
  const db = getDb();
  const { messages = [] } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Messages array is required' });
  }
  const rows = db.prepare("SELECT * FROM posts WHERE visibility = 'public' ORDER BY created_at DESC LIMIT 6").all();
  const posts = enrichPosts(rows, req.user.id);
  const feedContext = posts.map((p) => `@${p.author.username}: ${p.content.slice(0, 140)}`).join('\n');
  const userStats = getUserStats(req.user.id);

  const result = await chatStudio({
    messages,
    feedContext,
    userStats,
  });
  return res.json(result);
});

export default router;
