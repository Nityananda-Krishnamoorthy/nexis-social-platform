import * as Sentry from '@sentry/react';

let initialized = false;

export function initFrontendSentry() {
  const dsn = (import.meta.env.VITE_SENTRY_DSN || '').trim();
  if (!dsn || initialized) return false;

  try {
    Sentry.init({
      dsn,
      environment: import.meta.env.MODE || 'production',
      release: 'nexis-social-platform@2.0.0',
      integrations: [Sentry.browserTracingIntegration()],
      tracesSampleRate: import.meta.env.PROD ? 0.2 : 1.0,
      beforeSend(event) {
        if (event.request?.headers) {
          const clean = { ...event.request.headers };
          delete clean.authorization;
          event.request.headers = clean;
        }
        return event;
      },
    });
    initialized = true;
    return true;
  } catch {
    return false;
  }
}

export function setSentryUser(user) {
  try {
    if (!Sentry.isInitialized()) return;
    if (user?.id) {
      Sentry.setUser({ id: String(user.id), username: user.username });
    } else {
      Sentry.setUser(null);
    }
  } catch {
    // ignore
  }
}

export function addSentryBreadcrumb(category, message, data = {}, level = 'info') {
  try {
    if (!Sentry.isInitialized()) return;
    Sentry.addBreadcrumb({ category, message, data, level });
  } catch {
    // ignore
  }
}

export function captureClientError(err, { route = '', statusCode = null, level = 'error', extra = {} } = {}) {
  const errorObj = err instanceof Error ? err : new Error(String(err || 'Unknown frontend error'));

  try {
    if (Sentry.isInitialized()) {
      Sentry.captureException(errorObj, {
        level,
        tags: { route: route || window.location.pathname, statusCode: statusCode ? String(statusCode) : 'ui' },
        extra,
      });
    }
  } catch {
    // ignore
  }

  // Forward unexpected client crashes / 5xx API failures to server telemetry
  if (!String(route).startsWith('/api/diagnostics')) {
    fetch('/api/diagnostics/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        message: errorObj.message,
        stack: errorObj.stack || '',
        route: route || window.location.pathname,
        level,
        statusCode,
      }),
    }).catch(() => {});
  }
}

export { Sentry };
