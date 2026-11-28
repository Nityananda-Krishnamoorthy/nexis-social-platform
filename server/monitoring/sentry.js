import * as Sentry from '@sentry/node';

let listenersRegistered = false;
let initializedWithDsn = '';

export function getEffectiveSentryDsn() {
  return (process.env.SENTRY_DSN || '').trim();
}

function scrubHeaders(headers = {}) {
  const clean = { ...headers };
  for (const k of Object.keys(clean)) {
    const low = k.toLowerCase();
    if (['authorization', 'cookie', 'set-cookie'].includes(low)) {
      clean[k] = '[Filtered]';
    }
  }
  return clean;
}

export function initServerSentry() {
  const dsn = getEffectiveSentryDsn();

  if (dsn && dsn !== initializedWithDsn) {
    try {
      Sentry.init({
        dsn,
        environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
        release: 'nexis-social-platform@2.0.0',
        tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
        integrations: [Sentry.expressIntegration()],
        beforeSend(event) {
          if (event.request?.headers) {
            event.request.headers = scrubHeaders(event.request.headers);
          }
          if (event.request?.cookies) {
            event.request.cookies = '[Filtered]';
          }
          return event;
        },
      });
      initializedWithDsn = dsn;
    } catch (err) {
      console.warn('Invalid Sentry DSN configuration:', err.message);
      initializedWithDsn = '';
    }
  } else if (!dsn) {
    initializedWithDsn = '';
  }

  if (!listenersRegistered) {
    listenersRegistered = true;
    process.on('unhandledRejection', (reason) => {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      captureServerError(err, { tags: { mechanism: 'unhandledRejection' }, level: 'error' });
    });
    process.on('uncaughtExceptionMonitor', (err) => {
      captureServerError(err, { tags: { mechanism: 'uncaughtExceptionMonitor' }, level: 'fatal' });
    });
  }
}

export function setupSentryExpress(app) {
  if (getEffectiveSentryDsn() && Sentry.isInitialized()) {
    Sentry.setupExpressErrorHandler(app);
  }
}

export function captureServerError(err, { req = null, level = 'error', tags = {}, extra = {} } = {}) {
  const errorObj = err instanceof Error ? err : new Error(String(err || 'Unknown server error'));
  const statusCode = err?.status || err?.statusCode || 500;
  const route = req ? `${req.method} ${req.originalUrl || req.url}` : tags.mechanism || 'server';

  if (getEffectiveSentryDsn() && Sentry.isInitialized()) {
    return Sentry.captureException(errorObj, {
      level,
      tags: { route, statusCode: String(statusCode), ...tags },
      extra: {
        ...extra,
        method: req?.method,
        path: req?.originalUrl,
        userId: req?.user?.id || null,
      },
    });
  }
  return null;
}

export function captureDiagnosticWarning(message, { source = 'server', route = '', statusCode = null, extra = {} } = {}) {
  if (getEffectiveSentryDsn() && Sentry.isInitialized()) {
    return Sentry.captureMessage(message, {
      level: 'warning',
      tags: { source, route: route || source },
      extra: { ...extra, statusCode },
    });
  }
  return null;
}

export function captureClientBeacon({ message, stack = '', route = '', level = 'error', statusCode = null, userId = null }) {
  if (getEffectiveSentryDsn() && Sentry.isInitialized()) {
    return Sentry.captureMessage(`[Client ${level}] ${message}`, {
      level,
      tags: { source: 'client', route: route || 'ui' },
      extra: { stack, statusCode, userId },
    });
  }
  return null;
}

export function getSentryStatus() {
  return {
    configured: Boolean(getEffectiveSentryDsn()),
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: 'nexis-social-platform@2.0.0',
  };
}
