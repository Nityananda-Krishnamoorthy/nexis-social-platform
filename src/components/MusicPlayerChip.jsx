import React, { useEffect, useId, useState } from 'react';
import { ExternalLink, Music2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import {
  isSpotifySdkReady,
  pauseSpotifyPlayback,
  playSpotifyUri,
  setSpotifyMuted,
} from '../utils/spotifyPlayer';

// Global single-track audio controller enforcing 30s max clip playback across the app
let activeAudio = null;
let activeOwnerId = null;
let activeMode = 'html5'; // 'html5' | 'spotify_sdk'
let globalMuted = false;
const listeners = new Set();

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${m}:${rem}`;
}

function notifyAll() {
  const playing =
    activeMode === 'spotify_sdk'
      ? Boolean(activeOwnerId)
      : Boolean(activeAudio && !activeAudio.paused);
  listeners.forEach((fn) => fn({ activeOwnerId, globalMuted, playing }));
}

export function stopGlobalMusic(onlyOwnerId = null) {
  if (onlyOwnerId !== null && activeOwnerId !== onlyOwnerId) return;
  if (activeAudio) {
    activeAudio.ontimeupdate = null;
    activeAudio.onloadedmetadata = null;
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (activeMode === 'spotify_sdk') {
    pauseSpotifyPlayback();
  }
  activeOwnerId = null;
  activeMode = 'html5';
  notifyAll();
}

export function setGlobalMuted(nextMuted) {
  globalMuted = Boolean(nextMuted);
  if (activeAudio) {
    activeAudio.muted = globalMuted;
    if (!globalMuted && activeAudio.paused) {
      activeAudio.play().catch(() => {});
    }
  }
  setSpotifyMuted(globalMuted);
  notifyAll();
}

export function getGlobalMuted() {
  return globalMuted;
}

export async function playGlobalTrack(music, ownerId) {
  if (!music) return false;
  if (activeOwnerId === ownerId && ((activeAudio && !activeAudio.paused) || activeMode === 'spotify_sdk')) {
    if (activeAudio) activeAudio.muted = globalMuted;
    return true;
  }

  stopGlobalMusic();

  const clipStart = Math.max(0, Number(music.clipStartSec) || 0);
  const clipDur = Math.min(30, Math.max(5, Number(music.clipDurationSec) || 30));

  // Prefer native Spotify Web Playback SDK if connected & track has spotifyUri (plays only 30s segment!)
  if (music.spotifyUri && isSpotifySdkReady()) {
    const ok = await playSpotifyUri(music.spotifyUri, globalMuted, clipStart, clipDur);
    if (ok) {
      activeOwnerId = ownerId;
      activeMode = 'spotify_sdk';
      notifyAll();
      return true;
    }
  }

  if (!music.previewUrl) return false;

  const audio = new Audio(music.previewUrl);
  audio.muted = globalMuted;
  activeAudio = audio;
  activeOwnerId = ownerId;
  activeMode = 'html5';

  let safeStart = clipStart;
  audio.onloadedmetadata = () => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 30;
    safeStart = clipStart < dur - 1 ? clipStart : 0;
    if (safeStart > 0) {
      audio.currentTime = safeStart;
    }
  };

  audio.ontimeupdate = () => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 30;
    const endAt = Math.min(dur, safeStart + clipDur);
    if (audio.currentTime >= endAt - 0.15) {
      audio.currentTime = safeStart;
    }
  };

  audio.onended = () => {
    if (activeOwnerId === ownerId) {
      audio.currentTime = safeStart;
      audio.play().catch(() => {
        activeAudio = null;
        activeOwnerId = null;
        notifyAll();
      });
    }
  };

  notifyAll();
  return audio
    .play()
    .then(() => {
      notifyAll();
      return true;
    })
    .catch(() => {
      if (activeOwnerId === ownerId) {
        activeAudio = null;
        activeOwnerId = null;
        notifyAll();
      }
      return false;
    });
}

export default function MusicPlayerChip({
  music,
  compact = false,
  autoPlay = false,
  onRemove = null,
  className = '',
}) {
  const ownerId = useId();
  const [audioState, setAudioState] = useState({
    activeOwnerId,
    globalMuted,
    playing: Boolean((activeAudio && !activeAudio.paused) || activeMode === 'spotify_sdk'),
  });
  const [showEmbed, setShowEmbed] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const clipStart = Math.max(0, Number(music?.clipStartSec) || 0);
  const clipDur = Math.min(30, Math.max(5, Number(music?.clipDurationSec) || 30));
  const canPlayDirect = Boolean(music?.previewUrl || (music?.spotifyUri && isSpotifySdkReady()));
  const isPlaying = audioState.activeOwnerId === ownerId && audioState.playing && !audioState.globalMuted;

  useEffect(() => {
    const handler = (next) => setAudioState(next);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      stopGlobalMusic(ownerId);
    };
  }, [ownerId]);

  useEffect(() => {
    if (!canPlayDirect) return;
    if (autoPlay && !audioState.globalMuted) {
      playGlobalTrack(music, ownerId).then((ok) => {
        setAutoplayBlocked(!ok);
      });
    } else if (!autoPlay && activeOwnerId === ownerId) {
      stopGlobalMusic(ownerId);
    }
  }, [autoPlay, canPlayDirect, music?.previewUrl, music?.spotifyUri, clipStart, clipDur, audioState.globalMuted, ownerId]);

  if (!music) return null;

  function togglePlay(e) {
    e?.stopPropagation();
    if (!canPlayDirect && music.embedUrl) {
      setShowEmbed((v) => !v);
      return;
    }
    if (!canPlayDirect) return;

    setAutoplayBlocked(false);
    if (isPlaying) {
      stopGlobalMusic(ownerId);
      return;
    }
    if (globalMuted) setGlobalMuted(false);
    playGlobalTrack(music, ownerId);
  }

  function handleMuteToggle(e) {
    e?.stopPropagation();
    setAutoplayBlocked(false);
    const next = !globalMuted;
    setGlobalMuted(next);
    if (!next && canPlayDirect && activeOwnerId !== ownerId) {
      playGlobalTrack(music, ownerId);
    }
  }

  const clipLabel =
    clipStart > 0 || clipDur < 30
      ? `${formatSec(clipStart)}–${formatSec(clipStart + clipDur)}`
      : `${clipDur}s clip`;

  const resolvedEmbedUrl =
    music.source === 'youtube_music' && music.embedUrl
      ? `${music.embedUrl}&start=${clipStart}&end=${clipStart + clipDur}`
      : music.embedUrl;

  return (
    <div className={`space-y-2 ${className}`} onClick={(e) => e.stopPropagation()}>
      <div
        className={`flex items-center justify-between gap-2.5 rounded-2xl border border-indigo-400/25 bg-indigo-950/45 backdrop-blur-md ${
          compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2.5'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {music.coverUrl ? (
            <img
              src={music.coverUrl}
              alt={music.title}
              className={`${compact ? 'w-7 h-7' : 'w-9 h-9'} rounded-xl object-cover shrink-0 ${
                isPlaying ? 'animate-spin [animation-duration:6s]' : ''
              }`}
            />
          ) : (
            <div
              className={`${compact ? 'w-7 h-7' : 'w-9 h-9'} rounded-xl gemini-gradient flex items-center justify-center text-white shrink-0`}
            >
              <Music2 className="w-4 h-4" />
            </div>
          )}

          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
              <span className="truncate">{music.title}</span>
              {isPlaying && (
                <span className="inline-flex items-end gap-0.5 h-2.5 shrink-0" aria-label="Playing">
                  <span className="w-0.5 h-2.5 bg-cyan-400 animate-pulse" />
                  <span className="w-0.5 h-1.5 bg-indigo-300 animate-pulse [animation-delay:150ms]" />
                  <span className="w-0.5 h-2.5 bg-pink-400 animate-pulse [animation-delay:300ms]" />
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-300 truncate flex items-center gap-1.5">
              <span>{music.artist}</span>
              <span className="px-1.5 py-0.2 rounded bg-white/10 text-[9px] font-semibold text-cyan-300">
                {autoplayBlocked ? 'Tap for sound' : clipLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canPlayDirect && (
            <button
              type="button"
              onClick={handleMuteToggle}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              title={audioState.globalMuted ? 'Unmute audio' : 'Mute audio'}
              aria-label={audioState.globalMuted ? 'Unmute audio' : 'Mute audio'}
            >
              {audioState.globalMuted ? <VolumeX className="w-3.5 h-3.5 text-slate-300" /> : <Volume2 className="w-3.5 h-3.5 text-cyan-300" />}
            </button>
          )}
          {(canPlayDirect || music.embedUrl) && (
            <button
              type="button"
              onClick={togglePlay}
              className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 transition-colors"
              title={!canPlayDirect && music.embedUrl ? 'Toggle player embed' : isPlaying ? 'Pause' : 'Play'}
            >
              {!canPlayDirect && music.embedUrl ? (
                showEmbed ? 'Hide' : 'Play'
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {music.externalUrl && (
            <a
              href={music.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              title="Open in source app"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400"
              title="Remove music"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {showEmbed && resolvedEmbedUrl && (
        <div className="rounded-2xl overflow-hidden border border-white/15 bg-black">
          <iframe
            src={resolvedEmbedUrl}
            title={music.title}
            className="w-full"
            height={music.source === 'spotify' ? '80' : '165'}
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
          />
        </div>
      )}
    </div>
  );
}
