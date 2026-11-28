import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

import { initDatabase } from './db.js';
import { ensureGeminiSystemAccount, seedDatabase } from './seed.js';
import { seedDemoE2eeChat } from './e2eeDemo.js';
import { seedSocialExtras } from './socialSeed.js';
import { optionalAuth } from './auth.js';
import { addSseClient } from './events.js';
import authRoutes from './routes/authRoutes.js';
import postRoutes from './routes/postRoutes.js';
import userRoutes from './routes/userRoutes.js';
import uploadRoutes, { UPLOADS_DIR } from './routes/uploadRoutes.js';
import geminiRoutes from './routes/geminiRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import storyRoutes from './routes/storyRoutes.js';
import instantRoutes from './routes/instantRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import noteRoutes from './routes/noteRoutes.js';
import musicRoutes from './routes/musicRoutes.js';
import spotifyRoutes from './routes/spotifyRoutes.js';
import diagnosticsRoutes from './routes/diagnosticsRoutes.js';
import searchRoutes from './routes/searchRoutes.js';
import {
  captureDiagnosticWarning,
  captureServerError,
  initServerSentry,
  setupSentryExpress,
} from './monitoring/sentry.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({
  dbPath,
  skipSeed = false,
  seedDemo = process.env.SEED_DEMO === 'true',
} = {}) {
  initServerSentry();
  initDatabase(dbPath);
  let seedPromise = Promise.resolve();
  if (!skipSeed) {
    ensureGeminiSystemAccount();
    if (seedDemo) {
      seedDatabase();
      seedSocialExtras();
      seedPromise = seedDemoE2eeChat().catch((err) => console.error('E2EE seed error:', err));
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  app.locals.seedPromise = seedPromise;
  const clientOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
  const renderOrigin = process.env.RENDER_EXTERNAL_URL || '';

  app.use(
    cors({
      origin: (origin, cb) => {
        if (
          !origin ||
          origin === clientOrigin ||
          (renderOrigin && origin === renderOrigin) ||
          origin.endsWith('.onrender.com') ||
          origin.startsWith('http://localhost') ||
          origin.startsWith('https://localhost') ||
          origin.startsWith('capacitor://localhost') ||
          origin.startsWith('http://10.0.2.2')
        ) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());

  // Proactive failure & latency telemetry watcher
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api') || req.path === '/api/events') return next();
    const start = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - start;
      if (durationMs > 1500) {
        captureDiagnosticWarning(`Slow API response (${durationMs}ms)`, {
          source: 'server',
          route: `${req.method} ${req.originalUrl}`,
          statusCode: res.statusCode,
        });
      }
    });
    next();
  });

  app.use('/uploads', express.static(UPLOADS_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nexis-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/events', optionalAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const removeClient = addSseClient(res, req.user?.id || null);
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId: req.user?.id || null })}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      removeClient();
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/posts', postRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/upload', uploadRoutes);
  app.use('/api/gemini', geminiRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/stories', storyRoutes);
  app.use('/api/instants', instantRoutes);
  app.use('/api/activity', activityRoutes);
  app.use('/api/notes', noteRoutes);
  app.use('/api/music', musicRoutes);
  app.use('/api/spotify', spotifyRoutes);
  app.use('/api/diagnostics', diagnosticsRoutes);
  app.use('/api/search', searchRoutes);

  // Serve built Vite app in production
  const distDir = path.join(__dirname, '..', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        return next();
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  setupSentryExpress(app);

  app.use((err, req, res, _next) => {
    console.error('API Error:', err);
    if ((err.status || 500) >= 500) {
      captureServerError(err, { req });
    }
    res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  });

  return app;
}
