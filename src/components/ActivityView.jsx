import React, { useEffect, useState } from 'react';
import {
  Activity,
  Heart,
  History,
  Loader2,
  Lock,
  MessageCircle,
  PhoneCall,
  Search,
  ShieldBan,
  Trash2,
  Video,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { timeAgo } from '../utils/format';

export default function ActivityView({ currentUser, onProfileClick, onRequireAuth, onToast }) {
  const [data, setData] = useState(null);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [tab, setTab] = useState('timeline'); // timeline | interactions | calls | searches | blocked
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  async function loadAll() {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [actRes, blkRes] = await Promise.all([
        apiFetch(`/api/activity?category=${encodeURIComponent(categoryFilter)}`),
        apiFetch('/api/users/blocked'),
      ]);
      setData(actRes);
      setBlockedUsers(blkRes.blockedUsers || []);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [currentUser?.id, categoryFilter]);

  async function handleUnblock(username) {
    try {
      await apiFetch(`/api/users/${username}/block`, { method: 'POST' });
      setBlockedUsers((prev) => prev.filter((u) => u.username !== username));
      onToast?.(`Unblocked @${username}`);
      loadAll();
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleClearSearchHistory() {
    try {
      await apiFetch('/api/activity/search', { method: 'DELETE' });
      onToast?.('Cleared search history');
      loadAll();
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  if (!currentUser) {
    return (
      <div className="p-12 text-center space-y-3">
        <Activity className="w-8 h-8 text-indigo-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Your Account Activity</h2>
        <p className="text-xs text-slate-500">Sign in to track your interactions, security logs, calls, and blocked accounts.</p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
        >
          Sign In
        </button>
      </div>
    );
  }

  const summary = data?.summary || {};
  const stats = [
    { label: 'Posts', value: summary.postsCount ?? 0 },
    { label: 'Likes Given', value: summary.likesGivenCount ?? 0 },
    { label: 'Comments', value: summary.commentsCount ?? 0 },
    { label: 'Bookmarks', value: summary.bookmarksCount ?? 0 },
    { label: 'Stories', value: summary.storiesCount ?? 0 },
    { label: 'Instants', value: summary.instantsCount ?? 0 },
    { label: 'E2EE DMs', value: summary.messagesSentCount ?? 0 },
    { label: 'Calls', value: summary.callsCount ?? 0 },
    { label: 'Blocked', value: blockedUsers.length },
  ];

  const searchLogs = (data?.logs || []).filter((l) => l.category === 'search');

  return (
    <div>
      <div className="p-4 border-b border-slate-200 dark:border-white/10 sticky top-0 z-10 backdrop-blur-xl bg-white/85 dark:bg-[#07090E]/85">
        <h1 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <Activity className="w-5 h-5 text-cyan-400" /> Your Activity
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Track interactions, session history, calls, searches, and blocked accounts
        </p>
      </div>

      {loading && !data ? (
        <div className="p-12 flex justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : (
        <div className="p-4 space-y-5">
          {/* Metrics Overview */}
          <div className="grid grid-cols-3 gap-2.5">
            {stats.map((s) => (
              <div
                key={s.label}
                className="p-3 rounded-2xl bg-slate-100 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 text-center"
              >
                <div className="text-lg font-extrabold text-slate-900 dark:text-white">{s.value}</div>
                <div className="text-[11px] text-slate-500">{s.label}</div>
              </div>
            ))}
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-white/10 pb-3">
            {[
              { id: 'timeline', label: 'Timeline', icon: History },
              { id: 'interactions', label: 'Likes & Replies', icon: Heart },
              { id: 'calls', label: 'Call Log', icon: PhoneCall },
              { id: 'searches', label: 'Searches', icon: Search },
              { id: 'blocked', label: `Blocked (${blockedUsers.length})`, icon: ShieldBan },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    tab === item.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-500 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {item.label}
                </button>
              );
            })}
          </div>

          {tab === 'timeline' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {['all', 'auth', 'interaction', 'media', 'privacy', 'call', 'search'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                      categoryFilter === cat
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                        : 'bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {(data?.logs || []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">No activity logged yet in this category.</p>
                ) : (
                  (data?.logs || []).map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-indigo-500/15 text-indigo-300">
                            {log.category}
                          </span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white">{log.action}</span>
                        </div>
                        {log.detail && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">{log.detail}</p>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 shrink-0">{timeAgo(log.createdAt)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'interactions' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Recently Liked Posts</h3>
                {(data?.interactions?.likedPosts || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No liked posts yet.</p>
                ) : (
                  data.interactions.likedPosts.map((p) => (
                    <div key={p.id} className="p-3 rounded-xl bg-[#0D1119] border border-white/10 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => onProfileClick?.(p.authorUsername)}
                          className="font-bold text-cyan-400 hover:underline"
                        >
                          @{p.authorUsername}
                        </button>
                        <span className="text-[10px] text-slate-500">{timeAgo(p.likedAt)}</span>
                      </div>
                      <p className="text-slate-300 line-clamp-2">{p.content}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Recent Comments</h3>
                {(data?.interactions?.recentComments || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No comments yet.</p>
                ) : (
                  data.interactions.recentComments.map((c) => (
                    <div key={c.id} className="p-3 rounded-xl bg-[#0D1119] border border-white/10 text-xs space-y-1">
                      <div className="flex items-center justify-between text-slate-400">
                        <span className="flex items-center gap-1">
                          <MessageCircle className="w-3 h-3 text-cyan-400" /> On @{c.postAuthor}’s post
                        </span>
                        <span className="text-[10px]">{timeAgo(c.createdAt)}</span>
                      </div>
                      <p className="text-white">{c.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'calls' && (
            <div className="space-y-2">
              {(data?.calls || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No audio or video calls recorded yet.</p>
              ) : (
                data.calls.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-xl bg-[#0D1119] border border-white/10 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <img src={c.peer.avatarUrl} alt={c.peer.displayName} className="w-9 h-9 rounded-full" />
                      <div>
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          {c.callType === 'video' ? (
                            <Video className="w-3.5 h-3.5 text-cyan-400" />
                          ) : (
                            <PhoneCall className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                          {c.peer.displayName}
                        </div>
                        <div className="text-[11px] text-slate-400 capitalize">
                          {c.direction} {c.callType} • {c.status}
                          {c.durationSec > 0 ? ` (${c.durationSec}s)` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-500">{timeAgo(c.startedAt)}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'searches' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Recent searches</span>
                {searchLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSearchHistory}
                    className="text-xs text-rose-400 hover:underline flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Clear History
                  </button>
                )}
              </div>
              {searchLogs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No search history recorded.</p>
              ) : (
                searchLogs.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl bg-[#0D1119] border border-white/10 flex justify-between text-xs">
                    <span className="text-white font-medium">{s.detail}</span>
                    <span className="text-slate-500">{timeAgo(s.createdAt)}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'blocked' && (
            <div className="space-y-2.5">
              {blockedUsers.length === 0 ? (
                <div className="text-center py-8 space-y-2">
                  <Lock className="w-7 h-7 text-slate-500 mx-auto" />
                  <p className="text-xs text-slate-500">You haven’t blocked any accounts.</p>
                </div>
              ) : (
                blockedUsers.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-xl bg-[#0D1119] border border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={u.avatarUrl} alt={u.displayName} className="w-9 h-9 rounded-full" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{u.displayName}</div>
                        <div className="text-[11px] text-slate-400 truncate">@{u.username}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnblock(u.username)}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-emerald-500/20 hover:text-emerald-300 text-xs font-semibold text-white"
                    >
                      Unblock
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
