import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Disc3, Link2, Loader2, Music2, Pause, Play, Scissors, Search, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { stopGlobalMusic } from './MusicPlayerChip';

const QUICK_GENRES = [
  { id: '', label: 'Trending' },
  { id: 'pop', label: 'Pop' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'hip hop', label: 'Hip-Hop' },
  { id: 'indie', label: 'Indie' },
  { id: 'synthwave', label: 'Synthwave' },
];

const WAVEFORM_BARS = [
  28, 52, 74, 44, 88, 65, 92, 50, 36, 78,
  84, 46, 68, 95, 62, 40, 82, 70, 48, 90,
  55, 76, 86, 42, 64, 94, 58, 38, 72, 80,
  45, 66, 91, 54, 75, 49, 83, 60, 44, 32,
];

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export default function MusicPickerModal({ isOpen, onClose, onSelect, onToast }) {
  const [tab, setTab] = useState('free'); // free | spotify | link
  const [query, setQuery] = useState('');
  const [activeGenre, setActiveGenre] = useState('');
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [previewId, setPreviewId] = useState(null);

  // Clip Trimmer State (select any 15s or 30s segment from any part of song)
  const [editingTrack, setEditingTrack] = useState(null);
  const [clipDuration, setClipDuration] = useState(30);
  const [clipStart, setClipStart] = useState(0);
  const [clipPlaying, setClipPlaying] = useState(false);

  const [spotifyStatus, setSpotifyStatus] = useState({ configured: false, connected: false });
  const [spotifyQuery, setSpotifyQuery] = useState('');
  const [spotifyTracks, setSpotifyTracks] = useState([]);
  const [spotifyLoading, setSpotifyLoading] = useState(false);

  const [linkUrl, setLinkUrl] = useState('');
  const [resolving, setResolving] = useState(false);
  const audioRef = useRef(null);

  function stopModalAudio() {
    if (audioRef.current) {
      audioRef.current.ontimeupdate = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPreviewId(null);
    setClipPlaying(false);
  }

  async function searchTracks(term = '') {
    setLoading(true);
    try {
      const data = await apiFetch(`/api/music/search?q=${encodeURIComponent(term)}`);
      setTracks(data.tracks || []);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function searchSpotify(term) {
    if (!term.trim()) return;
    setSpotifyLoading(true);
    try {
      const data = await apiFetch(`/api/spotify/search?q=${encodeURIComponent(term.trim())}`);
      setSpotifyTracks(data.tracks || []);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSpotifyLoading(false);
    }
  }

  useEffect(() => {
    if (!isOpen) {
      stopModalAudio();
      setEditingTrack(null);
      return;
    }
    searchTracks('');
    apiFetch('/api/spotify/status').then(setSpotifyStatus).catch(() => {});
    return () => stopModalAudio();
  }, [isOpen]);

  if (!isOpen) return null;

  function playClipSegment(track, startSec, durSec) {
    if (!track?.previewUrl) return;
    stopGlobalMusic();
    stopModalAudio();
    const audio = new Audio(track.previewUrl);
    audioRef.current = audio;

    let safeStart = startSec;
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 30;
      safeStart = startSec < dur - 1 ? startSec : 0;
      if (safeStart > 0) audio.currentTime = safeStart;
    };
    audio.ontimeupdate = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 30;
      const endAt = Math.min(dur, safeStart + durSec);
      if (audio.currentTime >= endAt - 0.15) {
        audio.currentTime = safeStart;
      }
    };
    audio.onended = () => {
      audio.currentTime = safeStart;
      audio.play().catch(() => setClipPlaying(false));
    };
    setClipPlaying(true);
    audio.play().catch(() => setClipPlaying(false));
  }

  function openClipTrimmer(track) {
    stopModalAudio();
    const total = Math.max(8, Number(track.durationSec) || (track.source === 'youtube_music' ? 180 : 30));
    const defaultDur = Math.min(30, total);
    setEditingTrack({ ...track, totalTimelineSec: total });
    setClipDuration(defaultDur);
    setClipStart(0);
    if (track.previewUrl) {
      playClipSegment(track, 0, defaultDur);
    }
  }

  function toggleRowPreview(track) {
    if (!track.previewUrl) return;
    stopGlobalMusic();
    if (previewId === track.id) {
      stopModalAudio();
      return;
    }
    stopModalAudio();
    const audio = new Audio(track.previewUrl);
    audioRef.current = audio;
    audio.onended = () => stopModalAudio();
    setPreviewId(track.id);
    audio.play().catch(() => stopModalAudio());
  }

  async function handleResolveLink(e) {
    e.preventDefault();
    if (!linkUrl.trim()) return;
    setResolving(true);
    try {
      const data = await apiFetch('/api/music/resolve-link', {
        method: 'POST',
        body: JSON.stringify({ url: linkUrl.trim() }),
      });
      openClipTrimmer({ ...data.track, totalTimelineSec: 180 });
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setResolving(false);
    }
  }

  function confirmSelectedClip() {
    if (!editingTrack) return;
    stopModalAudio();
    const { totalTimelineSec: _unused, ...cleanTrack } = editingTrack;
    onSelect({
      ...cleanTrack,
      clipStartSec: clipStart,
      clipDurationSec: Math.min(30, clipDuration),
    });
    setEditingTrack(null);
    onClose();
  }

  function renderTrackList(list, emptyMsg) {
    if (list.length === 0) {
      return <p className="text-xs text-slate-500 text-center py-8">{emptyMsg}</p>;
    }
    return list.map((track) => (
      <div
        key={track.id}
        className="p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={track.coverUrl || 'https://api.dicebear.com/9.x/shapes/svg?seed=Music'}
            alt={track.title}
            className="w-10 h-10 rounded-xl object-cover shrink-0 bg-indigo-500/20"
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{track.title}</div>
            <div className="text-[11px] text-slate-400 truncate">
              {track.artist} •{' '}
              {track.source === 'spotify'
                ? `Spotify (${formatTime(track.durationSec || 180)})`
                : track.source === 'deezer_free' || track.source === 'itunes_free'
                ? '30s Preview'
                : track.genre}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {track.previewUrl && (
            <button
              type="button"
              onClick={() => toggleRowPreview(track)}
              className="p-2 rounded-lg bg-white/10 hover:bg-cyan-500/25 text-white"
              title="Preview audio"
            >
              {previewId === track.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => openClipTrimmer(track)}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1"
          >
            <Scissors className="w-3 h-3" /> Select Clip
          </button>
        </div>
      </div>
    ));
  }

  const maxStart = editingTrack
    ? Math.max(0, (editingTrack.totalTimelineSec || 30) - clipDuration)
    : 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#0D1119] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {editingTrack && (
              <button
                type="button"
                onClick={() => {
                  stopModalAudio();
                  setEditingTrack(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
                aria-label="Back to songs"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <Music2 className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">
              {editingTrack ? 'Select 30s Song Clip' : 'Add Music'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close music picker">
            <X className="w-4 h-4" />
          </button>
        </div>

        {editingTrack ? (
          <div className="p-5 space-y-5">
            {/* Track Info */}
            <div className="flex items-center gap-3">
              <img
                src={editingTrack.coverUrl || 'https://api.dicebear.com/9.x/shapes/svg?seed=Music'}
                alt={editingTrack.title}
                className="w-14 h-14 rounded-2xl object-cover border border-white/10"
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white truncate">{editingTrack.title}</div>
                <div className="text-xs text-slate-400 truncate">{editingTrack.artist}</div>
                <div className="text-[11px] text-cyan-300 mt-0.5 font-mono">
                  Clip: {formatTime(clipStart)} – {formatTime(clipStart + clipDuration)} ({clipDuration}s)
                </div>
              </div>
              {editingTrack.previewUrl && (
                <button
                  type="button"
                  onClick={() => {
                    if (clipPlaying) stopModalAudio();
                    else playClipSegment(editingTrack, clipStart, clipDuration);
                  }}
                  className="p-3 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg"
                  title="Preview selected segment"
                >
                  {clipPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
              )}
            </div>

            {/* Clip Length Toggle (max 30s, never full track) */}
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Clip length (max 30s)</span>
              <div className="flex gap-1.5">
                {[15, 30].map((len) => {
                  const disabled = (editingTrack.totalTimelineSec || 30) < len && len > 15;
                  return (
                    <button
                      key={len}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setClipDuration(len);
                        const clampedStart = Math.min(clipStart, Math.max(0, (editingTrack.totalTimelineSec || 30) - len));
                        setClipStart(clampedStart);
                        if (editingTrack.previewUrl) {
                          playClipSegment(editingTrack, clampedStart, len);
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-bold ${
                        clipDuration === len
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white/5 text-slate-400 hover:text-white disabled:opacity-30'
                      }`}
                    >
                      {len}s
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instagram-style Waveform Scrubber */}
            <div className="p-3.5 rounded-2xl bg-[#07090E] border border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-1 h-14 px-1">
                {WAVEFORM_BARS.map((height, idx) => {
                  const total = editingTrack.totalTimelineSec || 30;
                  const barSec = (idx / WAVEFORM_BARS.length) * total;
                  const inClip = barSec >= clipStart && barSec <= clipStart + clipDuration;
                  return (
                    <div
                      key={idx}
                      className={`flex-1 rounded-full transition-all ${
                        inClip ? 'bg-gradient-to-t from-indigo-500 to-cyan-400' : 'bg-white/15'
                      }`}
                      style={{ height: `${height}%` }}
                    />
                  );
                })}
              </div>

              <input
                type="range"
                min={0}
                max={maxStart}
                step={1}
                value={clipStart}
                disabled={maxStart === 0}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setClipStart(val);
                  if (editingTrack.previewUrl) {
                    playClipSegment(editingTrack, val, clipDuration);
                  }
                }}
                className="w-full accent-cyan-400 cursor-pointer"
                aria-label="Clip start time"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>0:00</span>
                <span>Drag to pick any part of the song</span>
                <span>{formatTime(editingTrack.totalTimelineSec || 30)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={confirmSelectedClip}
              className="w-full py-2.5 rounded-xl gemini-gradient text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg"
            >
              <Check className="w-4 h-4" /> Attach {clipDuration}s Clip ({formatTime(clipStart)}–{formatTime(clipStart + clipDuration)})
            </button>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
              <button
                type="button"
                onClick={() => setTab('free')}
                className={`py-2 text-[11px] font-semibold rounded-lg ${
                  tab === 'free' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Trending & Free
              </button>
              <button
                type="button"
                onClick={() => setTab('spotify')}
                className={`py-2 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 ${
                  tab === 'spotify' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Disc3 className="w-3 h-3" /> Spotify
              </button>
              <button
                type="button"
                onClick={() => setTab('link')}
                className={`py-2 text-[11px] font-semibold rounded-lg ${
                  tab === 'link' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Paste Link
              </button>
            </div>

            {tab === 'free' && (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setActiveGenre('');
                    searchTracks(query);
                  }}
                  className="flex gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search any song, artist, or mood..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                  >
                    Search
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_GENRES.map((g) => (
                    <button
                      key={g.label}
                      type="button"
                      onClick={() => {
                        setActiveGenre(g.id);
                        setQuery(g.id);
                        searchTracks(g.id);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                        activeGenre === g.id
                          ? 'bg-cyan-500/25 text-cyan-300 border border-cyan-400/40'
                          : 'bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>

                <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                  {loading ? (
                    <div className="py-8 flex justify-center text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  ) : (
                    renderTrackList(tracks, 'No songs found. Try another search!')
                  )}
                </div>
              </>
            )}

            {tab === 'spotify' && (
              <>
                {!spotifyStatus.connected ? (
                  <div className="p-5 rounded-2xl bg-emerald-950/25 border border-emerald-500/25 text-center space-y-3">
                    <Disc3 className="w-8 h-8 text-emerald-400 mx-auto" />
                    <div className="space-y-1">
                      <h3 className="text-xs font-bold text-white">Connect Spotify to Pick Any 30s Segment</h3>
                      <p className="text-[11px] text-slate-400">
                        Sign in with Spotify (Premium required for Web Playback SDK) in <strong>Settings → Spotify</strong>, or search free 30s previews under <strong>Trending & Free</strong>.
                      </p>
                    </div>
                    {spotifyStatus.configured && (
                      <a
                        href="/api/spotify/login"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                      >
                        Connect Spotify Now
                      </a>
                    )}
                  </div>
                ) : (
                  <>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        searchSpotify(spotifyQuery);
                      }}
                      className="flex gap-2"
                    >
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={spotifyQuery}
                          onChange={(e) => setSpotifyQuery(e.target.value)}
                          placeholder="Search Spotify catalog..."
                          className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                      >
                        Search
                      </button>
                    </form>
                    <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                      {spotifyLoading ? (
                        <div className="py-8 flex justify-center text-emerald-400">
                          <Loader2 className="w-5 h-5 animate-spin" />
                        </div>
                      ) : (
                        renderTrackList(spotifyTracks, 'Search Spotify songs above to pick a 30s clip.')
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {tab === 'link' && (
              <form onSubmit={handleResolveLink} className="space-y-3 pt-1">
                <p className="text-xs text-slate-400 leading-relaxed">
                  Paste any public <strong>Spotify</strong> (<code className="text-cyan-300">open.spotify.com/track/...</code>) or{' '}
                  <strong>YouTube Music</strong> (<code className="text-cyan-300">music.youtube.com/watch?v=...</code>) link, then choose your 30s segment.
                </p>
                <div className="relative">
                  <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    required
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://open.spotify.com/track/... or https://music.youtube.com/watch?v=..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={resolving}
                  className="w-full py-2.5 rounded-xl gemini-gradient text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  {resolving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music2 className="w-3.5 h-3.5" />}
                  Resolve & Choose 30s Clip
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
