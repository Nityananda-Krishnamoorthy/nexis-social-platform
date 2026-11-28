import express from 'express';
import crypto from 'node:crypto';
import { requireAuth } from '../auth.js';

const router = express.Router();

export function getSpotifyClientId() {
  return (process.env.SPOTIFY_CLIENT_ID || '').trim();
}

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getRedirectUri(req) {
  if (process.env.SPOTIFY_REDIRECT_URI) return process.env.SPOTIFY_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3001';
  return `${proto}://${host}/api/spotify/callback`;
}

async function refreshSpotifyAccessToken(refreshToken, clientId) {
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
  });
  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  if (!resp.ok) return null;
  return resp.json();
}

async function resolveValidSpotifyToken(req, res) {
  const clientId = getSpotifyClientId();
  let access = req.cookies?.nexis_sp_access || '';
  const refresh = req.cookies?.nexis_sp_refresh || '';

  if (access) return access;
  if (refresh && clientId) {
    const refreshed = await refreshSpotifyAccessToken(refresh, clientId).catch(() => null);
    if (refreshed?.access_token) {
      const isProd = process.env.NODE_ENV === 'production';
      res.cookie('nexis_sp_access', refreshed.access_token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: (refreshed.expires_in || 3600) * 1000,
      });
      if (refreshed.refresh_token) {
        res.cookie('nexis_sp_refresh', refreshed.refresh_token, {
          httpOnly: true,
          sameSite: 'lax',
          secure: isProd,
          path: '/',
          maxAge: 30 * 24 * 3600 * 1000,
        });
      }
      access = refreshed.access_token;
    }
  }
  return access;
}

router.get('/status', async (req, res) => {
  const clientId = getSpotifyClientId();
  const redirectUri = getRedirectUri(req);
  const accessToken = await resolveValidSpotifyToken(req, res);

  let profile = null;
  if (accessToken) {
    try {
      const meResp = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (meResp.ok) {
        const me = await meResp.json();
        profile = {
          id: me.id,
          displayName: me.display_name || me.id,
          product: me.product || 'free',
          avatarUrl: me.images?.[0]?.url || '',
        };
      }
    } catch {
      // ignore profile fetch error
    }
  }

  return res.json({
    configured: Boolean(clientId),
    connected: Boolean(accessToken),
    profile,
  });
});

router.get('/login', (req, res) => {
  const clientId = getSpotifyClientId();
  if (!clientId) {
    return res.status(400).json({ error: 'Spotify integration is not configured on the server.' });
  }

  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64Url(crypto.randomBytes(16));
  const redirectUri = getRedirectUri(req);

  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(
    'nexis_sp_pkce',
    JSON.stringify({ verifier, state, redirectUri, clientId }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: 10 * 60 * 1000,
    }
  );

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state',
    redirect_uri: redirectUri,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  return res.redirect(`https://accounts.spotify.com/authorize?${params.toString()}`);
});

router.get('/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const rawPkce = req.cookies?.nexis_sp_pkce;
  res.clearCookie('nexis_sp_pkce', { path: '/' });

  if (error || !code || !rawPkce) {
    return res.redirect('/?spotify=error');
  }

  let pkce;
  try {
    pkce = JSON.parse(rawPkce);
  } catch {
    return res.redirect('/?spotify=error');
  }

  if (pkce.state !== state) {
    return res.redirect('/?spotify=error');
  }

  try {
    const params = new URLSearchParams({
      grant_type: 'authorization_code',
      code: String(code),
      redirect_uri: pkce.redirectUri,
      client_id: pkce.clientId,
      code_verifier: pkce.verifier,
    });
    const tokenResp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const data = await tokenResp.json();
    if (!tokenResp.ok || !data.access_token) {
      return res.redirect('/?spotify=error');
    }

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('nexis_sp_access', data.access_token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: (data.expires_in || 3600) * 1000,
    });
    if (data.refresh_token) {
      res.cookie('nexis_sp_refresh', data.refresh_token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: 30 * 24 * 3600 * 1000,
      });
    }
    return res.redirect('/?spotify=connected');
  } catch {
    return res.redirect('/?spotify=error');
  }
});

router.get('/token', async (req, res) => {
  const accessToken = await resolveValidSpotifyToken(req, res);
  if (!accessToken) {
    return res.status(401).json({ error: 'Spotify not connected' });
  }
  return res.json({ accessToken });
});

router.post('/logout', (_req, res) => {
  res.clearCookie('nexis_sp_access', { path: '/' });
  res.clearCookie('nexis_sp_refresh', { path: '/' });
  res.clearCookie('nexis_sp_pkce', { path: '/' });
  return res.json({ ok: true });
});

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const accessToken = await resolveValidSpotifyToken(req, res);
  if (!accessToken) {
    return res.status(401).json({ error: 'Connect your Spotify account in Settings to search Spotify tracks' });
  }
  if (!q) {
    return res.json({ tracks: [] });
  }

  try {
    const resp = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=12`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const data = await resp.json();
    if (!resp.ok) {
      return res.status(resp.status).json({ error: data.error?.message || 'Spotify search failed' });
    }
    const tracks = (data.tracks?.items || []).map((t) => ({
      id: `spotify-${t.id}`,
      title: t.name,
      artist: (t.artists || []).map((a) => a.name).join(', '),
      genre: 'Spotify',
      source: 'spotify',
      spotifyUri: t.uri,
      previewUrl: t.preview_url || '',
      embedUrl: `https://open.spotify.com/embed/track/${t.id}?utm_source=generator&theme=0`,
      externalUrl: t.external_urls?.spotify || '',
      coverUrl: t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || '',
      durationSec: Math.round((t.duration_ms || 30000) / 1000),
    }));
    return res.json({ tracks });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
