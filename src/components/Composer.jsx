import React, { useEffect, useRef, useState } from 'react';
import { Globe, Hash, ImagePlus, Loader2, Lock, Music2, Send, Sparkles, Wand2, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import MusicPickerModal from './MusicPickerModal';
import MusicPlayerChip from './MusicPlayerChip';

const TONES = [
  { id: 'insightful', label: 'Insightful' },
  { id: 'technical', label: 'Technical' },
  { id: 'witty', label: 'Witty' },
  { id: 'concise', label: 'Concise' },
];

export default function Composer({ user, initialDraft = '', onPostCreated, onRequireAuth, onToast }) {
  const [content, setContent] = useState(initialDraft);
  const [visibility, setVisibility] = useState('public');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaMime, setMediaMime] = useState('');
  const [mediaAlt, setMediaAlt] = useState('');
  const [music, setMusic] = useState(null);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [posting, setPosting] = useState(false);

  // Gemini AI Composer Copilot state
  const [showGeminiBox, setShowGeminiBox] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTone, setAiTone] = useState('insightful');
  const [aiLoading, setAiLoading] = useState('');
  const [geminiUsed, setGeminiUsed] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (initialDraft) {
      setContent(initialDraft);
      setGeminiUsed(true);
    }
  }, [initialDraft]);

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      onRequireAuth?.();
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('media', file);
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      setMediaUrl(data.url);
      setMediaMime(data.mimeType || file.type);
      onToast?.('Image uploaded');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleGeminiCompose(useExisting = false) {
    if (!user) return onRequireAuth?.();
    if (!useExisting && !aiPrompt.trim()) {
      onToast?.('Enter a topic or idea for Gemini to draft', 'error');
      return;
    }
    setAiLoading('compose');
    try {
      const data = await apiFetch('/api/gemini/compose', {
        method: 'POST',
        body: JSON.stringify({
          prompt: aiPrompt,
          tone: aiTone,
          existingDraft: useExisting ? content : '',
        }),
      });
      setContent(data.text);
      setGeminiUsed(true);
      setShowGeminiBox(false);
      onToast?.(`Drafted with Gemini (${data.mode === 'live' ? 'Live 2.5 Flash' : 'Smart Assistant'})`);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setAiLoading('');
    }
  }

  async function handleSuggestHashtags() {
    if (!user) return onRequireAuth?.();
    if (!content.trim()) return onToast?.('Write some text first so Gemini can suggest tags', 'error');
    setAiLoading('tags');
    try {
      const data = await apiFetch('/api/gemini/hashtags', {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      const existingLower = content.toLowerCase();
      const newTags = (data.tags || [])
        .map((t) => `#${t}`)
        .filter((tag) => !existingLower.includes(tag));
      if (newTags.length) {
        setContent((prev) => `${prev.trim()} ${newTags.join(' ')}`.trim());
      }
      onToast?.(`Added ${newTags.length} Gemini hashtags`);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setAiLoading('');
    }
  }

  async function handleGenerateAltText() {
    if (!user) return onRequireAuth?.();
    if (!mediaUrl) return;
    setAiLoading('alt');
    try {
      const data = await apiFetch('/api/gemini/alt-text', {
        method: 'POST',
        body: JSON.stringify({ mediaUrl, mimeType: mediaMime, context: content }),
      });
      setMediaAlt(data.altText || '');
      onToast?.('Generated accessible alt-text with Gemini');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setAiLoading('');
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!user) return onRequireAuth?.();
    if (!content.trim() && !mediaUrl && !music) return;
    setPosting(true);
    try {
      const data = await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content,
          mediaUrl,
          mediaAlt,
          music,
          visibility,
          geminiGenerated: geminiUsed,
        }),
      });
      setContent('');
      setMediaUrl('');
      setMediaAlt('');
      setMusic(null);
      setGeminiUsed(false);
      setAiPrompt('');
      onPostCreated?.(data.post);
      onToast?.('Published to NEXIS');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setPosting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="p-4 border-b border-white/10 dark:border-white/10 bg-[#0D1119]/70 dark:bg-[#0D1119]/70"
    >
      <div className="flex gap-3">
        <img
          src={user?.avatarUrl || 'https://api.dicebear.com/9.x/notionists/svg?seed=Guest&backgroundColor=6366f1'}
          alt={user?.displayName || 'Guest'}
          className="w-10 h-10 rounded-full object-cover bg-indigo-500/20 border border-white/10 shrink-0"
        />
        <div className="flex-1 min-w-0 space-y-3">
          <textarea
            rows={3}
            value={content}
            onFocus={() => {
              if (!user) onRequireAuth?.();
            }}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              user
                ? "What's happening in your world? Use #hashtags, @mentions, or Draft with Gemini..."
                : 'Sign in to post on NEXIS...'
            }
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none"
            maxLength={1000}
          />

          {showGeminiBox && (
            <div className="p-3 rounded-xl gemini-border space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Gemini Post Copilot
                </span>
                <button
                  type="button"
                  onClick={() => setShowGeminiBox(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Topic or rough idea (e.g., Launching JWT refresh rotation in Node.js)"
                className="w-full px-3 py-2 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {TONES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAiTone(t.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        aiTone === t.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  {content.trim() && (
                    <button
                      type="button"
                      disabled={Boolean(aiLoading)}
                      onClick={() => handleGeminiCompose(true)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-cyan-400" />
                      Enhance Draft
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(aiLoading)}
                    onClick={() => handleGeminiCompose(false)}
                    className="px-3 py-1.5 rounded-lg gemini-gradient text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm"
                  >
                    {aiLoading === 'compose' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Generate
                  </button>
                </div>
              </div>
            </div>
          )}

          {mediaUrl && (
            <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#07090E]">
              <img src={mediaUrl} alt={mediaAlt || 'Uploaded preview'} className="w-full max-h-80 object-cover" />
              <button
                type="button"
                onClick={() => { setMediaUrl(''); setMediaAlt(''); }}
                className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-black/70 text-white hover:bg-black"
                aria-label="Remove media"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="p-2.5 border-t border-white/10 flex items-center gap-2 bg-[#0D1119]/90">
                <input
                  type="text"
                  value={mediaAlt}
                  onChange={(e) => setMediaAlt(e.target.value)}
                  placeholder="Add accessible alt text..."
                  className="flex-1 bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={aiLoading === 'alt'}
                  onClick={handleGenerateAltText}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-semibold flex items-center gap-1 shrink-0"
                >
                  {aiLoading === 'alt' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  Gemini Alt-Text
                </button>
              </div>
            </div>
          )}

          {music && <MusicPlayerChip music={music} compact onRemove={() => setMusic(null)} />}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5">
            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelect}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="p-2 rounded-xl text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10 transition-colors"
                title="Upload image"
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!user) return onRequireAuth?.();
                  setMusicPickerOpen(true);
                }}
                className={`p-2 rounded-xl transition-colors ${
                  music ? 'text-cyan-400 bg-cyan-500/15' : 'text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10'
                }`}
                title="Add music to post"
              >
                <Music2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setShowGeminiBox((v) => !v)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  showGeminiBox
                    ? 'bg-indigo-500/25 text-indigo-300 border border-indigo-400/30'
                    : 'text-indigo-300 hover:bg-indigo-500/15'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                Draft with Gemini
              </button>

              <button
                type="button"
                disabled={aiLoading === 'tags'}
                onClick={handleSuggestHashtags}
                className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-cyan-300 hover:bg-white/5 flex items-center gap-1 transition-colors"
                title="Auto-suggest hashtags with Gemini"
              >
                {aiLoading === 'tags' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Hash className="w-3.5 h-3.5" />}
                Tags
              </button>

              <button
                type="button"
                onClick={() => setVisibility((v) => (v === 'public' ? 'followers' : 'public'))}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 transition-colors ${
                  visibility === 'followers'
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
                title="Toggle post audience privacy"
              >
                {visibility === 'followers' ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                {visibility === 'followers' ? 'Followers' : 'Public'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className={`text-[11px] font-mono ${content.length > 900 ? 'text-amber-400' : 'text-slate-500'}`}>
                {content.length}/1000
              </span>
              <button
                type="submit"
                disabled={posting || (!content.trim() && !mediaUrl && !music)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-lg shadow-indigo-600/20"
              >
                {posting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Post
              </button>
            </div>
          </div>
        </div>
      </div>

      <MusicPickerModal
        isOpen={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setMusic(track)}
        onToast={onToast}
      />
    </form>
  );
}
