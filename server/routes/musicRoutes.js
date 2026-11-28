import express from 'express';
import { getBuiltInTracks } from '../musicLibrary.js';

const router = express.Router();

let trendingCache = { tracks: [], fetchedAt: 0 };
const TRENDING_TTL_MS = 10 * 60 * 1000;

async function fetchWithTimeout(url, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDeezerTracks(query = '') {
  try {
    const endpoint = query
      ? `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=10`
      : 'https://api.deezer.com/chart/0/tracks?limit=12';
    const resp = await fetchWithTimeout(endpoint, 3500);
    if (!resp.ok) return [];
    const data = await resp.json();
    return (data.data || [])
      .filter((item) => Boolean(item.preview))
      .map((item) => ({
        id: `deezer-${item.id}`,
        title: item.title_short || item.title || 'Unknown Track',
        artist: item.artist?.name || 'Unknown Artist',
        genre: query ? 'Music' : 'Trending',
        source: 'deezer_free',
        previewUrl: item.preview,
        coverUrl: item.album?.cover_medium || item.album?.cover || '',
        embedUrl: '',
        externalUrl: item.link || '',
        durationSec: 30,
      }));
  } catch {
    return [];
  }
}

async function fetchItunesTracks(query) {
  try {
    const term = query || 'top hits';
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=10`;
    const resp = await fetchWithTimeout(url, 3500);
    if (!resp.ok) return [];
    const data = await resp.json();
    return (data.results || [])
      .filter((item) => Boolean(item.previewUrl))
      .map((item) => ({
        id: `itunes-${item.trackId}`,
        title: item.trackName || 'Unknown Track',
        artist: item.artistName || 'Unknown Artist',
        genre: item.primaryGenreName || 'Music',
        source: 'itunes_free',
        previewUrl: item.previewUrl,
        coverUrl: (item.artworkUrl100 || '').replace('100x100', '300x300'),
        embedUrl: '',
        externalUrl: item.trackViewUrl || '',
        durationSec: 30,
      }));
  } catch {
    return [];
  }
}

function dedupeTracks(list) {
  const seen = new Set();
  const out = [];
  for (const t of list) {
    const key = `${t.title.toLowerCase().trim()}|${t.artist.toLowerCase().trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const builtIn = getBuiltInTracks();

  const localMatches = q
    ? builtIn.filter(
        (t) =>
          t.title.toLowerCase().includes(q.toLowerCase()) ||
          t.artist.toLowerCase().includes(q.toLowerCase()) ||
          t.genre.toLowerCase().includes(q.toLowerCase())
      )
    : builtIn;

  let externalMatches = [];
  if (!q) {
    if (Date.now() - trendingCache.fetchedAt < TRENDING_TTL_MS && trendingCache.tracks.length > 0) {
      externalMatches = trendingCache.tracks;
    } else {
      const [deezerTrending, itunesHits] = await Promise.all([
        fetchDeezerTracks(''),
        fetchItunesTracks('trending pop'),
      ]);
      externalMatches = dedupeTracks([...deezerTrending, ...itunesHits]).slice(0, 14);
      if (externalMatches.length > 0) {
        trendingCache = { tracks: externalMatches, fetchedAt: Date.now() };
      }
    }
  } else if (q.length >= 2) {
    const [deezerRes, itunesRes] = await Promise.all([
      fetchDeezerTracks(q),
      fetchItunesTracks(q),
    ]);
    externalMatches = dedupeTracks([...deezerRes, ...itunesRes]).slice(0, 16);
  }

  return res.json({
    tracks: [...externalMatches, ...localMatches],
    localCount: localMatches.length,
    externalCount: externalMatches.length,
  });
});

router.post('/resolve-link', async (req, res) => {
  const rawUrl = String(req.body?.url || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ error: 'Paste a Spotify or YouTube Music URL' });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ error: 'Invalid URL format' });
  }

  const host = parsed.hostname.toLowerCase();

  if (host.includes('spotify.com')) {
    const match = parsed.pathname.match(/\/(track|album|playlist|episode)\/([a-zA-Z0-9]+)/);
    if (!match) {
      return res.status(400).json({ error: 'Paste a valid open.spotify.com/track/... link' });
    }
    const kind = match[1];
    const id = match[2];
    const embedUrl = `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`;
    const spotifyUri = `spotify:${kind}:${id}`;
    let title = `Spotify ${kind.charAt(0).toUpperCase() + kind.slice(1)}`;
    let artist = 'Spotify';
    let coverUrl = '';

    try {
      const oe = await fetchWithTimeout(`https://open.spotify.com/oembed?url=${encodeURIComponent(rawUrl)}`, 3000);
      if (oe.ok) {
        const meta = await oe.json();
        title = meta.title || title;
        artist = meta.provider_name || 'Spotify';
        coverUrl = meta.thumbnail_url || '';
      }
    } catch {
      // Fallback to parsed Spotify embed
    }

    return res.json({
      track: {
        id: `spotify-${id}`,
        title,
        artist,
        genre: 'Spotify',
        source: 'spotify',
        spotifyUri: kind === 'track' ? spotifyUri : '',
        previewUrl: '',
        embedUrl,
        externalUrl: rawUrl,
        coverUrl,
        durationSec: 30,
      },
    });
  }

  if (host.includes('youtube.com') || host.includes('youtu.be')) {
    let videoId = parsed.searchParams.get('v') || '';
    if (!videoId && host.includes('youtu.be')) {
      videoId = parsed.pathname.replace(/^\//, '').split('/')[0];
    }
    if (!videoId) {
      const shortsMatch = parsed.pathname.match(/\/(shorts|embed)\/([a-zA-Z0-9_-]+)/);
      if (shortsMatch) videoId = shortsMatch[2];
    }
    if (!videoId) {
      return res.status(400).json({ error: 'Could not extract video ID from YouTube / YouTube Music link' });
    }

    const isYtMusic = host.includes('music.youtube.com');
    const embedUrl = `https://www.youtube.com/embed/${videoId}?autoplay=0&rel=0`;
    let title = isYtMusic ? 'YouTube Music Track' : 'YouTube Audio Track';
    let artist = isYtMusic ? 'YouTube Music' : 'YouTube';
    let coverUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    try {
      const oe = await fetchWithTimeout(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        3000
      );
      if (oe.ok) {
        const meta = await oe.json();
        title = meta.title || title;
        artist = meta.author_name || artist;
        coverUrl = meta.thumbnail_url || coverUrl;
      }
    } catch {
      // Fallback to YouTube embed
    }

    return res.json({
      track: {
        id: `ytm-${videoId}`,
        title,
        artist,
        genre: isYtMusic ? 'YouTube Music' : 'YouTube',
        source: 'youtube_music',
        previewUrl: '',
        embedUrl,
        externalUrl: rawUrl,
        coverUrl,
        durationSec: 30,
      },
    });
  }

  return res.status(400).json({ error: 'Only Spotify (open.spotify.com) and YouTube / YouTube Music URLs are supported' });
});

export default router;
