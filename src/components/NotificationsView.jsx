import React, { useEffect, useState } from 'react';
import { Bell, Check, Heart, Loader2, MessageCircle, Repeat2, Sparkles, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { timeAgo } from '../utils/format';

export default function NotificationsView({ currentUser, onUnreadReset, onProfileClick, onRequireAuth, onToast }) {
  const [notifications, setNotifications] = useState([]);
  const [followRequests, setFollowRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  async function loadNotifications() {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch('/api/users/notifications');
      setNotifications(data.notifications || []);
      setFollowRequests(data.followRequests || []);
      if (data.unreadCount > 0) {
        await apiFetch('/api/users/notifications/read', { method: 'POST' });
        onUnreadReset?.();
      }
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadNotifications();
  }, [currentUser?.id]);

  async function handleFollowDecision(followerId, action) {
    try {
      await apiFetch(`/api/users/follow-requests/${followerId}`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setFollowRequests((prev) => prev.filter((r) => r.id !== followerId));
      onToast?.(action === 'accept' ? 'Follow request accepted' : 'Follow request declined');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  if (!currentUser) {
    return (
      <div className="p-12 text-center space-y-3">
        <Bell className="w-8 h-8 text-indigo-400 mx-auto" />
        <h2 className="text-base font-bold text-white">Sign in to view notifications</h2>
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

  function renderIcon(type) {
    if (type === 'like') return <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />;
    if (type === 'comment') return <MessageCircle className="w-4 h-4 text-cyan-400" />;
    if (type === 'repost') return <Repeat2 className="w-4 h-4 text-emerald-400" />;
    if (type === 'gemini_reply') return <Sparkles className="w-4 h-4 text-indigo-400" />;
    return <UserPlus className="w-4 h-4 text-indigo-400" />;
  }

  return (
    <div>
      <div className="p-4 border-b border-slate-200 dark:border-white/10 sticky top-0 z-10 backdrop-blur-xl bg-white/80 dark:bg-[#07090E]/80">
        <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">Notifications</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Real-time activity, mentions, and follow requests</p>
      </div>

      {loading ? (
        <div className="p-10 flex justify-center text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : (
        <>
          {followRequests.length > 0 && (
            <div className="p-4 border-b border-slate-200 dark:border-white/10 bg-amber-500/5 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Pending Follow Requests ({followRequests.length})
              </h2>
              {followRequests.map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onProfileClick?.(req.username)}
                    className="flex items-center gap-2.5 text-left min-w-0"
                  >
                    <img src={req.avatarUrl} alt={req.displayName} className="w-9 h-9 rounded-full" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{req.displayName}</div>
                      <div className="text-[11px] text-slate-500 truncate">@{req.username}</div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleFollowDecision(req.id, 'accept')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFollowDecision(req.id, 'decline')}
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/20 text-slate-300 text-xs font-semibold"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {notifications.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">You’re all caught up!</div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className="p-4 border-b border-slate-200 dark:border-white/10 flex items-start gap-3 hover:bg-white/[0.02]"
              >
                <div className="p-2 rounded-full bg-slate-100 dark:bg-white/5 shrink-0">{renderIcon(n.type)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <img src={n.actor.avatarUrl} alt={n.actor.displayName} className="w-6 h-6 rounded-full" />
                    <button
                      type="button"
                      onClick={() => onProfileClick?.(n.actor.username)}
                      className="text-xs font-bold text-slate-900 dark:text-white hover:underline"
                    >
                      {n.actor.displayName}
                    </button>
                    <span className="text-[11px] text-slate-500">@{n.actor.username}</span>
                    <span className="text-[11px] text-slate-500">• {timeAgo(n.createdAt)}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{n.message}</p>
                </div>
              </div>
            ))
          )}
        </>
      )}
    </div>
  );
}
