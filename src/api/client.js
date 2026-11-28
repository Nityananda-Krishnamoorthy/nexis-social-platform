import { addSentryBreadcrumb, captureClientError } from '../utils/sentry';

export function getApiBaseUrl() {
  const envUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) {
    return 'http://10.0.2.2:3001';
  }
  return '';
}

export function resolveApiUrl(path) {
  if (!path || /^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  return base ? `${base}${path.startsWith('/') ? '' : '/'}${path}` : path;
}

let refreshPromise = null;

async function tryRefreshToken() {
  if (!refreshPromise) {
    refreshPromise = fetch(resolveApiUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch(path, options = {}, retry = true) {
  const headers = new Headers(options.headers || {});
  const isFormData = options.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type') && options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (options.method || 'GET').toUpperCase();
  let res;
  try {
    res = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch (netErr) {
    captureClientError(netErr, { route: `${method} ${path}`, statusCode: 0, level: 'error' });
    throw netErr;
  }

  addSentryBreadcrumb('http', `${method} ${path}`, { status: res.status }, res.ok ? 'info' : 'warning');

  if (res.status === 401 && retry && !path.startsWith('/api/auth/refresh') && !path.startsWith('/api/auth/login')) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return apiFetch(path, options, false);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    if (res.status >= 500) {
      captureClientError(err, { route: `${method} ${path}`, statusCode: res.status, level: 'error' });
    }
    throw err;
  }
  return data;
}
