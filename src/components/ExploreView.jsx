import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Clapperboard,
  Compass,
  Grid3X3,
  Hash,
  Heart,
  List,
  Loader2,
  Lock,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import PostCard from './PostCard';
import { apiFetch } from '../api/client';

const TILE_GRADIENTS = [
  'from-indigo-900/80 via-[#0D1119] to-cyan-900/70',
  'from-slate-900 via-purple-950/70 to-indigo-950',
  'from-emerald-950/80 via-[#0D1119] to-sky-950/80',
  'from-rose-950/70 via-[#0D1119] to-indigo-950',
];

const SEARCH_TABS = [
  { id: 'top', label: 'Top' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'reels', label: 'Reels' },
  { id: 'audio', label: 'Audio' },
  { id: 'tags', label: 'Tags' },
];

export default function ExploreView({
  posts,
  loading,
  activeTag,
  searchQuery,
  currentUser,
  onClearTag,
  onSearchChange,
  onSearchSubmit,
  onPostUpdated,
  onPostDeleted,
  onHashtagClick,
  onProfileClick,
  onRequireAuth,
  onToast,
}) {
  const [layout, setLayout] = useState('grid'); // grid | list
  const [selectedPost, setSelectedPost] = useState(null);
  const [selectedReel, setSelectedReel] = useState(null);

  // Instagram Search Mode state
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchTab, setSearchTab] = useState('top');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState({
    accounts: [],
    tags: [],
    reels: [],
    audio: [],
    posts: [],
  });
  const [recentSearches, setRecentSearches] = useState([]);
  const [trendingTags, setTrendingTags] = useState([]);
  const [suggestedAccounts, setSuggestedAccounts] = useState([]);
  const [exploreReels, setExploreReels] = useState([]);
  const [exploreCategory, setExploreCategory] = useState('for_you'); // for_you | reels

  // Audio preview player
  const [playingTrackId, setPlayingTrackId] = useState(null);
  const audioRef = useRef(null);
  const searchInputRef = useRef(null);

  const isSearching = searchFocused || searchQuery.trim().length > 0;

  // Load trending hashtags, suggested accounts & reels for Explore chips/recent empty state
  useEffect(() => {
    let active = true;
    apiFetch('/api/posts/trending')
      .then((data) => {
        if (!active) return;
        setTrendingTags(data.hashtags || []);
        setSuggestedAccounts(data.suggestedUsers || []);
      })
      .catch(() => {});

    apiFetch('/api/instants')
      .then((data) => {
        if (!active) return;
        setExploreReels(data.instants || []);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  // Load recent searches when entering search mode
  useEffect(() => {
    if (!currentUser || !isSearching) return;
    apiFetch('/api/activity/search')
      .then((data) => setRecentSearches(data.recentSearches || []))
      .catch(() => {});
  }, [currentUser?.id, isSearching]);

  // Debounced unified search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults({ accounts: [], tags: [], reels: [], audio: [], posts: [] });
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    setSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (!cancelled) {
          setSearchResults({
            accounts: data.accounts || [],
            tags: data.tags || [],
            reels: data.reels || [],
            audio: data.audio || [],
            posts: data.posts || [],
          });
        }
      } catch {
        if (!cancelled) {
          setSearchResults({ accounts: [], tags: [], reels: [], audio: [], posts: [] });
        }
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  function toggleAudioPreview(track) {
    if (!track?.previewUrl) return;
    if (playingTrackId === track.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingTrackId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(track.previewUrl);
    audio.onended = () => setPlayingTrackId(null);
    audio.onerror = () => setPlayingTrackId(null);
    audioRef.current = audio;
    audio.play().catch(() => {});
    setPlayingTrackId(track.id);
  }

  function recordSearch(payload) {
    if (!currentUser) return;
    apiFetch('/api/activity/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
      .then(() => apiFetch('/api/activity/search'))
      .then((d) => setRecentSearches(d.recentSearches || []))
      .catch(() => {});
  }

  async function removeRecentSearch(id, e) {
    e.stopPropagation();
    setRecentSearches((prev) => prev.filter((item) => item.id !== id));
    apiFetch(`/api/activity/search/${id}`, { method: 'DELETE' }).catch(() => {});
  }

  async function clearAllRecentSearches() {
    setRecentSearches([]);
    apiFetch('/api/activity/search', { method: 'DELETE' }).catch(() => {});
  }

  async function handleFollowToggle(username, e) {
    e?.stopPropagation();
    if (!currentUser) return onRequireAuth?.();
    try {
      const data = await apiFetch(`/api/users/${username}/follow`, { method: 'POST' });
      const updateList = (list) =>
        list.map((u) => (u.username === username ? { ...u, followStatus: data.followStatus } : u));
      setSearchResults((prev) => ({ ...prev, accounts: updateList(prev.accounts) }));
      setSuggestedAccounts(updateList);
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

  function handleOpenAccount(account) {
    recordSearch({
      type: 'account',
      username: account.username,
      displayName: account.displayName,
      avatarUrl: account.avatarUrl,
      verified: account.verified,
      query: `@${account.username}`,
    });
    setSearchFocused(false);
    onProfileClick?.(account.username);
  }

  function handleOpenTag(tag, count) {
    const clean = String(tag).replace(/^#/, '').toLowerCase();
    recordSearch({
      type: 'tag',
      tag: clean,
      sublabel: count ? `${count} posts` : 'Hashtag',
      query: `#${clean}`,
    });
    setSearchFocused(false);
    onSearchChange('');
    setExploreCategory('for_you');
    onHashtagClick?.(clean);
  }

  function handleCancelSearch() {
    setSearchFocused(false);
    onSearchChange('');
    setSearchTab('top');
    searchInputRef.current?.blur();
  }

  function renderAccountRow(u) {
    const isMe = currentUser && Number(currentUser.id) === Number(u.id);
    return (
      <div
        key={u.id || u.username}
        onClick={() => handleOpenAccount(u)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && handleOpenAccount(u)}
        data-testid={`search-account-${u.username}`}
        className="w-full flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-[2px] rounded-full bg-gradient-to-tr from-amber-500 via-fuchsia-500 to-indigo-500 shrink-0">
            <img
              src={u.avatarUrl}
              alt={u.displayName}
              className="w-11 h-11 rounded-full object-cover bg-slate-900 border-2 border-white dark:border-[#07090E]"
            />
          </div>
          <div className="min-w-0 text-left">
            <div className="flex items-center gap-1">
              <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {u.username}
              </span>
              {u.verified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {u.displayName}
              {typeof u.followersCount === 'number' ? ` · ${u.followersCount} followers` : ''}
            </div>
          </div>
        </div>

        {!isMe && (
          <button
            type="button"
            onClick={(e) => handleFollowToggle(u.username, e)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold shrink-0 flex items-center gap-1 transition-colors ${
              u.followStatus === 'accepted'
                ? 'bg-slate-200 dark:bg-white/10 text-slate-800 dark:text-slate-200'
                : u.followStatus === 'pending'
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
            }`}
          >
            {u.followStatus === 'accepted' ? (
              <>
                <UserCheck className="w-3.5 h-3.5" /> Following
              </>
            ) : u.followStatus === 'pending' ? (
              <>
                <Lock className="w-3.5 h-3.5" /> Requested
              </>
            ) : (
              <>
                <UserPlus className="w-3.5 h-3.5" /> Follow
              </>
            )}
          </button>
        )}
      </div>
    );
  }

  function renderTagRow(t) {
    return (
      <button
        key={t.tag}
        type="button"
        onClick={() => handleOpenTag(t.tag, t.count)}
        data-testid={`search-tag-${t.tag}`}
        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors text-left"
      >
        <div className="w-11 h-11 rounded-full border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
          <Hash className="w-5 h-5 text-slate-700 dark:text-slate-200" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">#{t.tag}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {t.count} {t.count === 1 ? 'post' : 'posts'}
          </div>
        </div>
      </button>
    );
  }

  function renderAudioRow(track) {
    const isPlaying = playingTrackId === track.id;
    return (
      <div
        key={track.id}
        className="w-full flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm"
            style={{
              background: `linear-gradient(135deg, ${track.colorA || '#4f46e5'}, ${track.colorB || '#06b6d4'})`,
            }}
          >
            <Music2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 text-left">
            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{track.title}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {track.artist} · {track.genre}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => toggleAudioPreview(track)}
          aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className="w-9 h-9 rounded-full bg-slate-200 dark:bg-white/10 hover:bg-indigo-600 hover:text-white text-slate-800 dark:text-white flex items-center justify-center shrink-0 transition-colors"
        >
          {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
        </button>
      </div>
    );
  }

  function renderReelsGrid(reelsList) {
    if (!reelsList.length) {
      return (
        <div className="p-10 text-center text-xs text-slate-500">
          No matching Reels found.
        </div>
      );
    }
    return (
      <div className="p-1 grid grid-cols-3 gap-0.5 sm:gap-1">
        {reelsList.map((reel) => (
          <button
            key={reel.id}
            type="button"
            onClick={() => setSelectedReel(reel)}
            className="group relative aspect-[9/16] overflow-hidden bg-[#0D1119] text-left"
          >
            {reel.mediaUrl && reel.mediaType === 'video' ? (
              <video src={reel.mediaUrl} className="w-full h-full object-cover" muted playsInline />
            ) : reel.mediaUrl ? (
              <img src={reel.mediaUrl} alt={reel.title} className="w-full h-full object-cover" />
            ) : (
              <div
                className="w-full h-full p-2.5 flex flex-col justify-between"
                style={{ background: reel.bgGradient || 'linear-gradient(135deg, #312e81, #0f172a)' }}
              >
                <span className="text-[10px] font-bold text-white/80 truncate">@{reel.author?.username}</span>
                <p className="text-xs font-bold text-white line-clamp-3 leading-snug">{reel.title}</p>
                <span className="text-[10px] text-cyan-200 truncate">{reel.audioTag || 'Original audio'}</span>
              </div>
            )}
            <span className="absolute top-2 right-2 text-white drop-shadow">
              <Clapperboard className="w-4 h-4" />
            </span>
            <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex items-center justify-between text-[11px] font-bold text-white">
              <span className="flex items-center gap-1">
                <Play className="w-3 h-3 fill-white" /> {reel.likesCount ?? 0}
              </span>
              <span className="truncate max-w-[70px]">@{reel.author?.username}</span>
            </div>
          </button>
        ))}
      </div>
    );
  }

  function renderMosaicGrid(postList) {
    if (!postList.length) {
      return (
        <div className="p-12 text-center text-xs text-slate-500">
          No matching posts found. Try another keyword or hashtag!
        </div>
      );
    }
    return (
      <div className="p-0.5 sm:p-1 grid grid-cols-3 gap-0.5 sm:gap-1">
        {postList.map((post, idx) => {
          const isHeroTile = idx % 10 === 2 && postList.length >= 5;
          return (
            <button
              key={post.id}
              type="button"
              onClick={() => setSelectedPost(post)}
              className={`group relative overflow-hidden bg-[#0D1119] text-left ${
                isHeroTile ? 'col-span-2 row-span-2 aspect-square' : 'aspect-square'
              }`}
            >
              {post.mediaUrl ? (
                <img
                  src={post.mediaUrl}
                  alt={post.mediaAlt || post.content}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div
                  className={`w-full h-full p-2.5 sm:p-3 flex flex-col justify-between bg-gradient-to-br ${
                    TILE_GRADIENTS[idx % TILE_GRADIENTS.length]
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <img src={post.author.avatarUrl} alt={post.author.displayName} className="w-5 h-5 rounded-full" />
                    <span className="text-[11px] font-bold text-white truncate">@{post.author.username}</span>
                  </div>
                  <p className={`${isHeroTile ? 'text-sm line-clamp-5' : 'text-[11px] line-clamp-4'} text-slate-100 font-medium leading-snug`}>
                    {post.content}
                  </p>
                  <div className="text-[10px] text-cyan-300 truncate">
                    {post.hashtags?.slice(0, 2).map((t) => `#${t}`).join(' ')}
                  </div>
                </div>
              )}

              {post.geminiGenerated && (
                <span className="absolute top-2 right-2 p-1 rounded-full bg-black/60 text-cyan-300">
                  <Sparkles className="w-3 h-3" />
                </span>
              )}

              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4 text-white text-xs font-bold">
                <span className="flex items-center gap-1">
                  <Heart className="w-4 h-4 fill-white" /> {post.likesCount}
                </span>
                <span className="flex items-center gap-1">
                  <MessageCircle className="w-4 h-4 fill-white" /> {post.commentsCount}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="pb-16">
      {/* Instagram Sticky Search Header */}
      <div className="px-3 pt-3 pb-2.5 border-b border-slate-200 dark:border-white/10 sticky top-0 z-20 backdrop-blur-xl bg-white/90 dark:bg-[#07090E]/90 space-y-2.5">
        <div className="flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchQuery.trim()) {
                recordSearch({ type: 'query', query: searchQuery.trim() });
                onSearchSubmit?.(searchQuery.trim());
              }
            }}
            className="relative flex-1"
          >
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              data-testid="explore-search-input"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search"
              className="w-full pl-10 pr-9 py-2 rounded-xl bg-slate-100 dark:bg-[#161B26] border border-transparent focus:border-slate-300 dark:focus:border-white/20 text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  onSearchChange('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-300 dark:bg-white/20 text-slate-700 dark:text-white flex items-center justify-center"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </form>

          {isSearching ? (
            <button
              type="button"
              data-testid="explore-search-cancel"
              onClick={handleCancelSearch}
              className="text-sm font-semibold text-slate-700 dark:text-slate-200 px-1.5 py-1 shrink-0"
            >
              Cancel
            </button>
          ) : (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => setLayout('grid')}
                className={`p-1.5 rounded-md ${
                  layout === 'grid' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-white'
                }`}
                title="Explore Grid"
              >
                <Grid3X3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLayout('list')}
                className={`p-1.5 rounded-md ${
                  layout === 'list' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-white'
                }`}
                title="Feed List"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Instagram Search Tabs when typing */}
        {searchQuery.trim().length > 0 && (
          <div className="flex items-center border-b border-slate-200 dark:border-white/10 -mx-3 px-2 overflow-x-auto no-scrollbar">
            {SEARCH_TABS.map((tab) => {
              const active = searchTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`search-tab-${tab.id}`}
                  onClick={() => setSearchTab(tab.id)}
                  className={`flex-1 min-w-[64px] py-2 text-xs font-bold text-center border-b-2 transition-colors whitespace-nowrap ${
                    active
                      ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Explore Category Pills when browsing Explore Grid */}
        {!isSearching && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {activeTag && (
              <button
                type="button"
                onClick={onClearTag}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 text-xs font-bold flex items-center gap-1 shrink-0"
              >
                #{activeTag} <X className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClearTag?.();
                setExploreCategory('for_you');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 flex items-center gap-1 transition-colors ${
                exploreCategory === 'for_you' && !activeTag
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-black'
                  : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5" /> For you
            </button>
            <button
              type="button"
              onClick={() => {
                onClearTag?.();
                setExploreCategory('reels');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 flex items-center gap-1 transition-colors ${
                exploreCategory === 'reels' && !activeTag
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-black'
                  : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5" /> Reels
            </button>
            {trendingTags.slice(0, 6).map((t) => (
              <button
                key={t.tag}
                type="button"
                onClick={() => {
                  setExploreCategory('for_you');
                  onHashtagClick?.(t.tag);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-colors ${
                  activeTag === t.tag
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-black'
                    : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/15'
                }`}
              >
                #{t.tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* MODE 1: Recent Searches (focused + empty query) */}
      {isSearching && !searchQuery.trim() && (
        <div className="divide-y divide-slate-100 dark:divide-white/5">
          {recentSearches.length > 0 && (
            <div className="py-2">
              <div className="px-4 py-2 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900 dark:text-white">Recent</span>
                <button
                  type="button"
                  data-testid="clear-recent-searches"
                  onClick={clearAllRecentSearches}
                  className="text-xs font-bold text-indigo-400 hover:text-indigo-300"
                >
                  Clear all
                </button>
              </div>

              {recentSearches.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    if (item.type === 'account' && item.username) {
                      setSearchFocused(false);
                      onProfileClick?.(item.username);
                    } else if (item.type === 'tag' && item.tag) {
                      setSearchFocused(false);
                      onSearchChange('');
                      onHashtagClick?.(item.tag);
                    } else {
                      onSearchChange(item.query);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && onSearchChange(item.query)}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.type === 'account' && item.avatarUrl ? (
                      <img
                        src={item.avatarUrl}
                        alt={item.label}
                        className="w-11 h-11 rounded-full object-cover shrink-0 border border-white/10"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                        {item.type === 'tag' ? (
                          <Hash className="w-5 h-5 text-slate-400" />
                        ) : (
                          <Search className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {item.label}
                        </span>
                        {item.verified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                      </div>
                      {item.sublabel && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.sublabel}</div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label="Remove recent search"
                    onClick={(e) => removeRecentSearch(item.id, e)}
                    className="p-1.5 text-slate-400 hover:text-white shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {suggestedAccounts.length > 0 && (
            <div className="py-2">
              <div className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Suggested for you
              </div>
              {suggestedAccounts.map((u) => renderAccountRow(u))}
            </div>
          )}
        </div>
      )}

      {/* MODE 2: Tabbed Live Search Results */}
      {searchQuery.trim().length > 0 && (
        <div>
          {searchLoading ? (
            <div className="p-12 flex justify-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : searchTab === 'top' ? (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {searchResults.accounts.length > 0 && (
                <div className="py-1">
                  <div className="px-4 py-2 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Accounts</span>
                    {searchResults.accounts.length > 4 && (
                      <button
                        type="button"
                        onClick={() => setSearchTab('accounts')}
                        className="text-xs font-bold text-indigo-400"
                      >
                        See all
                      </button>
                    )}
                  </div>
                  {searchResults.accounts.slice(0, 4).map((u) => renderAccountRow(u))}
                </div>
              )}

              {searchResults.tags.length > 0 && (
                <div className="py-1">
                  <div className="px-4 py-2 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Tags</span>
                    {searchResults.tags.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setSearchTab('tags')}
                        className="text-xs font-bold text-indigo-400"
                      >
                        See all
                      </button>
                    )}
                  </div>
                  {searchResults.tags.slice(0, 3).map((t) => renderTagRow(t))}
                </div>
              )}

              {searchResults.audio.length > 0 && (
                <div className="py-1">
                  <div className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-500">Audio</div>
                  {searchResults.audio.slice(0, 2).map((track) => renderAudioRow(track))}
                </div>
              )}

              {searchResults.posts.length > 0 && (
                <div className="pt-2">
                  <div className="px-4 pb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Posts</div>
                  {renderMosaicGrid(searchResults.posts)}
                </div>
              )}

              {!searchResults.accounts.length &&
                !searchResults.tags.length &&
                !searchResults.audio.length &&
                !searchResults.reels.length &&
                !searchResults.posts.length && (
                  <div className="p-12 text-center text-xs text-slate-500">
                    No results found for "{searchQuery}".
                  </div>
                )}
            </div>
          ) : searchTab === 'accounts' ? (
            searchResults.accounts.length ? (
              <div className="py-1">{searchResults.accounts.map((u) => renderAccountRow(u))}</div>
            ) : (
              <div className="p-12 text-center text-xs text-slate-500">No matching accounts found.</div>
            )
          ) : searchTab === 'reels' ? (
            renderReelsGrid(searchResults.reels)
          ) : searchTab === 'audio' ? (
            searchResults.audio.length ? (
              <div className="py-1">{searchResults.audio.map((track) => renderAudioRow(track))}</div>
            ) : (
              <div className="p-12 text-center text-xs text-slate-500">No matching audio found.</div>
            )
          ) : searchResults.tags.length ? (
            <div className="py-1">{searchResults.tags.map((t) => renderTagRow(t))}</div>
          ) : (
            <div className="p-12 text-center text-xs text-slate-500">No matching hashtags found.</div>
          )}
        </div>
      )}

      {/* MODE 3: Default Explore Mosaic / Reels Grid */}
      {!isSearching && (
        loading ? (
          <div className="p-12 flex justify-center text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : exploreCategory === 'reels' && !activeTag ? (
          renderReelsGrid(exploreReels)
        ) : layout === 'grid' ? (
          renderMosaicGrid(posts)
        ) : (
          posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              onPostUpdated={onPostUpdated}
              onPostDeleted={onPostDeleted}
              onHashtagClick={onHashtagClick}
              onProfileClick={onProfileClick}
              onRequireAuth={onRequireAuth}
              onToast={onToast}
            />
          ))
        )
      )}

      {/* Grid Tile Lightbox Detail Modal */}
      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0D1119] border border-white/10 shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between sticky top-0 bg-white dark:bg-[#0D1119] z-10">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                @{selectedPost.author.username}’s Post
              </span>
              <button type="button" onClick={() => setSelectedPost(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <PostCard
              post={posts.find((p) => p.id === selectedPost.id) || selectedPost}
              currentUser={currentUser}
              onPostUpdated={(updated) => {
                onPostUpdated(updated);
                setSelectedPost(updated);
              }}
              onPostDeleted={(id) => {
                onPostDeleted(id);
                setSelectedPost(null);
              }}
              onHashtagClick={(tag) => {
                setSelectedPost(null);
                onHashtagClick(tag);
              }}
              onProfileClick={(handle) => {
                setSelectedPost(null);
                onProfileClick(handle);
              }}
              onRequireAuth={onRequireAuth}
              onToast={onToast}
            />
          </div>
        </div>
      )}

      {/* Reel Lightbox Preview Modal */}
      {selectedReel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl overflow-hidden bg-[#0D1119] border border-white/15 shadow-2xl">
            <div className="px-4 py-3 flex items-center justify-between border-b border-white/10">
              <button
                type="button"
                onClick={() => {
                  const u = selectedReel.author?.username;
                  setSelectedReel(null);
                  if (u) onProfileClick?.(u);
                }}
                className="flex items-center gap-2 text-left"
              >
                <img
                  src={selectedReel.author?.avatarUrl}
                  alt={selectedReel.author?.displayName}
                  className="w-7 h-7 rounded-full object-cover"
                />
                <span className="text-xs font-bold text-white">@{selectedReel.author?.username}</span>
              </button>
              <button type="button" onClick={() => setSelectedReel(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-[9/16] max-h-[65vh] w-full relative bg-black flex items-center justify-center">
              {selectedReel.mediaUrl && selectedReel.mediaType === 'video' ? (
                <video src={selectedReel.mediaUrl} controls autoPlay playsInline className="w-full h-full object-cover" />
              ) : selectedReel.mediaUrl ? (
                <img src={selectedReel.mediaUrl} alt={selectedReel.title} className="w-full h-full object-cover" />
              ) : (
                <div
                  className="w-full h-full p-6 flex flex-col justify-center items-center text-center gap-3"
                  style={{ background: selectedReel.bgGradient || 'linear-gradient(135deg, #312e81, #0f172a)' }}
                >
                  <Clapperboard className="w-10 h-10 text-white/80" />
                  <h3 className="text-lg font-extrabold text-white">{selectedReel.title}</h3>
                  {selectedReel.caption && <p className="text-xs text-white/80">{selectedReel.caption}</p>}
                </div>
              )}
            </div>
            <div className="p-3 flex items-center justify-between text-xs text-slate-300">
              <span className="truncate font-semibold">{selectedReel.title}</span>
              <span className="text-cyan-300 shrink-0">{selectedReel.audioTag || 'Original audio'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
