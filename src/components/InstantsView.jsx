import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Heart,
  Loader2,
  MessageCircle,
  Music2,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { timeAgo } from '../utils/format';
import MusicPickerModal from './MusicPickerModal';
import MusicPlayerChip from './MusicPlayerChip';

export default function InstantsView({ currentUser, openCreateSignal = 0, onProfileClick, onRequireAuth, onToast }) {
  const [instants, setInstants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [audioTag, setAudioTag] = useState('Original Audio • NEXIS');
  const [music, setMusic] = useState(null);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState('card');
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);

  const [activeCommentsId, setActiveCommentsId] = useState(null);
  const [activeInstantId, setActiveInstantId] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const fileRef = useRef(null);
  const cardRefs = useRef(new Map());

  async function loadInstants() {
    setLoading(true);
    try {
      const data = await apiFetch('/api/instants');
      const list = data.instants || [];
      setInstants(list);
      if (list.length > 0) setActiveInstantId(list[0].id);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInstants();
  }, [currentUser?.id]);

  useEffect(() => {
    if (openCreateSignal > 0 && currentUser) {
      setCreateOpen(true);
    }
  }, [openCreateSignal, currentUser]);

  // Track which Instant/Reel is centered in viewport for Instagram-style autoplay
  useEffect(() => {
    if (!instants.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const id = Number(entry.target.getAttribute('data-instant-id'));
            if (id) setActiveInstantId(id);
          }
        }
      },
      { threshold: [0.6] }
    );
    cardRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [instants]);

  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('media', file);
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      setMediaUrl(data.url);
      setMediaType(file.type.startsWith('video/') ? 'video' : 'image');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!title.trim()) return onToast?.('Instant title is required', 'error');
    setCreating(true);
    try {
      const data = await apiFetch('/api/instants', {
        method: 'POST',
        body: JSON.stringify({ title, caption, audioTag, music, mediaUrl, mediaType }),
      });
      setInstants((prev) => [data.instant, ...prev]);
      setCreateOpen(false);
      setTitle('');
      setCaption('');
      setMusic(null);
      setMediaUrl('');
      setMediaType('card');
      onToast?.('Instant published!');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  async function toggleLike(inst) {
    if (!currentUser) return onRequireAuth?.();
    try {
      const data = await apiFetch(`/api/instants/${inst.id}/like`, { method: 'POST' });
      setInstants((prev) =>
        prev.map((x) => (x.id === inst.id ? { ...x, likedByMe: data.liked, likesCount: data.likesCount } : x))
      );
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function openComments(instId) {
    if (activeCommentsId === instId) {
      setActiveCommentsId(null);
      return;
    }
    setActiveCommentsId(instId);
    try {
      const data = await apiFetch(`/api/instants/${instId}/comments`);
      setComments(data.comments || []);
    } catch {
      setComments([]);
    }
  }

  async function submitComment(e, instId) {
    e.preventDefault();
    if (!currentUser) return onRequireAuth?.();
    if (!commentText.trim()) return;
    try {
      const data = await apiFetch(`/api/instants/${instId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentText }),
      });
      setComments((prev) => [...prev, data.comment]);
      setCommentText('');
      setInstants((prev) =>
        prev.map((x) => (x.id === instId ? { ...x, commentsCount: data.commentsCount } : x))
      );
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function deleteInstant(id) {
    try {
      await apiFetch(`/api/instants/${id}`, { method: 'DELETE' });
      setInstants((prev) => prev.filter((i) => i.id !== id));
      onToast?.('Instant deleted');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  return (
    <div>
      <div className="p-4 border-b border-slate-200 dark:border-white/10 sticky top-0 z-10 backdrop-blur-xl bg-white/85 dark:bg-[#07090E]/85 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Zap className="w-5 h-5 text-pink-400" />
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">Instants</h1>
            <p className="text-xs text-slate-500">Short-form reels, quick demos & live moments</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!currentUser) return onRequireAuth?.();
            setCreateOpen(true);
          }}
          className="px-3.5 py-2 rounded-xl gemini-gradient text-white text-xs font-bold flex items-center gap-1.5 shadow-lg"
        >
          <Plus className="w-3.5 h-3.5" /> Create Instant
        </button>
      </div>

      {loading ? (
        <div className="p-12 flex justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : (
        <div className="p-4 space-y-6 flex flex-col items-center snap-y snap-mandatory">
          {instants.map((inst) => (
            <div
              key={inst.id}
              data-instant-id={inst.id}
              ref={(el) => {
                if (el) cardRefs.current.set(inst.id, el);
                else cardRefs.current.delete(inst.id);
              }}
              className="w-full max-w-[400px] snap-center rounded-3xl overflow-hidden border border-slate-200 dark:border-white/15 shadow-2xl relative"
              style={{ background: inst.bgGradient }}
            >
              {/* Visual Stage */}
              <div className="relative h-[500px] flex flex-col justify-between p-5">
                {inst.mediaType === 'video' && inst.mediaUrl ? (
                  <video
                    src={inst.mediaUrl}
                    controls
                    loop
                    playsInline
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : inst.mediaUrl ? (
                  <img
                    src={inst.mediaUrl}
                    alt={inst.title}
                    className="absolute inset-0 w-full h-full object-cover opacity-85"
                  />
                ) : null}

                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/45 pointer-events-none" />

                {/* Top bar */}
                <div className="relative z-10 flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-md text-[11px] font-semibold text-white flex items-center gap-1">
                    <Zap className="w-3 h-3 text-pink-400" /> Instant • {inst.durationSec}s
                  </span>
                  {currentUser && Number(currentUser.id) === Number(inst.author.id) && (
                    <button
                      type="button"
                      onClick={() => deleteInstant(inst.id)}
                      className="p-2 rounded-full bg-black/50 text-white hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Center card headline if card mode */}
                {!inst.mediaUrl && (
                  <div className="relative z-10 text-center px-3">
                    <h2 className="text-2xl font-extrabold text-white drop-shadow-lg">{inst.title}</h2>
                  </div>
                )}

                {/* Bottom Metadata + Right Action Column */}
                <div className="relative z-10 flex items-end justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <button
                      type="button"
                      onClick={() => onProfileClick?.(inst.author.username)}
                      className="flex items-center gap-2 text-left"
                    >
                      <img
                        src={inst.author.avatarUrl}
                        alt={inst.author.displayName}
                        className="w-9 h-9 rounded-full border-2 border-white/40"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white flex items-center gap-1">
                          {inst.author.displayName}
                          {inst.author.verified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400" />}
                        </div>
                        <div className="text-[11px] text-white/70">@{inst.author.username} • {timeAgo(inst.createdAt)}</div>
                      </div>
                    </button>
                    <div className="text-sm font-bold text-white">{inst.title}</div>
                    {inst.caption && <p className="text-xs text-white/85 line-clamp-2">{inst.caption}</p>}
                    {inst.music ? (
                      <MusicPlayerChip
                        music={inst.music}
                        compact
                        autoPlay={activeInstantId === inst.id}
                      />
                    ) : (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-md text-[11px] text-white">
                        <Music2 className="w-3 h-3 animate-pulse" />
                        <span className="truncate max-w-[200px]">{inst.audioTag}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-center gap-3 shrink-0 pb-1">
                    <button
                      type="button"
                      onClick={() => toggleLike(inst)}
                      className="flex flex-col items-center gap-1 text-white"
                    >
                      <span className="p-2.5 rounded-full bg-black/50 backdrop-blur-md hover:bg-rose-500/30">
                        <Heart className={`w-5 h-5 ${inst.likedByMe ? 'fill-rose-500 text-rose-500' : ''}`} />
                      </span>
                      <span className="text-[11px] font-bold">{inst.likesCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openComments(inst.id)}
                      className="flex flex-col items-center gap-1 text-white"
                    >
                      <span className="p-2.5 rounded-full bg-black/50 backdrop-blur-md hover:bg-cyan-500/30">
                        <MessageCircle className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-bold">{inst.commentsCount}</span>
                    </button>
                  </div>
                </div>
              </div>

              {activeCommentsId === inst.id && (
                <div className="p-4 bg-[#0D1119] border-t border-white/10 space-y-2.5">
                  <div className="max-h-36 overflow-y-auto space-y-2">
                    {comments.length === 0 ? (
                      <p className="text-xs text-slate-400">No comments yet.</p>
                    ) : (
                      comments.map((c) => (
                        <div key={c.id} className="text-xs text-slate-200">
                          <strong className="text-white">@{c.author.username}</strong> {c.content}
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={(e) => submitComment(e, inst.id)} className="flex gap-2">
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add a comment..."
                      className="flex-1 px-3 py-1.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs">
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl bg-[#0D1119] border border-white/10 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Create Instant</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Instant title (e.g., 30s React Architecture Tip)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
            />
            <textarea
              rows={2}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Caption & #hashtags..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white resize-none"
            />
            {music ? (
              <MusicPlayerChip music={music} compact onRemove={() => setMusic(null)} />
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
              <input ref={fileRef} type="file" accept="image/*,video/*" onChange={handleFileUpload} className="hidden" />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {mediaUrl ? `Uploaded (${mediaType})` : 'Upload Image / Video'}
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl gemini-gradient text-white text-xs font-bold"
              >
                {creating ? 'Publishing...' : 'Publish Instant'}
              </button>
            </div>
          </form>
        </div>
      )}
      <MusicPickerModal
        isOpen={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setMusic(track)}
        onToast={onToast}
      />
    </div>
  );
}
