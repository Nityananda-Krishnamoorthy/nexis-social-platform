import React, { useEffect, useState } from 'react';
import { BadgeCheck, Hash, RefreshCw, Search, Sparkles, TrendingUp, UserPlus, UserCheck, Lock } from 'lucide-react';
import { apiFetch } from '../api/client';

export default function RightRail({
  currentUser,
  searchQuery,
  onSearchChange,
  onHashtagClick,
  onProfileClick,
  onRequireAuth,
  onToast,
}) {
  const [hashtags, setHashtags] = useState([]);
  const [suggestedUsers, setSuggestedUsers] = useState([]);
  const [pulse, setPulse] = useState(null);
  const [loadingPulse, setLoadingPulse] = useState(false);

  async function loadDiscovery() {
    try {
      const data = await apiFetch('/api/posts/trending');
      setHashtags(data.hashtags || []);
      setSuggestedUsers(data.suggestedUsers || []);
    } catch {
      // ignore initial error
    }
  }

  async function loadPulse() {
    setLoadingPulse(true);
    try {
      const data = await apiFetch('/api/gemini/pulse');
      setPulse(data);
    } catch {
      // ignore
    } finally {
      setLoadingPulse(false);
    }
  }

  useEffect(() => {
    loadDiscovery();
    loadPulse();
  }, [currentUser?.id]);

  async function handleFollowToggle(username) {
    if (!currentUser) return onRequireAuth?.();
    try {
      const data = await apiFetch(`/api/users/${username}/follow`, { method: 'POST' });
      setSuggestedUsers((prev) =>
        prev.map((u) => (u.username === username ? { ...u, followStatus: data.followStatus } : u))
      );
      onToast?.(
        data.followStatus === 'pending'
          ? `Follow request sent to @${username}`
          : data.followStatus === 'accepted'
          ? `Following @${username}`
          : `Unfollowed @${username}`
      );
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  return (
    <aside className="hidden xl:block w-[340px] shrink-0 sticky top-0 h-screen overflow-y-auto py-4 pl-6 pr-2 space-y-5">
      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search posts, #hashtags, @people..."
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
        />
      </div>

      {/* Gemini Daily Pulse */}
      <div className="p-4 rounded-2xl gemini-border space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Gemini Feed Pulse
          </span>
          <button
            type="button"
            onClick={loadPulse}
            disabled={loadingPulse}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            title="Refresh Gemini Pulse"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingPulse ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {pulse ? (
          <>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">{pulse.headline}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{pulse.summary}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(pulse.topThemes || []).map((theme, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onHashtagClick?.(theme.replace(/^#/, ''))}
                  className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 text-[11px] font-medium hover:bg-cyan-500/25"
                >
                  {theme.startsWith('#') ? theme : `#${theme}`}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">Synthesizing trending discussions...</p>
        )}
      </div>

      {/* Trending Hashtags */}
      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <TrendingUp className="w-3.5 h-3.5 text-indigo-400" /> Trending Hashtags
        </div>
        <div className="space-y-1.5">
          {hashtags.map((item) => (
            <button
              key={item.tag}
              type="button"
              onClick={() => onHashtagClick?.(item.tag)}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors text-left"
            >
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Hash className="w-3.5 h-3.5 text-cyan-400" />
                {item.tag}
              </span>
              <span className="text-[11px] font-mono text-slate-500">{item.count} posts</span>
            </button>
          ))}
        </div>
      </div>

      {/* Who to Follow */}
      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Suggested Creators
        </div>
        <div className="space-y-3">
          {suggestedUsers.map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => onProfileClick?.(u.username)}
                className="flex items-center gap-2.5 min-w-0 text-left"
              >
                <img src={u.avatarUrl} alt={u.displayName} className="w-9 h-9 rounded-full shrink-0 bg-indigo-500/20" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{u.displayName}</span>
                    {u.verified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">@{u.username}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleFollowToggle(u.username)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 flex items-center gap-1 transition-colors ${
                  u.followStatus === 'accepted'
                    ? 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                    : u.followStatus === 'pending'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                {u.followStatus === 'accepted' ? (
                  <>
                    <UserCheck className="w-3 h-3" /> Following
                  </>
                ) : u.followStatus === 'pending' ? (
                  <>
                    <Lock className="w-3 h-3" /> Pending
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3 h-3" /> Follow
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
