import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createDemoSvgAsset(filename, title, subtitle, bg1, bg2, accent) {
  const uploadsDir = path.join(__dirname, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const filePath = path.join(uploadsDir, filename);
  if (fs.existsSync(filePath)) return `/uploads/${filename}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="75%" cy="25%" r="60%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="675" fill="url(#bg)"/>
  <rect width="1200" height="675" fill="url(#glow)"/>
  <g stroke="rgba(255,255,255,0.07)" stroke-width="1">
    <line x1="0" y1="168" x2="1200" y2="168"/>
    <line x1="0" y1="337" x2="1200" y2="337"/>
    <line x1="0" y1="506" x2="1200" y2="506"/>
    <line x1="300" y1="0" x2="300" y2="675"/>
    <line x1="600" y1="0" x2="600" y2="675"/>
    <line x1="900" y1="0" x2="900" y2="675"/>
  </g>
  <rect x="72" y="72" width="1056" height="531" rx="28" fill="rgba(13,17,25,0.68)" stroke="rgba(255,255,255,0.14)" stroke-width="2"/>
  <circle cx="140" cy="140" r="10" fill="#ef4444"/>
  <circle cx="174" cy="140" r="10" fill="#f59e0b"/>
  <circle cx="208" cy="140" r="10" fill="#10b981"/>
  <rect x="130" y="210" width="220" height="36" rx="18" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-opacity="0.6"/>
  <text x="240" y="234" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" fill="#e0e7ff" text-anchor="middle">NEXIS ARCHITECTURE</text>
  <text x="130" y="330" font-family="system-ui, -apple-system, sans-serif" font-size="52" font-weight="800" fill="#ffffff">${title}</text>
  <text x="130" y="395" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="500" fill="#94a3b8">${subtitle}</text>
  <rect x="130" y="460" width="940" height="84" rx="16" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.08)"/>
  <text x="165" y="510" font-family="monospace" font-size="20" fill="${accent}">JWT Refresh Rotation  •  Algorithmic Feed  •  Gemini 2.5 Flash</text>
</svg>`;
  fs.writeFileSync(filePath, svg, 'utf8');
  return `/uploads/${filename}`;
}

export function extractHashtags(text) {
  const matches = text.match(/#[a-zA-Z0-9_]{2,40}/g) || [];
  return [...new Set(matches.map((tag) => tag.slice(1).toLowerCase()))];
}

export function extractMentions(text) {
  const matches = text.match(/@[a-zA-Z0-9_]{2,30}/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];
}

export function ensureGeminiSystemAccount() {
  const db = getDb();
  const existing = db.prepare("SELECT id FROM users WHERE username = 'gemini'").get();
  if (existing) return existing.id;

  const randomHash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);
  const res = db
    .prepare(`
      INSERT INTO users (username, display_name, email, password_hash, bio, avatar_url, cover_url, location, website, verified, is_private)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      'gemini',
      'Gemini AI',
      'gemini@nexis.app',
      randomHash,
      'Official NEXIS AI Assistant. Mention @gemini in any thread for instant insights, summaries, and technical help.',
      'https://api.dicebear.com/9.x/bottts-neutral/svg?seed=GeminiAI&backgroundColor=4f46e5',
      'linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%)',
      'Google Cloud',
      'https://ai.google.dev',
      1,
      0
    );
  return res.lastInsertRowid;
}

export function seedDatabase() {
  const db = getDb();
  const existingDemo = db.prepare("SELECT id FROM users WHERE username = 'nityananda'").get();
  if (existingDemo) return;

  const demoPasswordHash = bcrypt.hashSync('NexisDemo!2026', 10);

  const mediaArch = createDemoSvgAsset(
    'demo-nexis-arch.svg',
    'NEXIS v2.0 Launch',
    'JWT HTTP-Only Auth • Media Pipeline • Gemini Copilot',
    '#090D16',
    '#1E1B4B',
    '#6366F1'
  );

  const mediaAi = createDemoSvgAsset(
    'demo-gemini-pulse.svg',
    'Gemini AI Studio',
    'Thread TL;DR • Smart Replies • Multimodal Alt-Text',
    '#042F2E',
    '#0F172A',
    '#22D3EE'
  );

  const insertUser = db.prepare(`
    INSERT INTO users (username, display_name, email, password_hash, bio, avatar_url, cover_url, location, website, verified, is_private)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const nityanandaId = insertUser.run(
    'nityananda',
    'Nityananda K',
    'nityananda@nexis.dev',
    demoPasswordHash,
    'Full-Stack Engineer crafting high-performance web apps & GenAI systems. Building NEXIS v2.0 with React, Node, SQLite & Gemini.',
    'https://api.dicebear.com/9.x/notionists/svg?seed=Nityananda&backgroundColor=6366f1',
    'linear-gradient(135deg, #312e81 0%, #0f172a 50%, #0e7490 100%)',
    'Bengaluru, India',
    'https://github.com/Nityananda-Krishnamoorthy',
    1,
    0
  ).lastInsertRowid;

  const mayaId = insertUser.run(
    'maya_ai',
    'Maya Lin',
    'maya@nexis.dev',
    demoPasswordHash,
    'AI Product Architect exploring multimodal interfaces, real-time feed ranking, and human-centered GenAI tools.',
    'https://api.dicebear.com/9.x/notionists/svg?seed=Maya&backgroundColor=22d3ee',
    'linear-gradient(135deg, #0f172a 0%, #164e63 50%, #312e81 100%)',
    'San Francisco, CA',
    'https://nexis.dev/maya',
    1,
    0
  ).lastInsertRowid;

  const arjunId = insertUser.run(
    'arjun_dev',
    'Arjun Rao',
    'arjun@nexis.dev',
    demoPasswordHash,
    'Distributed systems, Node.js internals, & security engineering. Obsessed with zero-latency APIs and clean auth flows.',
    'https://api.dicebear.com/9.x/notionists/svg?seed=Arjun&backgroundColor=10b981',
    'linear-gradient(135deg, #064e3b 0%, #0f172a 100%)',
    'Hyderabad, India',
    'https://arjun.codes',
    1,
    0
  ).lastInsertRowid;

  const elenaId = insertUser.run(
    'elena_design',
    'Elena Vance',
    'elena@nexis.dev',
    demoPasswordHash,
    'Staff Design Technologist. Dark-mode typography, micro-interactions, and thoughtful privacy UX. (Private account demo)',
    'https://api.dicebear.com/9.x/notionists/svg?seed=Elena&backgroundColor=ec4899',
    'linear-gradient(135deg, #831843 0%, #0f172a 100%)',
    'London, UK',
    'https://elenavance.studio',
    0,
    1
  ).lastInsertRowid;

  const geminiBotId = ensureGeminiSystemAccount();

  // Follow relationships
  const insertFollow = db.prepare('INSERT INTO follows (follower_id, following_id, status) VALUES (?, ?, ?)');
  insertFollow.run(nityanandaId, mayaId, 'accepted');
  insertFollow.run(nityanandaId, arjunId, 'accepted');
  insertFollow.run(nityanandaId, elenaId, 'accepted');
  insertFollow.run(mayaId, nityanandaId, 'accepted');
  insertFollow.run(arjunId, nityanandaId, 'accepted');
  insertFollow.run(mayaId, arjunId, 'accepted');
  insertFollow.run(elenaId, nityanandaId, 'accepted');

  // Seed posts with staggered timestamps
  const insertPost = db.prepare(`
    INSERT INTO posts (user_id, content, media_url, media_alt, visibility, gemini_generated, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now', ?))
  `);
  const insertTag = db.prepare('INSERT OR IGNORE INTO hashtags (tag, post_id) VALUES (?, ?)');

  const seedPosts = [
    {
      userId: nityanandaId,
      content: 'Just rebuilt NEXIS v2.0 from the ground up! Featuring custom JWT refresh-token rotation in HTTP-only cookies, algorithmic "For You" ranking, privacy controls, and native Google Gemini AI studio + thread summaries. #nexis #fullstack #gemini #buildinpublic',
      mediaUrl: mediaArch,
      mediaAlt: 'NEXIS v2.0 system architecture banner highlighting JWT Refresh Rotation, Algorithmic Feed, and Gemini 2.5 Flash',
      visibility: 'public',
      geminiGenerated: 0,
      offset: '-35 minutes',
    },
    {
      userId: mayaId,
      content: 'The best AI features in social products do not feel like bolted-on chatbots. One-click thread TL;DR, smart reply sparks, and automatic accessible alt-text generation directly in the composer make the entire network faster and more inclusive. #gemini #ai #uxdesign',
      mediaUrl: mediaAi,
      mediaAlt: 'Gemini AI Studio visualization showing Thread TL;DR, Smart Replies, and Multimodal Alt-Text',
      visibility: 'public',
      geminiGenerated: 1,
      offset: '-2 hours',
    },
    {
      userId: arjunId,
      content: 'Security note for anyone implementing JWT auth in SPAs: never store refresh tokens in localStorage. Use HttpOnly + SameSite cookies paired with hashed token rotation & reuse detection in your database. Zero XSS token theft surface. #security #nodejs #jwt #webdev',
      mediaUrl: '',
      mediaAlt: '',
      visibility: 'public',
      geminiGenerated: 0,
      offset: '-4 hours',
    },
    {
      userId: elenaId,
      content: 'Quiet design tip: if your dark mode uses pure #000000 everywhere, your elevation hierarchy disappears. Use layered obsidian surfaces (#07090E -> #0D1119 -> #131924) with subtle 8% white hairlines. Instant calm. #uidesign #darkmode #tailwindcss',
      mediaUrl: '',
      mediaAlt: '',
      visibility: 'followers',
      geminiGenerated: 0,
      offset: '-6 hours',
    },
    {
      userId: nityanandaId,
      content: 'Tip: You can mention @gemini inside any comment thread on NEXIS to get instant context-aware answers, or open Gemini Studio from the left rail to draft posts and analyze your feed pulse! #gemini #nexis #aiengineering',
      mediaUrl: '',
      mediaAlt: '',
      visibility: 'public',
      geminiGenerated: 0,
      offset: '-9 hours',
    },
    {
      userId: mayaId,
      content: 'Algorithmic feed transparency matters. Ranking by (engagement velocity * affinity) / recency_decay^1.4 keeps fresh voices from smaller accounts competitive instead of letting stale viral posts dominate all week. #algorithms #socialmedia #engineering',
      mediaUrl: '',
      mediaAlt: '',
      visibility: 'public',
      geminiGenerated: 0,
      offset: '-14 hours',
    },
  ];

  const postIds = [];
  for (const p of seedPosts) {
    const res = insertPost.run(
      p.userId,
      p.content,
      p.mediaUrl,
      p.mediaAlt,
      p.visibility,
      p.geminiGenerated,
      p.offset
    );
    const postId = Number(res.lastInsertRowid);
    postIds.push(postId);
    for (const tag of extractHashtags(p.content)) {
      insertTag.run(tag, postId);
    }
  }

  // Likes & bookmarks
  const insertLike = db.prepare('INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?, ?)');
  insertLike.run(mayaId, postIds[0]);
  insertLike.run(arjunId, postIds[0]);
  insertLike.run(elenaId, postIds[0]);
  insertLike.run(nityanandaId, postIds[1]);
  insertLike.run(arjunId, postIds[1]);
  insertLike.run(nityanandaId, postIds[2]);
  insertLike.run(mayaId, postIds[2]);
  insertLike.run(nityanandaId, postIds[3]);

  const insertBookmark = db.prepare('INSERT OR IGNORE INTO bookmarks (user_id, post_id) VALUES (?, ?)');
  insertBookmark.run(nityanandaId, postIds[1]);
  insertBookmark.run(nityanandaId, postIds[2]);

  // Comments
  const insertComment = db.prepare(
    "INSERT INTO comments (post_id, user_id, content, is_ai, created_at) VALUES (?, ?, ?, ?, datetime('now', ?))"
  );
  insertComment.run(postIds[0], mayaId, 'That Gemini Studio + thread summary workflow is super clean. Congrats on shipping v2.0!', 0, '-22 minutes');
  insertComment.run(postIds[0], arjunId, 'Love the HTTP-only cookie refresh rotation setup. Rock-solid architecture.', 0, '-15 minutes');
  insertComment.run(postIds[1], nityanandaId, 'Totally agree—contextual AI inside the composer and thread feels 10x better than a separate floating widget.', 0, '-1 hour');
  insertComment.run(postIds[4], geminiBotId, 'Ready whenever you need me! Mention @gemini on any post to summarize debates, brainstorm ideas, or unpack technical concepts.', 1, '-8 hours');

  // Notifications for Nityananda
  const insertNotif = db.prepare(
    'INSERT INTO notifications (recipient_id, actor_id, type, post_id, message, is_read) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertNotif.run(nityanandaId, mayaId, 'comment', postIds[0], 'commented on your post: "That Gemini Studio + thread summary workflow is super clean..."', 0);
  insertNotif.run(nityanandaId, arjunId, 'like', postIds[0], 'liked your post about NEXIS v2.0', 0);
  insertNotif.run(nityanandaId, elenaId, 'follow', null, 'started following you', 1);
}
