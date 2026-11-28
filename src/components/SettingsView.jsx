import React, { useEffect, useState } from 'react';
import { Disc3, Lock, Moon, ShieldBan, ShieldCheck, Sun } from 'lucide-react';
import { apiFetch } from '../api/client';

export default function SettingsView({
  user,
  theme,
  onToggleTheme,
  onUserUpdated,
  onRequireAuth,
  onToast,
}) {
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.isPrivate));
  const [allowComments, setAllowComments] = useState(user?.allowComments || 'everyone');
  const [globalReadReceipts, setGlobalReadReceipts] = useState(true);
  const [globalTypingIndicator, setGlobalTypingIndicator] = useState(true);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [spotifyStatus, setSpotifyStatus] = useState({ configured: false, connected: false });

  useEffect(() => {
    apiFetch('/api/spotify/status').then(setSpotifyStatus).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/chat/privacy')
      .then((d) => {
        if (typeof d.globalReadReceipts === 'boolean') setGlobalReadReceipts(d.globalReadReceipts);
        if (typeof d.globalTypingIndicator === 'boolean') setGlobalTypingIndicator(d.globalTypingIndicator);
      })
      .catch(() => {});
    apiFetch('/api/users/blocked')
      .then((d) => setBlockedUsers(d.blockedUsers || []))
      .catch(() => {});
  }, [user?.id]);

  async function handleSpotifyDisconnect() {
    await apiFetch('/api/spotify/logout', { method: 'POST' }).catch(() => {});
    const st = await apiFetch('/api/spotify/status').catch(() => ({
      configured: spotifyStatus.configured,
      connected: false,
    }));
    setSpotifyStatus(st);
    onToast?.('Disconnected Spotify');
  }

  async function handleUnblock(username) {
    try {
      await apiFetch(`/api/users/${username}/block`, { method: 'POST' });
      setBlockedUsers((prev) => prev.filter((u) => u.username !== username));
      onToast?.(`Unblocked @${username}`);
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleSavePrivacy() {
    if (!user) return onRequireAuth?.();
    setSavingPrivacy(true);
    try {
      const [data] = await Promise.all([
        apiFetch('/api/users/me', {
          method: 'PATCH',
          body: JSON.stringify({ isPrivate, allowComments }),
        }),
        apiFetch('/api/chat/privacy', {
          method: 'PATCH',
          body: JSON.stringify({ globalReadReceipts, globalTypingIndicator }),
        }),
      ]);
      onUserUpdated?.(data.user);
      onToast?.('Privacy settings saved');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSavingPrivacy(false);
    }
  }

  return (
    <div className="p-5 space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Settings &amp; Controls</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Manage your account privacy, messaging preferences, blocked accounts, and appearance.
        </p>
      </div>

      {/* Privacy & Security */}
      <section className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1119] space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Privacy Controls</h2>
        </div>

        <label className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Private Account</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Only approved followers can see your posts in feeds &amp; your profile
            </div>
          </div>
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>

        <div className="p-3 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Who can comment on your posts</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Control thread participation</div>
          </div>
          <select
            value={allowComments}
            onChange={(e) => setAllowComments(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#07090E] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
          >
            <option value="everyone">Everyone</option>
            <option value="followers">Approved Followers Only</option>
          </select>
        </div>

        <label className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Read Receipts (All Chats)</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Share Seen receipts across all DMs &amp; groups (can also be customized per chat)
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="global-read-receipts-toggle"
            checked={globalReadReceipts}
            onChange={(e) => setGlobalReadReceipts(e.target.checked)}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Typing Indicator (All Chats)</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Broadcast live typing status globally (can also be overridden per individual chat)
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="global-typing-indicator-toggle"
            checked={globalTypingIndicator}
            onChange={(e) => setGlobalTypingIndicator(e.target.checked)}
            className="w-4 h-4 accent-indigo-500"
          />
        </label>

        <button
          type="button"
          onClick={handleSavePrivacy}
          disabled={savingPrivacy}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
        >
          {savingPrivacy ? 'Saving...' : 'Save Privacy Settings'}
        </button>
      </section>

      {/* Connected Spotify Account (only shown when Spotify OAuth is configured on server) */}
      {(spotifyStatus.configured || spotifyStatus.connected) && (
        <section className="p-5 rounded-2xl border border-emerald-500/25 bg-emerald-950/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Disc3 className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Spotify Account</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {spotifyStatus.connected
                  ? `Signed in as ${spotifyStatus.profile?.displayName || 'Spotify User'} (${spotifyStatus.profile?.product || 'free'})`
                  : 'Connect your Spotify account to stream tracks directly'}
              </p>
            </div>
          </div>
          {spotifyStatus.connected ? (
            <button
              type="button"
              onClick={handleSpotifyDisconnect}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-rose-500/20 text-xs font-semibold text-white shrink-0"
            >
              Disconnect
            </button>
          ) : (
            <a
              href="/api/spotify/login"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <Disc3 className="w-3.5 h-3.5" /> Connect Spotify
            </a>
          )}
        </section>
      )}

      {/* Blocked Accounts */}
      <section className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1119] space-y-3">
        <div className="flex items-center gap-2">
          <ShieldBan className="w-4 h-4 text-rose-400" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Blocked Accounts</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Blocked users cannot follow, message, call, or view your posts &amp; stories
            </p>
          </div>
        </div>
        {blockedUsers.length === 0 ? (
          <p className="text-xs text-slate-500">No blocked accounts.</p>
        ) : (
          <div className="space-y-2">
            {blockedUsers.map((u) => (
              <div
                key={u.id}
                className="p-2.5 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <img src={u.avatarUrl} alt={u.displayName} className="w-8 h-8 rounded-full" />
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{u.displayName}</div>
                    <div className="text-[11px] text-slate-500">@{u.username}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUnblock(u.username)}
                  className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-white/10 hover:bg-emerald-500/20 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Appearance & Session Security */}
      <section className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1119] space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {theme === 'dark' ? <Moon className="w-4 h-4 text-indigo-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Appearance</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Switch between Obsidian Dark and Daylight Light</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-white/10 text-xs font-bold text-slate-900 dark:text-white"
          >
            {theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            <strong>Session Security:</strong> Authenticated with rotating JWT access tokens &amp; SHA-256 hashed refresh tokens stored in secure HTTP-only cookies.
          </span>
        </div>
      </section>
    </div>
  );
}
