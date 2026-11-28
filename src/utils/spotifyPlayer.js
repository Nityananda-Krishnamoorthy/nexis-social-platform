let sdkLoaded = false;
let sdkLoadingPromise = null;
let playerInstance = null;
let activeDeviceId = '';
let currentUriPlaying = '';
let clipLoopTimer = null;

function clearClipTimer() {
  if (clipLoopTimer) {
    clearTimeout(clipLoopTimer);
    clipLoopTimer = null;
  }
}

export function isSpotifySdkReady() {
  return Boolean(playerInstance && activeDeviceId);
}

export function loadSpotifySdk() {
  if (sdkLoaded && window.Spotify) return Promise.resolve();
  if (sdkLoadingPromise) return sdkLoadingPromise;

  sdkLoadingPromise = new Promise((resolve) => {
    window.onSpotifyWebPlaybackSDKReady = () => {
      sdkLoaded = true;
      resolve();
    };
    const existing = document.querySelector('script[src="https://sdk.scdn.co/spotify-player.js"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      document.body.appendChild(script);
    } else if (window.Spotify) {
      sdkLoaded = true;
      resolve();
    }
  });

  return sdkLoadingPromise;
}

async function fetchFreshSpotifyToken() {
  const res = await fetch('/api/spotify/token', { credentials: 'include' });
  if (!res.ok) throw new Error('Spotify not connected');
  const data = await res.json();
  return data.accessToken;
}

export async function initSpotifyPlayer() {
  try {
    const token = await fetchFreshSpotifyToken();
    if (!token) return false;
    await loadSpotifySdk();
    if (playerInstance && activeDeviceId) return true;

    return await new Promise((resolve) => {
      const player = new window.Spotify.Player({
        name: 'NEXIS Web Player',
        getOAuthToken: (cb) => {
          fetchFreshSpotifyToken()
            .then((t) => cb(t))
            .catch(() => cb(''));
        },
        volume: 0.75,
      });

      player.addListener('ready', ({ device_id }) => {
        activeDeviceId = device_id;
        playerInstance = player;
        resolve(true);
      });
      player.addListener('not_ready', () => {
        activeDeviceId = '';
      });
      player.addListener('initialization_error', () => resolve(false));
      player.addListener('authentication_error', () => resolve(false));
      player.addListener('account_error', () => resolve(false));

      player.connect();
    });
  } catch {
    return false;
  }
}

export async function playSpotifyUri(spotifyUri, muted = false, clipStartSec = 0, clipDurationSec = 30) {
  if (!spotifyUri || !activeDeviceId) return false;
  clearClipTimer();
  const safeStartMs = Math.max(0, Number(clipStartSec) || 0) * 1000;
  const safeDurMs = Math.min(30, Math.max(5, Number(clipDurationSec) || 30)) * 1000;
  try {
    const token = await fetchFreshSpotifyToken();
    if (playerInstance) {
      await playerInstance.setVolume(muted ? 0 : 0.75).catch(() => {});
    }
    const resp = await fetch(
      `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(activeDeviceId)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uris: [spotifyUri], position_ms: safeStartMs }),
      }
    );
    if (resp.ok || resp.status === 204) {
      currentUriPlaying = spotifyUri;
      // Enforce strict 30s max segment loop — never auto-play full track
      clipLoopTimer = setTimeout(() => {
        if (currentUriPlaying === spotifyUri) {
          playSpotifyUri(spotifyUri, muted, clipStartSec, clipDurationSec);
        }
      }, safeDurMs);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function setSpotifyMuted(muted) {
  if (!playerInstance) return;
  await playerInstance.setVolume(muted ? 0 : 0.75).catch(() => {});
}

export async function pauseSpotifyPlayback() {
  clearClipTimer();
  if (!playerInstance || !currentUriPlaying) return;
  currentUriPlaying = '';
  await playerInstance.pause().catch(() => {});
}
