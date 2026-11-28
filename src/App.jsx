import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Bookmark,
  Compass,
  Home,
  Loader2,
  LogIn,
  LogOut,
  MessageCircle,
  PlusSquare,
  Settings,
  Sparkles,
  User,
  Zap,
} from 'lucide-react';
import { apiFetch, resolveApiUrl } from './api/client';
import ActivityView from './components/ActivityView';
import AuthModal from './components/AuthModal';
import CallModal from './components/CallModal';
import Composer from './components/Composer';
import CreateHubModal from './components/CreateHubModal';
import ExploreView from './components/ExploreView';
import GeminiStudio from './components/GeminiStudio';
import InstantsView from './components/InstantsView';
import MessagesView from './components/MessagesView';
import NotificationsView from './components/NotificationsView';
import PostCard from './components/PostCard';
import ProfileView from './components/ProfileView';
import RightRail from './components/RightRail';
import SettingsView from './components/SettingsView';
import StoriesBar from './components/StoriesBar';
import { stopGlobalMusic } from './components/MusicPlayerChip';
import { ensureUserE2eeKeys } from './utils/e2ee';
import { initSpotifyPlayer } from './utils/spotifyPlayer';
import { setSentryUser } from './utils/sentry';

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [activeNav, setActiveNav] = useState('home'); // home | explore | gemini | notifications | bookmarks | profile | settings
  const [feedMode, setFeedMode] = useState('for_you'); // for_you | following
  const [activeTag, setActiveTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [profileHandle, setProfileHandle] = useState('');
  const [composerDraft, setComposerDraft] = useState('');

  const [posts, setPosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [dmTargetUsername, setDmTargetUsername] = useState('');
  const [callSession, setCallSession] = useState(null);
  const [createHubOpen, setCreateHubOpen] = useState(false);
  const [storyCreateSignal, setStoryCreateSignal] = useState(0);
  const [instantCreateSignal, setInstantCreateSignal] = useState(0);
  const [geminiStatus, setGeminiStatus] = useState({ configured: false, mode: 'demo', model: 'gemini-2.5-flash' });
  const [theme, setTheme] = useState('dark');
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const html = document.documentElement;
    if (theme === 'dark') {
      html.classList.add('dark');
      html.classList.remove('light');
    } else {
      html.classList.remove('dark');
      html.classList.add('light');
    }
  }, [theme]);

  // Initial auth, Gemini & Spotify status check
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('spotify') === 'connected') {
      showToast('Spotify account connected!');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.get('spotify') === 'error') {
      showToast('Spotify connection cancelled or failed', 'error');
      window.history.replaceState({}, '', window.location.pathname);
    }

    (async () => {
      try {
        const [meRes, gRes, spRes] = await Promise.allSettled([
          apiFetch('/api/auth/session', {}, false),
          apiFetch('/api/gemini/status'),
          apiFetch('/api/spotify/status'),
        ]);
        if (meRes.status === 'fulfilled') {
          setUser(meRes.value.user);
        }
        if (gRes.status === 'fulfilled') {
          setGeminiStatus(gRes.value);
        }
        if (spRes.status === 'fulfilled' && spRes.value.connected) {
          initSpotifyPlayer().catch(() => {});
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, []);

  // Load unread notification & DM counts and ensure E2EE keys when logged in
  useEffect(() => {
    setSentryUser(user);
    if (!user) {
      setUnreadNotifications(0);
      setUnreadMessages(0);
      return;
    }
    ensureUserE2eeKeys(user.id, apiFetch).catch(() => {});
    apiFetch('/api/users/notifications')
      .then((d) => setUnreadNotifications(d.unreadCount || 0))
      .catch(() => {});
    apiFetch('/api/chat/conversations')
      .then((d) => setUnreadMessages(d.totalUnread || 0))
      .catch(() => {});
  }, [user?.id]);

  // Real-time SSE connection (only when authenticated)
  useEffect(() => {
    if (!user?.id) return undefined;
    const es = new EventSource(resolveApiUrl('/api/events'), { withCredentials: true });
    es.addEventListener('new_post', (evt) => {
      try {
        const { post } = JSON.parse(evt.data);
        setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]));
      } catch {
        // ignore
      }
    });
    es.addEventListener('post_deleted', (evt) => {
      try {
        const { postId } = JSON.parse(evt.data);
        setPosts((prev) => prev.filter((p) => p.id !== postId));
      } catch {
        // ignore
      }
    });
    es.addEventListener('notification', () => {
      setUnreadNotifications((c) => c + 1);
    });
    es.addEventListener('dm_message', (evt) => {
      try {
        const detail = JSON.parse(evt.data);
        window.dispatchEvent(new CustomEvent('nexis:dm_message', { detail }));
        if (user && Number(detail.message?.senderId) !== Number(user.id) && activeNav !== 'messages') {
          setUnreadMessages((c) => c + 1);
        }
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_typing', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_typing', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_read', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_read', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_deleted', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_deleted', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_reaction', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_reaction', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_view_once_opened', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_view_once_opened', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_settings_updated', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_settings_updated', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_conversation_created', (evt) => {
      try {
        window.dispatchEvent(new CustomEvent('nexis:dm_conversation_created', { detail: JSON.parse(evt.data) }));
      } catch {
        // ignore
      }
    });
    es.addEventListener('dm_call', (evt) => {
      try {
        const detail = JSON.parse(evt.data);
        if (detail.type === 'incoming_call') {
          setCallSession({
            direction: 'incoming',
            callId: detail.callId,
            conversationId: detail.conversationId,
            callType: detail.callType,
            peer: detail.caller,
            offer: detail.offer,
          });
        } else {
          window.dispatchEvent(new CustomEvent('nexis:dm_call', { detail }));
        }
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [user?.id, activeNav]);

  useEffect(() => {
    stopGlobalMusic();
  }, [activeNav]);

  // Load feed posts when filters change (only when authenticated)
  const loadFeed = useCallback(async () => {
    if (!user || !['home', 'explore', 'bookmarks'].includes(activeNav)) return;
    setLoadingPosts(true);
    try {
      const params = new URLSearchParams();
      if (activeNav === 'bookmarks') {
        params.set('bookmarked', 'true');
      } else if (activeTag) {
        params.set('tag', activeTag);
      } else if (searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      } else if (activeNav === 'explore') {
        params.set('feed', 'for_you');
      } else {
        params.set('feed', feedMode);
      }
      const data = await apiFetch(`/api/posts?${params.toString()}`);
      setPosts(data.posts || []);
    } catch (err) {
      if (activeNav === 'bookmarks' && err.status === 401) {
        setPosts([]);
      } else {
        showToast(err.message, 'error');
      }
    } finally {
      setLoadingPosts(false);
    }
  }, [activeNav, feedMode, activeTag, searchQuery, user?.id, showToast]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      setUser(null);
      showToast('Signed out');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function openHashtag(tag) {
    setActiveTag(tag);
    setSearchQuery('');
    setActiveNav('explore');
  }

  function openProfile(handle) {
    setProfileHandle(handle);
    setActiveNav('profile');
  }

  function openMessagesWith(handle) {
    setDmTargetUsername(handle);
    setActiveNav('messages');
  }

  function handleUseGeminiDraft(draft) {
    setComposerDraft(draft);
    setActiveNav('home');
    showToast('Loaded draft into Composer');
  }

  function handleCreateChoice(choice) {
    if (!user) return setAuthModalOpen(true);
    if (choice === 'post') {
      setActiveNav('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (choice === 'story') {
      setActiveNav('home');
      setStoryCreateSignal((c) => c + 1);
    } else if (choice === 'instant') {
      setActiveNav('instants');
      setInstantCreateSignal((c) => c + 1);
    } else if (choice === 'note') {
      setActiveNav('messages');
    }
  }

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'instants', label: 'Instants', icon: Zap },
    { id: 'messages', label: 'Messages', icon: MessageCircle, badge: unreadMessages },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { id: 'create', label: 'Create', icon: PlusSquare },
    { id: 'gemini', label: 'Gemini Studio', icon: Sparkles, accent: true },
    { id: 'activity', label: 'Your Activity', icon: Activity },
    { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#07090E] text-white flex flex-col items-center justify-center gap-3">
        <div className="w-11 h-11 rounded-2xl gemini-gradient flex items-center justify-center text-white font-black text-lg shadow-lg shadow-indigo-500/25">
          N
        </div>
        <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col items-center justify-center p-4 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[540px] h-[540px] rounded-full bg-indigo-600/15 blur-3xl" />
        <div className="relative z-10 w-full max-w-md space-y-5">
          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-2xl gemini-gradient flex items-center justify-center text-white font-black text-xl mx-auto shadow-lg shadow-indigo-500/30">
              N
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">NEXIS</h1>
            <p className="text-xs text-slate-400">
              Sign in or create an account to access your feed, stories, and encrypted messages.
            </p>
          </div>
          <AuthModal
            embedded
            isOpen
            onClose={() => {}}
            onSuccess={(loggedInUser) => {
              setUser(loggedInUser);
              setActiveNav('home');
              showToast(`Welcome back, ${loggedInUser.displayName}!`);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-[#07090E] dark:text-slate-100 transition-colors">
      <div className="max-w-7xl mx-auto flex justify-center">
        {/* Left Sidebar */}
        <aside className="hidden lg:flex flex-col justify-between w-[240px] shrink-0 sticky top-0 h-screen py-5 px-3 border-r border-slate-200 dark:border-white/10">
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => {
                setActiveNav('home');
                setActiveTag('');
                setSearchQuery('');
              }}
              className="flex items-center gap-3 px-3 text-left"
            >
              <div className="w-10 h-10 rounded-2xl gemini-gradient flex items-center justify-center text-white font-black text-lg shadow-lg shadow-indigo-500/25">
                N
              </div>
              <div>
                <div className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white leading-none">
                  NEXIS
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-widest text-cyan-400 mt-1">
                  Social + Gemini
                </div>
              </div>
            </button>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'create') {
                        setCreateHubOpen(true);
                        return;
                      }
                      if (item.id === 'profile') {
                        setProfileHandle(user?.username || '');
                      }
                      if (item.id !== 'explore') {
                        setActiveTag('');
                      }
                      setActiveNav(item.id);
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                      active
                        ? item.accent
                          ? 'gemini-gradient text-white shadow-md'
                          : 'bg-indigo-600/15 text-indigo-600 dark:text-white border border-indigo-500/30'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${item.accent && !active ? 'text-cyan-400' : ''}`} />
                      {item.label}
                    </span>
                    {item.badge > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3">
            {authChecked && user ? (
              <div className="p-3 rounded-2xl bg-slate-100 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 space-y-3">
                <button
                  type="button"
                  onClick={() => openProfile(user.username)}
                  className="flex items-center gap-2.5 w-full text-left"
                >
                  <img src={user.avatarUrl} alt={user.displayName} className="w-9 h-9 rounded-full" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{user.displayName}</div>
                    <div className="text-[11px] text-slate-500 truncate">@{user.username}</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-1.5 rounded-xl bg-white dark:bg-white/5 hover:bg-rose-500/15 hover:text-rose-400 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20"
              >
                <LogIn className="w-4 h-4" /> Sign In / Join
              </button>
            )}
          </div>
        </aside>

        {/* Center Main Column */}
        <main
          className={`w-full min-h-screen border-r border-slate-200 dark:border-white/10 ${
            activeNav === 'messages' ? 'max-w-[680px] pb-0' : activeNav === 'gemini' ? 'max-w-[640px] pb-0' : 'max-w-[640px] pb-20 lg:pb-8'
          }`}
        >
          {/* Mobile Header (Instagram-style: NEXIS + Notifications + Messages) */}
          <div className="lg:hidden flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-white/10 sticky top-0 z-20 bg-white/85 dark:bg-[#07090E]/85 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setActiveNav('home')}
              className="flex items-center gap-2"
            >
              <div className="w-8 h-8 rounded-xl gemini-gradient flex items-center justify-center text-white font-black text-sm">
                N
              </div>
              <span className="font-extrabold text-base tracking-tight">NEXIS</span>
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveNav('notifications')}
                className="p-2 rounded-xl text-slate-400 hover:text-white relative"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadNotifications > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveNav('messages')}
                className="p-2 rounded-xl text-slate-400 hover:text-white relative"
                aria-label="Messages"
              >
                <MessageCircle className="w-5 h-5" />
                {unreadMessages > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveNav('settings')}
                className="p-2 rounded-xl text-slate-400 hover:text-white"
                aria-label="Settings"
              >
                <Settings className="w-5 h-5" />
              </button>
              {!user && (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold ml-1"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>

          {activeNav === 'home' && (
            <>
              <div className="sticky top-0 z-10 backdrop-blur-xl bg-white/80 dark:bg-[#07090E]/80 border-b border-slate-200 dark:border-white/10">
                <div className="grid grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setFeedMode('for_you')}
                    className={`py-3.5 text-sm font-bold border-b-2 transition-colors ${
                      feedMode === 'for_you'
                        ? 'border-indigo-500 text-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    For You <span className="text-[10px] font-medium text-cyan-400 ml-1">Algorithmic</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedMode('following')}
                    className={`py-3.5 text-sm font-bold border-b-2 transition-colors ${
                      feedMode === 'following'
                        ? 'border-indigo-500 text-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    Following
                  </button>
                </div>
              </div>

              <StoriesBar
                currentUser={user}
                openCreateSignal={storyCreateSignal}
                onRequireAuth={() => setAuthModalOpen(true)}
                onReplyAsDm={openMessagesWith}
                onToast={showToast}
              />

              <Composer
                user={user}
                initialDraft={composerDraft}
                onPostCreated={(newPost) => {
                  setPosts((prev) => (prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]));
                  setComposerDraft('');
                }}
                onRequireAuth={() => setAuthModalOpen(true)}
                onToast={showToast}
              />

              {loadingPosts ? (
                <div className="p-12 flex items-center justify-center text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              ) : posts.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-400">
                    {feedMode === 'following' && !user
                      ? 'Sign in to see posts from creators you follow.'
                      : 'No posts in this feed yet.'}
                  </p>
                </div>
              ) : (
                posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={user}
                    onPostUpdated={(updated) =>
                      setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
                    }
                    onPostDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
                    onHashtagClick={openHashtag}
                    onProfileClick={openProfile}
                    onRequireAuth={() => setAuthModalOpen(true)}
                    onToast={showToast}
                  />
                ))
              )}
            </>
          )}

          {activeNav === 'explore' && (
            <ExploreView
              posts={posts}
              loading={loadingPosts}
              activeTag={activeTag}
              searchQuery={searchQuery}
              currentUser={user}
              onClearTag={() => setActiveTag('')}
              onSearchChange={(val) => {
                setActiveTag('');
                setSearchQuery(val);
              }}
              onSearchSubmit={(val) => {
                if (user && val.trim()) {
                  apiFetch('/api/activity/search', {
                    method: 'POST',
                    body: JSON.stringify({ query: val.trim() }),
                  }).catch(() => {});
                }
              }}
              onPostUpdated={(updated) =>
                setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
              }
              onPostDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
              onHashtagClick={openHashtag}
              onProfileClick={openProfile}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeNav === 'instants' && (
            <InstantsView
              currentUser={user}
              openCreateSignal={instantCreateSignal}
              onProfileClick={openProfile}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeNav === 'activity' && (
            <ActivityView
              currentUser={user}
              onProfileClick={openProfile}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeNav === 'messages' && (
            <MessagesView
              currentUser={user}
              initialTargetUsername={dmTargetUsername}
              onTargetConsumed={() => setDmTargetUsername('')}
              onUnreadTotalChange={setUnreadMessages}
              onProfileClick={openProfile}
              onStartCall={(session) => setCallSession(session)}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeNav === 'gemini' && (
            <GeminiStudio
              user={user}
              geminiStatus={geminiStatus}
              onUseDraft={handleUseGeminiDraft}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeNav === 'notifications' && (
            <NotificationsView
              currentUser={user}
              onUnreadReset={() => setUnreadNotifications(0)}
              onProfileClick={openProfile}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeNav === 'bookmarks' && (
            <>
              <div className="p-4 border-b border-slate-200 dark:border-white/10 sticky top-0 z-10 backdrop-blur-xl bg-white/80 dark:bg-[#07090E]/80">
                <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">Saved Bookmarks</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">Private collection of posts you’ve saved</p>
              </div>
              {!user ? (
                <div className="p-12 text-center space-y-3">
                  <Bookmark className="w-8 h-8 text-indigo-400 mx-auto" />
                  <p className="text-sm font-semibold">Sign in to view your bookmarked posts</p>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                  >
                    Sign In
                  </button>
                </div>
              ) : loadingPosts ? (
                <div className="p-12 flex justify-center text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              ) : posts.length === 0 ? (
                <div className="p-12 text-center text-xs text-slate-500">
                  No bookmarks yet. Click the bookmark icon on any post to save it here!
                </div>
              ) : (
                posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={user}
                    onPostUpdated={(updated) => {
                      if (!updated.bookmarkedByMe) {
                        setPosts((prev) => prev.filter((p) => p.id !== updated.id));
                      } else {
                        setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                      }
                    }}
                    onPostDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
                    onHashtagClick={openHashtag}
                    onProfileClick={openProfile}
                    onRequireAuth={() => setAuthModalOpen(true)}
                    onToast={showToast}
                  />
                ))
              )}
            </>
          )}

          {activeNav === 'profile' && (
            <ProfileView
              username={profileHandle}
              currentUser={user}
              onUserUpdated={(updated) => setUser(updated)}
              onHashtagClick={openHashtag}
              onProfileClick={openProfile}
              onMessageUser={openMessagesWith}
              onOpenInstants={() => setActiveNav('instants')}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              user={user}
              theme={theme}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              onUserUpdated={(updated) => setUser(updated)}
              onRequireAuth={() => setAuthModalOpen(true)}
              onToast={showToast}
            />
          )}
        </main>

        {/* Right Discovery & Gemini Pulse Rail */}
        <RightRail
          currentUser={user}
          searchQuery={searchQuery}
          onSearchChange={(q) => {
            setSearchQuery(q);
            if (q.trim() && activeNav !== 'explore') setActiveNav('explore');
          }}
          onHashtagClick={openHashtag}
          onProfileClick={openProfile}
          onRequireAuth={() => setAuthModalOpen(true)}
          onToast={showToast}
        />
      </div>

      {/* Mobile Bottom Nav (Instagram 5-icon layout: Home, Explore, Create, Instants, Profile) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0D1119]/95 backdrop-blur-xl border-t border-slate-200 dark:border-white/10 flex justify-around py-2">
        {[
          { id: 'home', label: 'Home', icon: Home },
          { id: 'explore', label: 'Explore', icon: Compass },
          { id: 'create', label: 'Create', icon: PlusSquare },
          { id: 'instants', label: 'Instants', icon: Zap },
          { id: 'profile', label: 'Profile', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'create') {
                  setCreateHubOpen(true);
                  return;
                }
                if (item.id === 'profile') {
                  setProfileHandle(user?.username || 'nityananda');
                }
                setActiveNav(item.id);
              }}
              className={`p-2 rounded-xl relative ${
                active ? 'text-indigo-500' : 'text-slate-400'
              }`}
              aria-label={item.label}
            >
              <Icon className="w-5 h-5" />
            </button>
          );
        })}
      </nav>

      <CreateHubModal
        isOpen={createHubOpen}
        onClose={() => setCreateHubOpen(false)}
        onChoose={handleCreateChoice}
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(loggedInUser) => {
          setUser(loggedInUser);
          showToast(`Welcome back, ${loggedInUser.displayName}!`);
        }}
      />

      {callSession && (
        <CallModal
          callSession={callSession}
          onClose={() => setCallSession(null)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-16 lg:bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-2xl border backdrop-blur-xl ${
            toast.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
              : 'bg-[#0D1119]/95 border-indigo-500/40 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
