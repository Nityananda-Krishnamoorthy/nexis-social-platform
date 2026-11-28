import express from 'express';
import { optionalAuth } from '../auth.js';
import { captureClientBeacon, getSentryStatus } from '../monitoring/sentry.js';

const router = express.Router();

router.get('/status', (_req, res) => {
  const status = getSentryStatus();
  return res.json({
    configured: status.configured,
    environment: status.environment,
    release: status.release,
  });
});

router.post('/client-error', optionalAuth, (req, res) => {
  const { message = 'Unknown client error', stack = '', route = '', level = 'error', statusCode = null } =
    req.body || {};
  captureClientBeacon({
    message,
    stack,
    route,
    level: ['fatal', 'error', 'warning', 'info'].includes(level) ? level : 'error',
    statusCode,
    userId: req.user?.id || null,
  });
  return res.status(201).json({ ok: true });
});

export default router;
