import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  Music2,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { timeAgo } from '../utils/format';
import MusicPickerModal from './MusicPickerModal';
import MusicPlayerChip, { stopGlobalMusic } from './MusicPlayerChip';

const GRADIENTS = [
  'linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%)',
  'linear-gradient(135deg, #ec4899 0%, #6366f1 100%)',
  'linear-gradient(135deg, #064e3b 0%, #0284c7 100%)',
  'linear-gradient(135deg, #7c2d12 0%, #be185d 100%)',
];

const QUICK_EMOJIS = ['❤️', '🔥', '👏', '😂', '😮'];

export default function StoriesBar({ currentUser, openCreateSignal = 0, onRequireAuth, onReplyAsDm, onToast }) {
  const [groups, setGroups] = useState([]);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [activeGroupIdx, setActiveGroupIdx] = useState(0);
  const [activeStoryIdx, setActiveStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);

  const [viewersList, setViewersList] = useState(null);
  const [replyText, setReplyText] = useState('');

  // Create Story Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [storyMediaUrl, setStoryMediaUrl] = useState('');
  const [storyMediaType, setStoryMediaType] = useState('image');
  const [storyDurationPref, setStoryDurationPref] = useState('auto'); // 'auto' | 15 | 30 | 45 | 60
  const [detectedVideoDur, setDetectedVideoDur] = useState(null);
  const [storyGradient, setStoryGradient] = useState(GRADIENTS[0]);
  const [storyOverlay, setStoryOverlay] = useState('');
  const [storyCaption, setStoryCaption] = useState('');
  const [storyMusic, setStoryMusic] = useState(null);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [storyVisibility, setStoryVisibility] = useState('public');
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);
  const fileRef = useRef(null);

  async function loadStories() {
    try {
      const data = await apiFetch('/api/stories');
      setGroups(data.groups || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadStories();
  }, [currentUser?.id]);

  useEffect(() => {
    if (openCreateSignal > 0 && currentUser) {
      setCreateOpen(true);
    }
  }, [openCreateSignal, currentUser]);

  const activeGroup = groups[activeGroupIdx] || null;
  const activeStory = activeGroup?.stories?.[activeStoryIdx] || null;

  // Mark story viewed when opened
  useEffect(() => {
    if (!viewerOpen || !activeStory || !currentUser) return;
    apiFetch(`/api/stories/${activeStory.id}/view`, { method: 'POST' })
      .then((res) => {
        setGroups((prev) =>
          prev.map((g, gi) =>
            gi !== activeGroupIdx
              ? g
              : {
                  ...g,
                  stories: g.stories.map((s, si) =>
                    si !== activeStoryIdx ? s : { ...s, viewedByMe: true, viewsCount: res.viewsCount }
                  ),
                }
          )
        );
      })
      .catch(() => {});
  }, [viewerOpen, activeStory?.id, currentUser?.id]);

  // Auto-advance timer (min 15s, 30s with music/video, max 60s depending on content)
  useEffect(() => {
    if (!viewerOpen || paused || !activeStory) return;
    const durationSec = Math.min(60, Math.max(15, Number(activeStory.durationSec) || 15));
    const stepPer100ms = 100 / (durationSec * 10);
    setProgress(0);
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          goNext();
          return 0;
        }
        return prev + stepPer100ms;
      });
    }, 100);
    return () => clearInterval(interval);
  }, [viewerOpen, paused, activeGroupIdx, activeStoryIdx, activeStory?.durationSec, groups.length]);

  function openGroup(idx) {
    setActiveGroupIdx(idx);
    const firstUnviewed = groups[idx]?.stories?.findIndex((s) => !s.viewedByMe);
    setActiveStoryIdx(firstUnviewed >= 0 ? firstUnviewed : 0);
    setViewersList(null);
    setViewerOpen(true);
  }

  function goNext() {
    if (!activeGroup) return;
    if (activeStoryIdx + 1 < activeGroup.stories.length) {
      setActiveStoryIdx((i) => i + 1);
      setViewersList(null);
    } else if (activeGroupIdx + 1 < groups.length) {
      setActiveGroupIdx((g) => g + 1);
      setActiveStoryIdx(0);
      setViewersList(null);
    } else {
      setViewerOpen(false);
    }
  }

  function goPrev() {
    if (activeStoryIdx > 0) {
      setActiveStoryIdx((i) => i - 1);
      setViewersList(null);
    } else if (activeGroupIdx > 0) {
      const prevGroup = groups[activeGroupIdx - 1];
      setActiveGroupIdx((g) => g - 1);
      setActiveStoryIdx(Math.max(0, (prevGroup?.stories?.length || 1) - 1));
      setViewersList(null);
    }
  }

  async function handleUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const isVideo = file.type.startsWith('video/');
      if (isVideo) {
        const tempUrl = URL.createObjectURL(file);
        const vid = document.createElement('video');
        vid.preload = 'metadata';
        vid.onloadedmetadata = () => {
          const clamped = Math.min(60, Math.max(15, Math.round(vid.duration || 30)));
          setDetectedVideoDur(clamped);
          URL.revokeObjectURL(tempUrl);
        };
        vid.src = tempUrl;
      } else {
        setDetectedVideoDur(null);
      }

      const form = new FormData();
      form.append('media', file);
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      setStoryMediaUrl(data.url);
      setStoryMediaType(isVideo ? 'video' : 'image');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleCreateStory(e) {
    e.preventDefault();
    if (!storyMediaUrl && !storyOverlay.trim()) {
      return onToast?.('Add an image, video, or story text', 'error');
    }
    setCreating(true);
    try {
      const explicitDuration =
        storyDurationPref !== 'auto'
          ? Number(storyDurationPref)
          : storyMediaType === 'video' && detectedVideoDur
          ? detectedVideoDur
          : null;

      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaUrl: storyMediaUrl,
          mediaType: storyMediaType,
          durationSec: explicitDuration,
          bgGradient: storyGradient,
          textOverlay: storyOverlay,
          caption: storyCaption,
          music: storyMusic,
          visibility: storyVisibility,
        }),
      });
      setCreateOpen(false);
      setStoryMediaUrl('');
      setStoryMediaType('image');
      setDetectedVideoDur(null);
      setStoryDurationPref('auto');
      setStoryOverlay('');
      setStoryCaption('');
      setStoryMusic(null);
      await loadStories();
      onToast?.('Story shared for 24 hours');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleReact(emoji) {
    if (!currentUser) return onRequireAuth?.();
    if (!activeStory) return;
    try {
      await apiFetch(`/api/stories/${activeStory.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      onToast?.(`Sent ${emoji} reaction`);
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleLoadViewers() {
    if (!activeStory) return;
    setPaused(true);
    try {
      const data = await apiFetch(`/api/stories/${activeStory.id}/viewers`);
      setViewersList(data.viewers || []);
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleDeleteStory() {
    if (!activeStory) return;
    try {
      await apiFetch(`/api/stories/${activeStory.id}`, { method: 'DELETE' });
      setViewerOpen(false);
      await loadStories();
      onToast?.('Story deleted');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  return (
    <>
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-[#0A0E15] overflow-x-auto">
        <div className="flex items-center gap-3.5">
          {/* Add Story */}
          <button
            type="button"
            onClick={() => {
              if (!currentUser) return onRequireAuth?.();
              setCreateOpen(true);
            }}
            className="flex flex-col items-center gap-1.5 shrink-0 group"
          >
            <div className="relative w-14 h-14 rounded-full p-0.5 border-2 border-dashed border-indigo-400/60 group-hover:border-cyan-400 transition-colors">
              <img
                src={
                  currentUser?.avatarUrl ||
                  'https://api.dicebear.com/9.x/notionists/svg?seed=Story&backgroundColor=6366f1'
                }
                alt="Your Story"
                className="w-full h-full rounded-full object-cover"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-indigo-600 border-2 border-white dark:border-[#0A0E15] flex items-center justify-center text-white">
                <Plus className="w-3 h-3" />
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 max-w-[64px] truncate">
              Your Story
            </span>
          </button>

          {/* Creator Story Rings */}
          {groups.map((g, idx) => (
            <button
              key={g.author.id}
              type="button"
              onClick={() => openGroup(idx)}
              className="flex flex-col items-center gap-1.5 shrink-0 group"
            >
              <div
                className={`w-14 h-14 rounded-full p-[2.5px] transition-transform group-hover:scale-105 ${
                  g.hasUnviewed
                    ? 'bg-gradient-to-tr from-amber-400 via-pink-500 to-indigo-500'
                    : 'bg-slate-300 dark:bg-white/20'
                }`}
              >
                <div className="w-full h-full rounded-full p-0.5 bg-white dark:bg-[#0A0E15]">
                  <img
                    src={g.author.avatarUrl}
                    alt={g.author.displayName}
                    className="w-full h-full rounded-full object-cover"
                  />
                </div>
              </div>
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 max-w-[66px] truncate">
                {currentUser && g.author.id === currentUser.id ? 'My Story' : g.author.username}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Create Story Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateStory}
            className="w-full max-w-md rounded-2xl bg-[#0D1119] border border-white/10 overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Create 24h Story</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div
                className="relative h-56 rounded-2xl overflow-hidden flex items-center justify-center p-5 text-center border border-white/10"
                style={{ background: storyGradient }}
              >
                {storyMediaUrl && (
                  <img src={storyMediaUrl} alt="Story preview" className="absolute inset-0 w-full h-full object-cover" />
                )}
                {storyOverlay && (
                  <div className="relative z-10 px-4 py-2 rounded-xl bg-black/45 backdrop-blur-sm text-white font-bold text-base whitespace-pre-wrap">
                    {storyOverlay}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {GRADIENTS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setStoryGradient(g)}
                      className={`w-6 h-6 rounded-full border-2 ${
                        storyGradient === g ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ background: g }}
                    />
                  ))}
                </div>
                <input ref={fileRef} type="file" accept="image/*,video/*" onChange={handleUpload} className="hidden" />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                  {storyMediaUrl ? `Change (${storyMediaType})` : 'Photo / Video'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">Play Duration (15s–60s):</span>
                <div className="flex gap-1">
                  {['auto', 15, 30, 45, 60].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setStoryDurationPref(d)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${
                        storyDurationPref === d ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      {d === 'auto' ? 'Auto' : `${d}s`}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                value={storyOverlay}
                onChange={(e) => setStoryOverlay(e.target.value)}
                placeholder="Overlay text on story..."
                className="w-full px-3.5 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={storyCaption}
                onChange={(e) => setStoryCaption(e.target.value)}
                placeholder="Caption (optional)..."
                className="w-full px-3.5 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
              />

              {storyMusic ? (
                <MusicPlayerChip music={storyMusic} compact onRemove={() => setStoryMusic(null)} />
              ) : (
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-cyan-300 flex items-center justify-center gap-1.5"
                >
                  <Music2 className="w-3.5 h-3.5" /> Add Free Song / Spotify / YT Music
                </button>
              )}

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStoryVisibility((v) => (v === 'public' ? 'followers' : 'public'))}
                  className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  {storyVisibility === 'followers' ? 'Followers Only' : 'Public Story'}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl gemini-gradient text-white text-xs font-bold"
                >
                  {creating ? 'Sharing...' : 'Share Story'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Story Viewer Modal */}
      {viewerOpen && activeGroup && activeStory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-3">
          <div className="relative w-full max-w-[400px] h-[82vh] max-h-[720px] rounded-3xl overflow-hidden border border-white/15 shadow-2xl flex flex-col justify-between"
            style={{ background: activeStory.bgGradient }}
            onMouseDown={() => setPaused(true)}
            onMouseUp={() => setPaused(false)}
          >
            {activeStory.mediaUrl &&
              (activeStory.mediaType === 'video' ? (
                <video
                  src={activeStory.mediaUrl}
                  autoPlay
                  loop
                  playsInline
                  muted={Boolean(activeStory.music)}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : (
                <img
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || 'Story'}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ))}
            <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/80 pointer-events-none" />

            {/* Top Progress & Author */}
            <div className="relative z-20 p-4 space-y-3">
              <div className="flex gap-1">
                {activeGroup.stories.map((s, idx) => (
                  <div key={s.id} className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-100"
                      style={{
                        width: idx < activeStoryIdx ? '100%' : idx === activeStoryIdx ? `${progress}%` : '0%',
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <img
                    src={activeGroup.author.avatarUrl}
                    alt={activeGroup.author.displayName}
                    className="w-9 h-9 rounded-full border border-white/30"
                  />
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      {activeGroup.author.displayName}
                      <span className="text-[11px] font-normal text-white/70">
                        {timeAgo(activeStory.createdAt)} • {activeStory.durationSec || 15}s
                      </span>
                    </div>
                    <div className="text-[10px] text-white/70">@{activeGroup.author.username}</div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {currentUser && Number(currentUser.id) === Number(activeGroup.author.id) && (
                    <button
                      type="button"
                      onClick={handleDeleteStory}
                      className="p-1.5 rounded-full bg-black/40 text-white hover:text-rose-400"
                      title="Delete story"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopGlobalMusic();
                      setViewerOpen(false);
                    }}
                    className="p-1.5 rounded-full bg-black/40 text-white hover:bg-black/70"
                    aria-label="Close story"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Prev / Next Hit Areas */}
            <button
              type="button"
              onClick={goPrev}
              className="absolute left-2 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/35 text-white hover:bg-black/60"
              aria-label="Previous story"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              className="absolute right-2 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-black/35 text-white hover:bg-black/60"
              aria-label="Next story"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {/* Center Text Overlay */}
            <div className="relative z-10 px-6 text-center pointer-events-none">
              {activeStory.textOverlay && (
                <div className="inline-block px-4 py-3 rounded-2xl bg-black/50 backdrop-blur-md text-white font-bold text-lg whitespace-pre-wrap shadow-xl">
                  {activeStory.textOverlay}
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div className="relative z-20 p-4 space-y-3">
              {activeStory.music && (
                <MusicPlayerChip
                  key={`story-${activeStory.id}`}
                  music={activeStory.music}
                  compact
                  autoPlay={viewerOpen && !paused}
                />
              )}
              {activeStory.caption && (
                <p className="text-xs text-white/90 text-center bg-black/35 px-3 py-1.5 rounded-xl backdrop-blur-sm">
                  {activeStory.caption}
                </p>
              )}

              {currentUser && Number(currentUser.id) === Number(activeGroup.author.id) ? (
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleLoadViewers}
                    className="px-3 py-2 rounded-xl bg-black/50 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Eye className="w-4 h-4 text-cyan-400" />
                    {activeStory.viewsCount} views • {activeStory.reactionsCount} reactions
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex justify-center gap-2">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleReact(emoji)}
                        className="w-9 h-9 rounded-full bg-black/45 hover:bg-white/20 text-lg flex items-center justify-center transition-transform hover:scale-110"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyText.trim()) return;
                      if (!currentUser) return onRequireAuth?.();
                      setViewerOpen(false);
                      onReplyAsDm?.(activeGroup.author.username);
                      setReplyText('');
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={replyText}
                      onFocus={() => setPaused(true)}
                      onBlur={() => setPaused(false)}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={`Reply privately to @${activeGroup.author.username}...`}
                      className="flex-1 px-3.5 py-2 rounded-full bg-black/50 border border-white/25 text-xs text-white placeholder-white/60 focus:outline-none"
                    />
                    <button type="submit" className="p-2 rounded-full bg-indigo-600 text-white">
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}

              {viewersList && (
                <div className="p-3 rounded-2xl bg-[#0D1119]/95 border border-white/15 max-h-40 overflow-y-auto space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span>Story Viewers ({viewersList.length})</span>
                    <button type="button" onClick={() => { setViewersList(null); setPaused(false); }}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {viewersList.length === 0 ? (
                    <p className="text-[11px] text-slate-400">No viewers yet.</p>
                  ) : (
                    viewersList.map((v) => (
                      <div key={v.id} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <img src={v.avatarUrl} alt={v.displayName} className="w-6 h-6 rounded-full" />
                          <span className="text-white font-medium">@{v.username}</span>
                        </div>
                        <span>{v.reaction || <Heart className="w-3 h-3 text-slate-500" />}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <MusicPickerModal
        isOpen={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setStoryMusic(track)}
        onToast={onToast}
      />
    </>
  );
}
