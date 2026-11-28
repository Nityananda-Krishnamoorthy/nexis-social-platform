import React, { useEffect, useState } from 'react';
import { Lock, Music2, Plus, Send, Trash2, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import MusicPickerModal from './MusicPickerModal';
import MusicPlayerChip, { stopGlobalMusic } from './MusicPlayerChip';
import { timeAgo } from '../utils/format';

export default function NotesBar({ currentUser, onReplyDm, onToast }) {
  const [notes, setNotes] = useState([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [selectedNote, setSelectedNote] = useState(null);

  const [noteText, setNoteText] = useState('');
  const [noteMusic, setNoteMusic] = useState(null);
  const [noteVisibility, setNoteVisibility] = useState('public');
  const [saving, setSaving] = useState(false);

  async function loadNotes() {
    try {
      const data = await apiFetch('/api/notes');
      setNotes(data.notes || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadNotes();
  }, [currentUser?.id]);

  const myNote = notes.find((n) => currentUser && Number(n.author.id) === Number(currentUser.id)) || null;
  const peerNotes = notes.filter((n) => !currentUser || Number(n.author.id) !== Number(currentUser.id));

  function openMyNoteEditor() {
    setNoteText(myNote?.text || '');
    setNoteMusic(myNote?.music || null);
    setNoteVisibility(myNote?.visibility || 'public');
    setComposerOpen(true);
  }

  async function handleSaveNote(e) {
    e.preventDefault();
    if (!noteText.trim() && !noteMusic) {
      return onToast?.('Write a short thought or attach a song', 'error');
    }
    setSaving(true);
    try {
      await apiFetch('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          text: noteText,
          music: noteMusic,
          visibility: noteVisibility,
        }),
      });
      setComposerOpen(false);
      await loadNotes();
      onToast?.('Note shared for 24 hours');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteNote() {
    try {
      await apiFetch('/api/notes', { method: 'DELETE' });
      setComposerOpen(false);
      await loadNotes();
      onToast?.('Note cleared');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  return (
    <>
      <div className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-[#0A0E15] overflow-x-auto">
        <div className="flex items-end gap-4 pt-4">
          {/* Current User Note Bubble */}
          {currentUser && (
            <button
              type="button"
              onClick={openMyNoteEditor}
              className="relative flex flex-col items-center gap-1 shrink-0 group"
            >
              <div className="px-2.5 py-1 rounded-2xl bg-white dark:bg-[#1A2232] border border-slate-200 dark:border-white/15 shadow-md text-[10px] text-slate-700 dark:text-slate-200 max-w-[120px] -mb-2 z-10">
                {myNote ? (
                  <>
                    <div className="truncate font-medium">{myNote.text || (myNote.music ? `♫ ${myNote.music.title}` : '')}</div>
                    {myNote.music && myNote.text && (
                      <div className="text-[9px] text-cyan-400 truncate flex items-center gap-0.5">
                        <Music2 className="w-2.5 h-2.5 shrink-0" /> {myNote.music.title}
                      </div>
                    )}
                  </>
                ) : (
                  <span className="text-slate-400">Note...</span>
                )}
              </div>
              <div className="relative">
                <img
                  src={currentUser.avatarUrl}
                  alt="Your Note"
                  className="w-12 h-12 rounded-full object-cover border-2 border-indigo-500/40"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center border border-[#0A0E15]">
                  <Plus className="w-2.5 h-2.5" />
                </span>
              </div>
              <span className="text-[10px] font-medium text-slate-400">Your note</span>
            </button>
          )}

          {/* Friends' Notes */}
          {peerNotes.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setSelectedNote(n)}
              className="relative flex flex-col items-center gap-1 shrink-0 group"
            >
              <div className="px-2.5 py-1 rounded-2xl bg-indigo-950/80 border border-indigo-400/30 shadow-md text-[10px] text-white max-w-[120px] -mb-2 z-10">
                <div className="truncate font-medium">{n.text || (n.music ? `♫ ${n.music.title}` : '')}</div>
                {n.music && n.text && (
                  <div className="text-[9px] text-cyan-300 truncate flex items-center gap-0.5">
                    <Music2 className="w-2.5 h-2.5 shrink-0" /> {n.music.title}
                  </div>
                )}
              </div>
              <img
                src={n.author.avatarUrl}
                alt={n.author.displayName}
                className="w-12 h-12 rounded-full object-cover border-2 border-cyan-400/40 group-hover:scale-105 transition-transform"
              />
              <span className="text-[10px] font-medium text-slate-400 max-w-[68px] truncate">
                @{n.author.username}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Create / Edit My Note Modal */}
      {composerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveNote}
            className="w-full max-w-sm rounded-2xl bg-[#0D1119] border border-white/10 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Share a 24h Note</h2>
              <button type="button" onClick={() => setComposerOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-2 py-2">
              <div className="px-4 py-2 rounded-2xl bg-[#1A2232] border border-white/15 text-xs text-white text-center min-w-[180px]">
                {noteText || 'Share what’s on your mind...'}
              </div>
              <img src={currentUser.avatarUrl} alt={currentUser.displayName} className="w-16 h-16 rounded-full" />
            </div>

            <div>
              <input
                type="text"
                maxLength={60}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Share a quick thought (max 60 chars)..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <div className="text-right text-[10px] text-slate-500 mt-1">{noteText.length}/60</div>
            </div>

            {noteMusic ? (
              <MusicPlayerChip music={noteMusic} compact onRemove={() => setNoteMusic(null)} />
            ) : (
              <button
                type="button"
                onClick={() => setMusicPickerOpen(true)}
                className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-cyan-300 flex items-center justify-center gap-1.5"
              >
                <Music2 className="w-3.5 h-3.5" /> Add Music to Note
              </button>
            )}

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNoteVisibility((v) => (v === 'public' ? 'followers' : 'public'))}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-300 flex items-center gap-1"
                >
                  <Lock className="w-3 h-3 text-amber-400" />
                  {noteVisibility === 'followers' ? 'Followers' : 'Everyone'}
                </button>
                {myNote && (
                  <button
                    type="button"
                    onClick={handleDeleteNote}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10"
                    title="Clear note"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
              >
                {saving ? 'Sharing...' : 'Share Note'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Peer Note Detail Popup */}
      {selectedNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#0D1119] border border-white/10 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img src={selectedNote.author.avatarUrl} alt={selectedNote.author.displayName} className="w-9 h-9 rounded-full" />
                <div>
                  <div className="text-xs font-bold text-white">{selectedNote.author.displayName}</div>
                  <div className="text-[11px] text-slate-400">
                    @{selectedNote.author.username} • {timeAgo(selectedNote.createdAt)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopGlobalMusic();
                  setSelectedNote(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedNote.text && (
              <div className="p-3.5 rounded-2xl bg-[#1A2232] border border-white/10 text-sm text-white">
                “{selectedNote.text}”
              </div>
            )}

            {selectedNote.music && (
              <MusicPlayerChip key={`note-${selectedNote.id}`} music={selectedNote.music} autoPlay />
            )}

            <button
              type="button"
              onClick={() => {
                const handle = selectedNote.author.username;
                setSelectedNote(null);
                onReplyDm?.(handle);
              }}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" /> Reply in Encrypted Chat
            </button>
          </div>
        </div>
      )}

      <MusicPickerModal
        isOpen={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setNoteMusic(track)}
        onToast={onToast}
      />
    </>
  );
}
