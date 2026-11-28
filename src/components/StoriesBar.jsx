import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Music2,
  Pause,
  Play,
  Plus,
  Send,
  Star,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { timeAgo } from '../utils/format';
import MusicPickerModal from './MusicPickerModal';
import MusicPlayerChip, { stopGlobalMusic } from './MusicPlayerChip';

const GRADIENTS = [
  'linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%)',
  'linear-gradient(135deg, #f59e0b 0%, #ec4899 55%, #6366f1 100%)',
  'linear-gradient(135deg, #064e3b 0%, #0284c7 100%)',
  'linear-gradient(135deg, #7c2d12 0%, #be185d 100%)',
  'linear-gradient(135deg, #111827 0%, #312e81 100%)',
];

const TEXT_STYLES = {
  classic: 'font-bold text-lg bg-black/55 backdrop-blur-md px-4 py-2.5 rounded-2xl',
  modern: 'font-extrabold tracking-tight text-xl uppercase bg-white text-black px-4 py-2 rounded-xl shadow-xl',
  neon: 'font-extrabold text-xl text-cyan-300 drop-shadow-[0_0_12px_rgba(34,211,238,0.9)]',
  typewriter: 'font-mono text-base bg-black/80 px-4 py-2.5 rounded-lg border border-white/20',
};

const QUICK_EMOJIS = ['❤️', '🔥', '👏', '😂', '😮', '😍'];

export default function StoriesBar({ currentUser, openCreateSignal = 0, onRequireAuth, onReplyAsDm, onToast }) {
  const [groups, setGroups] = useState([]);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [activeGroupIdx, setActiveGroupIdx] = useState(0);
  const [activeStoryIdx, setActiveStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);

  const [viewersList, setViewersList] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [likedLocal, setLikedLocal] = useState(false);

  // Create Story Modal (Instagram Story Studio)
  const [createOpen, setCreateOpen] = useState(false);
  const [storyMediaUrl, setStoryMediaUrl] = useState('');
  const [storyMediaType, setStoryMediaType] = useState('image');
  const [storyDurationPref, setStoryDurationPref] = useState('auto'); // 'auto' | 15 | 30 | 45 | 60
  const [detectedVideoDur, setDetectedVideoDur] = useState(null);
  const [storyGradient, setStoryGradient] = useState(GRADIENTS[0]);
  const [storyOverlay, setStoryOverlay] = useState('');
  const [textStyle, setTextStyle] = useState('classic');
  const [storyCaption, setStoryCaption] = useState('');
  const [storyMusic, setStoryMusic] = useState(null);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [storyVisibility, setStoryVisibility] = useState('public'); // 'public' | 'followers' | 'close_friends'

  // Instagram Interactive Stickers
  const [showPollEditor, setShowPollEditor] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionA, setPollOptionA] = useState('Yes 🔥');
  const [pollOptionB, setPollOptionB] = useState('No 👀');
  const [stickerLocation, setStickerLocation] = useState('');
  const [stickerLink, setStickerLink] = useState('');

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

  useEffect(() => {
    setLikedLocal(false);
  }, [activeStory?.id]);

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

  // Auto-advance timer (min 15s, 30s with music/video, max 60s)
  useEffect(() => {
    if (!viewerOpen || paused || !activeGroup) return;
    setProgress(0);
    const durationSec = Math.min(60, Math.max(15, Number(activeStory?.durationSec) || 15));
    const stepMs = 100;
    const increment = 100 / ((durationSec * 1000) / stepMs);

    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev + increment >= 100) {
          clearInterval(interval);
          goNext();
          return 100;
        }
        return prev + increment;
      });
    }, stepMs);

    return () => clearInterval(interval);
  }, [viewerOpen, activeGroupIdx, activeStoryIdx, paused, activeStory?.durationSec]);

  function openGroup(idx) {
    setActiveGroupIdx(idx);
    setActiveStoryIdx(0);
    setViewersList(null);
    setPaused(false);
    setViewerOpen(true);
  }

  function goNext() {
    if (!activeGroup) return;
    setViewersList(null);
    if (activeStoryIdx + 1 < activeGroup.stories.length) {
      setActiveStoryIdx((i) => i + 1);
    } else if (activeGroupIdx + 1 < groups.length) {
      setActiveGroupIdx((g) => g + 1);
      setActiveStoryIdx(0);
    } else {
      stopGlobalMusic();
      setViewerOpen(false);
    }
  }

  function goPrev() {
    setViewersList(null);
    if (activeStoryIdx > 0) {
      setActiveStoryIdx((i) => i - 1);
    } else if (activeGroupIdx > 0) {
      const prevGroup = groups[activeGroupIdx - 1];
      setActiveGroupIdx((g) => g - 1);
      setActiveStoryIdx(Math.max(0, prevGroup.stories.length - 1));
    }
  }

  async function handleFilePick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    setUploading(true);
    try {
      if (isVideo) {
        const objUrl = URL.createObjectURL(file);
        const vid = document.createElement('video');
        vid.preload = 'metadata';
        vid.onloadedmetadata = () => {
          const d = Math.round(vid.duration || 30);
          setDetectedVideoDur(Math.min(60, Math.max(15, d)));
          URL.revokeObjectURL(objUrl);
        };
        vid.src = objUrl;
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

  function computeTargetDuration() {
    if (storyDurationPref !== 'auto') return Number(storyDurationPref);
    if (storyMusic?.clipDurationSec) return Math.min(60, Math.max(15, Number(storyMusic.clipDurationSec)));
    if (storyMusic) return 30;
    if (storyMediaType === 'video') return detectedVideoDur || 30;
    if (storyOverlay.length > 80 || storyCaption.length > 80) return 25;
    return 15;
  }

  async function handleCreateStory(e) {
    e.preventDefault();
    const hasPoll = showPollEditor && pollQuestion.trim();
    if (!storyMediaUrl && !storyOverlay.trim() && !hasPoll) {
      onToast?.('Add a photo/video, text overlay, or poll sticker for your story', 'error');
      return;
    }
    setCreating(true);
    try {
      const durationSec = computeTargetDuration();
      const stickers = {
        textStyle,
        location: stickerLocation.trim(),
        link: stickerLink.trim(),
        poll: hasPoll
          ? {
              question: pollQuestion.trim(),
              options: [pollOptionA.trim() || 'Yes', pollOptionB.trim() || 'No'],
            }
          : null,
      };
      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaUrl: storyMediaUrl,
          mediaType: storyMediaType,
          durationSec,
          bgGradient: storyGradient,
          textOverlay: storyOverlay,
          caption: storyCaption,
          music: storyMusic,
          stickers,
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
      setShowPollEditor(false);
      setPollQuestion('');
      setStickerLocation('');
      setStickerLink('');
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
    if (emoji === '❤️') setLikedLocal(true);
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

  async function handlePollVote(optionIndex) {
    if (!currentUser) return onRequireAuth?.();
    if (!activeStory) return;
    try {
      const res = await apiFetch(`/api/stories/${activeStory.id}/poll-vote`, {
        method: 'POST',
        body: JSON.stringify({ optionIndex }),
      });
      setGroups((prev) =>
        prev.map((g, gi) =>
          gi !== activeGroupIdx
            ? g
            : {
                ...g,
                stories: g.stories.map((s, si) =>
                  si !== activeStoryIdx ? s : { ...s, pollResults: res.pollResults }
                ),
              }
        )
      );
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
            data-testid="add-story-btn"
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
          {groups.map((g, idx) => {
            const ringClass = g.hasUnviewed
              ? g.hasCloseFriends
                ? 'bg-gradient-to-tr from-emerald-400 to-green-500'
                : 'bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600'
              : 'bg-slate-300 dark:bg-white/20';
            return (
              <button
                key={g.author.id}
                type="button"
                onClick={() => openGroup(idx)}
                className="flex flex-col items-center gap-1.5 shrink-0 group"
              >
                <div className={`w-14 h-14 rounded-full p-[2.5px] transition-transform group-hover:scale-105 ${ringClass}`}>
                  <div className="w-full h-full rounded-full p-0.5 bg-white dark:bg-[#0A0E15]">
                    <img
                      src={g.author.avatarUrl}
                      alt={g.author.displayName}
                      className="w-full h-full rounded-full object-cover"
                    />
                  </div>
                </div>
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 max-w-[64px] truncate">
                  {currentUser && Number(g.author.id) === Number(currentUser.id)
                    ? 'My Story'
                    : g.author.displayName.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Instagram Story Creator Studio Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
          <form
            onSubmit={handleCreateStory}
            className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[#0D1119] border border-white/10 overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-2"
          >
            {/* Left Live 9:16 Story Preview */}
            <div
              className="relative min-h-[380px] md:min-h-[520px] flex flex-col justify-between p-4 overflow-hidden select-none"
              style={{ background: storyGradient }}
            >
              {storyMediaUrl && storyMediaType === 'video' && (
                <video
                  src={storyMediaUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              {storyMediaUrl && storyMediaType !== 'video' && (
                <img src={storyMediaUrl} alt="Story preview" className="absolute inset-0 w-full h-full object-cover" />
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/65" />

              {/* Preview Top Bar */}
              <div className="relative z-10 flex items-center justify-between text-white text-xs">
                <span className="px-2.5 py-1 rounded-full bg-black/45 backdrop-blur font-semibold">
                  Live Preview • {computeTargetDuration()}s
                </span>
                {storyVisibility === 'close_friends' && (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500 text-white font-bold flex items-center gap-1">
                    <Star className="w-3 h-3 fill-white" /> Close Friends
                  </span>
                )}
              </div>

              {/* Preview Center Overlay & Stickers */}
              <div className="relative z-10 flex flex-col items-center justify-center gap-3 text-center my-auto">
                {storyOverlay && (
                  <div className={`text-white whitespace-pre-wrap max-w-full ${TEXT_STYLES[textStyle]}`}>
                    {storyOverlay}
                  </div>
                )}

                {showPollEditor && pollQuestion.trim() && (
                  <div className="w-full max-w-[240px] rounded-2xl bg-white text-slate-900 p-3 shadow-2xl space-y-2">
                    <div className="text-xs font-extrabold text-center">{pollQuestion}</div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold">
                      <div className="py-2 px-2 rounded-xl bg-indigo-50 text-indigo-700 text-center truncate">
                        {pollOptionA || 'Yes'}
                      </div>
                      <div className="py-2 px-2 rounded-xl bg-rose-50 text-rose-700 text-center truncate">
                        {pollOptionB || 'No'}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap justify-center gap-1.5">
                  {stickerLocation.trim() && (
                    <span className="px-2.5 py-1 rounded-full bg-white text-slate-900 text-[11px] font-bold flex items-center gap-1 shadow">
                      <MapPin className="w-3 h-3 text-rose-500" /> {stickerLocation}
                    </span>
                  )}
                  {stickerLink.trim() && (
                    <span className="px-2.5 py-1 rounded-full bg-white text-indigo-700 text-[11px] font-bold flex items-center gap-1 shadow">
                      <Link2 className="w-3 h-3" /> {stickerLink.replace(/^https?:\/\//, '')}
                    </span>
                  )}
                </div>
              </div>

              {/* Preview Bottom */}
              <div className="relative z-10 space-y-1.5">
                {storyMusic && (
                  <div className="px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur text-white text-[11px] flex items-center gap-1.5">
                    <Music2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="truncate font-semibold">{storyMusic.title}</span>
                    <span className="text-slate-300 truncate">• {storyMusic.artist}</span>
                  </div>
                )}
                {storyCaption && (
                  <p className="text-[11px] text-white/90 text-center bg-black/45 px-2.5 py-1 rounded-lg">
                    {storyCaption}
                  </p>
                )}
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex flex-col justify-between p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-sm font-extrabold text-white">Create Instagram Story</h2>
                <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 overflow-y-auto pr-1">
                {/* Media + Background */}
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
                  <input ref={fileRef} type="file" accept="image/*,video/*" onChange={handleFilePick} className="hidden" />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                    {storyMediaUrl ? 'Replace Media' : 'Photo / Video'}
                  </button>
                </div>

                {/* Text Overlay + Style */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                      <Type className="w-3 h-3" /> Text Style
                    </span>
                    <div className="flex gap-1">
                      {Object.keys(TEXT_STYLES).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setTextStyle(st)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold capitalize ${
                            textStyle === st ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={storyOverlay}
                    onChange={(e) => setStoryOverlay(e.target.value)}
                    placeholder="Type text for your story..."
                    className="w-full px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white resize-none"
                    data-testid="story-overlay-input"
                  />
                </div>

                {/* Interactive Stickers Toolbar */}
                <div className="space-y-2 p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-300">Interactive Stickers</span>
                    <button
                      type="button"
                      onClick={() => setShowPollEditor((v) => !v)}
                      data-testid="story-poll-toggle"
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                        showPollEditor ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      <BarChart2 className="w-3 h-3" /> {showPollEditor ? 'Poll Added' : '+ Poll'}
                    </button>
                  </div>

                  {showPollEditor && (
                    <div className="space-y-1.5 pt-1">
                      <input
                        type="text"
                        value={pollQuestion}
                        onChange={(e) => setPollQuestion(e.target.value)}
                        placeholder="Ask a poll question..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white"
                        data-testid="story-poll-question"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={pollOptionA}
                          onChange={(e) => setPollOptionA(e.target.value)}
                          placeholder="Option 1"
                          className="px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={pollOptionB}
                          onChange={(e) => setPollOptionB(e.target.value)}
                          placeholder="Option 2"
                          className="px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={stickerLocation}
                      onChange={(e) => setStickerLocation(e.target.value)}
                      placeholder="📍 Location sticker"
                      className="px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={stickerLink}
                      onChange={(e) => setStickerLink(e.target.value)}
                      placeholder="🔗 Link sticker URL"
                      className="px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white"
                    />
                  </div>
                </div>

                {/* Music */}
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-cyan-300 flex items-center justify-center gap-1.5"
                >
                  <Music2 className="w-3.5 h-3.5" />
                  {storyMusic ? `Music: ${storyMusic.title} (${storyMusic.clipDurationSec || 30}s)` : 'Add Music Sticker (30s)'}
                </button>

                {/* Duration & Audience */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-400 mb-1">Duration (15s–60s)</label>
                    <select
                      value={storyDurationPref}
                      onChange={(e) => setStoryDurationPref(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                    >
                      <option value="auto">Auto ({computeTargetDuration()}s)</option>
                      <option value="15">15s</option>
                      <option value="30">30s</option>
                      <option value="45">45s</option>
                      <option value="60">60s</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-400 mb-1">Share To</label>
                    <select
                      value={storyVisibility}
                      onChange={(e) => setStoryVisibility(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                      data-testid="story-visibility-select"
                    >
                      <option value="public">Your Story (Public)</option>
                      <option value="followers">Followers Only</option>
                      <option value="close_friends">Close Friends ★</option>
                    </select>
                  </div>
                </div>

                <input
                  type="text"
                  value={storyCaption}
                  onChange={(e) => setStoryCaption(e.target.value)}
                  placeholder="Optional caption..."
                  className="w-full px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                data-testid="share-story-submit"
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
              >
                {creating ? 'Sharing...' : storyVisibility === 'close_friends' ? 'Share to Close Friends' : 'Share to Story'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Instagram Fullscreen Story Viewer */}
      {viewerOpen && activeGroup && activeStory && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-2 sm:p-4">
          <div
            className="relative w-full max-w-sm h-[86vh] max-h-[740px] rounded-3xl overflow-hidden shadow-2xl border border-white/15 flex flex-col justify-between select-none"
            style={{ background: activeStory.bgGradient }}
            onMouseDown={() => setPaused(true)}
            onMouseUp={() => {
              if (!viewersList) setPaused(false);
            }}
            onTouchStart={() => setPaused(true)}
            onTouchEnd={() => {
              if (!viewersList) setPaused(false);
            }}
          >
            {activeStory.mediaUrl && activeStory.mediaType === 'video' && (
              <video
                key={`story-vid-${activeStory.id}`}
                src={activeStory.mediaUrl}
                autoPlay
                muted={muted}
                playsInline
                loop
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            {activeStory.mediaUrl && activeStory.mediaType !== 'video' && (
              <img
                src={activeStory.mediaUrl}
                alt="Story"
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/75" />

            {/* Top Progress Segments & Author Header */}
            <div className="relative z-20 p-3.5 space-y-2.5" onMouseDown={(e) => e.stopPropagation()}>
              <div className="flex gap-1">
                {activeGroup.stories.map((st, sIdx) => {
                  const pct = sIdx < activeStoryIdx ? 100 : sIdx === activeStoryIdx ? progress : 0;
                  return (
                    <div key={st.id} className="flex-1 h-0.5 rounded-full bg-white/30 overflow-hidden">
                      <div className="h-full bg-white transition-all duration-100" style={{ width: `${pct}%` }} />
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={activeGroup.author.avatarUrl}
                    alt={activeGroup.author.displayName}
                    className="w-8 h-8 rounded-full border border-white/40 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0">
                      <span className="truncate">@{activeGroup.author.username}</span>
                      {activeStory.visibility === 'close_friends' && (
                        <span className="px-1.5 py-0.5 rounded-md bg-emerald-500 text-white text-[9px] font-extrabold shrink-0">
                          Close Friends
                        </span>
                      )}
                      {activeStory.visibility === 'followers' && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                    </div>
                    <div className="text-[10px] text-white/75">
                      {timeAgo(activeStory.createdAt)} • {activeStory.durationSec || 15}s
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPaused((p) => !p)}
                    className="p-1.5 rounded-full bg-black/40 text-white hover:bg-black/70"
                    title={paused ? 'Play' : 'Pause'}
                  >
                    {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    className="p-1.5 rounded-full bg-black/40 text-white hover:bg-black/70"
                    title={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                  {currentUser && Number(currentUser.id) === Number(activeGroup.author.id) && (
                    <button
                      type="button"
                      onClick={handleDeleteStory}
                      className="p-1.5 rounded-full bg-black/40 text-white hover:text-rose-400"
                      title="Delete story"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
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

            {/* Tap Left / Right Canvas Navigation */}
            <div className="absolute inset-y-16 inset-x-0 z-10 flex">
              <div className="w-1/3 h-full cursor-pointer" onClick={goPrev} aria-label="Previous story zone" />
              <div className="w-2/3 h-full cursor-pointer" onClick={goNext} aria-label="Next story zone" />
            </div>

            <button
              type="button"
              onClick={goPrev}
              className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 p-1.5 rounded-full bg-black/35 text-white hover:bg-black/60"
              aria-label="Previous story"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goNext}
              className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 p-1.5 rounded-full bg-black/35 text-white hover:bg-black/60"
              aria-label="Next story"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Center Text Overlay & Interactive Stickers */}
            <div
              className="relative z-20 px-6 flex flex-col items-center justify-center gap-3 text-center my-auto pointer-events-none"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {activeStory.textOverlay && (
                <div
                  className={`inline-block text-white whitespace-pre-wrap shadow-xl ${
                    TEXT_STYLES[activeStory.stickers?.textStyle] || TEXT_STYLES.classic
                  }`}
                >
                  {activeStory.textOverlay}
                </div>
              )}

              {activeStory.stickers?.poll?.question && (
                <div className="pointer-events-auto w-full max-w-[250px] rounded-2xl bg-white text-slate-900 p-3.5 shadow-2xl space-y-2.5">
                  <div className="text-xs font-extrabold">{activeStory.stickers.poll.question}</div>
                  <div className="space-y-1.5">
                    {activeStory.stickers.poll.options.map((opt, idx) => {
                      const pr = activeStory.pollResults;
                      const voted = pr?.myVote !== null && pr?.myVote !== undefined;
                      const pct =
                        voted && pr.total > 0 ? Math.round(((pr.counts?.[idx] || 0) / pr.total) * 100) : 0;
                      const isMine = pr?.myVote === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handlePollVote(idx)}
                          data-testid={`poll-option-${idx}`}
                          className={`relative w-full overflow-hidden rounded-xl border text-left px-3 py-2 text-xs font-bold transition-colors ${
                            isMine ? 'border-indigo-600 text-indigo-800' : 'border-slate-200 text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          {voted && (
                            <span
                              className="absolute inset-y-0 left-0 bg-indigo-500/20 transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          )}
                          <span className="relative z-10 flex items-center justify-between">
                            <span>{opt}</span>
                            {voted && <span>{pct}%</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-1.5 pointer-events-auto">
                {activeStory.stickers?.location && (
                  <span className="px-2.5 py-1 rounded-full bg-white text-slate-900 text-[11px] font-bold flex items-center gap-1 shadow">
                    <MapPin className="w-3 h-3 text-rose-500" /> {activeStory.stickers.location}
                  </span>
                )}
                {activeStory.stickers?.link && (
                  <a
                    href={
                      /^https?:\/\//i.test(activeStory.stickers.link)
                        ? activeStory.stickers.link
                        : `https://${activeStory.stickers.link}`
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-full bg-white text-indigo-700 text-[11px] font-bold flex items-center gap-1 shadow hover:underline"
                  >
                    <Link2 className="w-3 h-3" /> {activeStory.stickers.link.replace(/^https?:\/\//, '')}
                  </a>
                )}
              </div>
            </div>

            {/* Bottom Controls */}
            <div className="relative z-20 p-4 space-y-2.5" onMouseDown={(e) => e.stopPropagation()}>
              {activeStory.music && !muted && (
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
                    className="px-3.5 py-2 rounded-full bg-black/55 border border-white/15 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Eye className="w-4 h-4 text-cyan-400" />
                    Seen by {activeStory.viewsCount} • {activeStory.reactionsCount} reactions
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
                        className="w-8 h-8 rounded-full bg-black/45 hover:bg-white/20 text-base flex items-center justify-center transition-transform hover:scale-110"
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
                      placeholder={`Send message...`}
                      className="flex-1 px-4 py-2 rounded-full bg-black/50 border border-white/30 text-xs text-white placeholder-white/70 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleReact('❤️')}
                      className={`p-2 rounded-full transition-transform hover:scale-110 ${
                        likedLocal ? 'text-rose-500' : 'text-white'
                      }`}
                      aria-label="Like story"
                    >
                      <Heart className={`w-5 h-5 ${likedLocal ? 'fill-rose-500' : ''}`} />
                    </button>
                    <button type="submit" className="p-2 rounded-full bg-indigo-600 text-white" aria-label="Send reply">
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
      />
    </>
  );
}
