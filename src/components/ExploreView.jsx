import React, { useState } from 'react';
import { Grid3X3, Heart, List, Loader2, MessageCircle, Search, Sparkles, X } from 'lucide-react';
import PostCard from './PostCard';

const TILE_GRADIENTS = [
  'from-indigo-900/80 via-[#0D1119] to-cyan-900/70',
  'from-slate-900 via-purple-950/70 to-indigo-950',
  'from-emerald-950/80 via-[#0D1119] to-sky-950/80',
  'from-rose-950/70 via-[#0D1119] to-indigo-950',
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

  return (
    <div>
      <div className="p-4 border-b border-slate-200 dark:border-white/10 sticky top-0 z-10 backdrop-blur-xl bg-white/85 dark:bg-[#07090E]/85 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">Explore NEXIS</h1>
            {activeTag && (
              <button
                type="button"
                onClick={onClearTag}
                className="px-2.5 py-1 rounded-full bg-cyan-500/20 text-cyan-300 text-xs font-semibold flex items-center gap-1"
              >
                #{activeTag} <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => setLayout('grid')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                layout === 'grid' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-white'
              }`}
              title="Instagram Explore Grid"
            >
              <Grid3X3 className="w-3.5 h-3.5" /> Grid
            </button>
            <button
              type="button"
              onClick={() => setLayout('list')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                layout === 'list' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-white'
              }`}
              title="Feed List"
            >
              <List className="w-3.5 h-3.5" /> Feed
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.(searchQuery);
          }}
          className="relative"
        >
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search topics, posts, #hashtags, or @creators..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#0D1119] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </form>
      </div>

      {loading ? (
        <div className="p-12 flex justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : posts.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-500">
          No matching posts found. Try another keyword or hashtag!
        </div>
      ) : layout === 'grid' ? (
        <div className="p-1.5 grid grid-cols-3 gap-1.5">
          {posts.map((post, idx) => {
            const isHeroTile = idx % 7 === 0 && posts.length >= 4;
            return (
              <button
                key={post.id}
                type="button"
                onClick={() => setSelectedPost(post)}
                className={`group relative overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-[#0D1119] text-left ${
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
                    className={`w-full h-full p-3 flex flex-col justify-between bg-gradient-to-br ${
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

                {/* Hover stats overlay */}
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
    </div>
  );
}
