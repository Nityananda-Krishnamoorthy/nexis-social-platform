import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Heart,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Repeat2,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { renderRichText, timeAgo } from '../utils/format';
import MusicPlayerChip from './MusicPlayerChip';

export default function PostCard({
  post,
  currentUser,
  onPostUpdated,
  onPostDeleted,
  onHashtagClick,
  onProfileClick,
  onRequireAuth,
  onToast,
}) {
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const [aiAnalysis, setAiAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const [inView, setInView] = useState(false);
  const articleRef = useRef(null);

  useEffect(() => {
    if (!post.music?.previewUrl || !articleRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio >= 0.6),
      { threshold: [0.6] }
    );
    observer.observe(articleRef.current);
    return () => observer.disconnect();
  }, [post.music?.previewUrl]);

  const isOwner = currentUser && Number(currentUser.id) === Number(post.author.id);

  async function toggleLike(forceLike = false) {
    if (!currentUser) return onRequireAuth?.();
    if (forceLike && post.likedByMe) return;
    const optimisticLiked = !post.likedByMe;
    onPostUpdated({
      ...post,
      likedByMe: optimisticLiked,
      likesCount: Math.max(0, post.likesCount + (optimisticLiked ? 1 : -1)),
    });
    try {
      const data = await apiFetch(`/api/posts/${post.id}/like`, { method: 'POST' });
      onPostUpdated({ ...post, likedByMe: data.liked, likesCount: data.likesCount });
    } catch (err) {
      onPostUpdated(post);
      onToast?.(err.message, 'error');
    }
  }

  function handleDoubleTapLike() {
    setHeartBurst(true);
    setTimeout(() => setHeartBurst(false), 700);
    toggleLike(true);
  }

  async function toggleBookmark() {
    if (!currentUser) return onRequireAuth?.();
    const optimistic = !post.bookmarkedByMe;
    onPostUpdated({
      ...post,
      bookmarkedByMe: optimistic,
      bookmarksCount: Math.max(0, post.bookmarksCount + (optimistic ? 1 : -1)),
    });
    try {
      const data = await apiFetch(`/api/posts/${post.id}/bookmark`, { method: 'POST' });
      onPostUpdated({ ...post, bookmarkedByMe: data.bookmarked, bookmarksCount: data.bookmarksCount });
      onToast?.(data.bookmarked ? 'Saved to Bookmarks' : 'Removed from Bookmarks');
    } catch (err) {
      onPostUpdated(post);
      onToast?.(err.message, 'error');
    }
  }

  async function toggleRepost() {
    if (!currentUser) return onRequireAuth?.();
    try {
      const data = await apiFetch(`/api/posts/${post.id}/repost`, { method: 'POST', body: JSON.stringify({}) });
      onPostUpdated({ ...post, repostedByMe: data.reposted, repostsCount: data.repostsCount });
      onToast?.(data.reposted ? 'Reposted to your followers' : 'Removed repost');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleToggleComments() {
    const next = !showComments;
    setShowComments(next);
    if (next && comments.length === 0) {
      setLoadingComments(true);
      try {
        const data = await apiFetch(`/api/posts/${post.id}/comments`);
        setComments(data.comments || []);
      } catch (err) {
        onToast?.(err.message, 'error');
      } finally {
        setLoadingComments(false);
      }
    }
  }

  async function handleAddComment(e, overrideText = null) {
    if (e) e.preventDefault();
    if (!currentUser) return onRequireAuth?.();
    const text = (overrideText ?? commentText).trim();
    if (!text) return;

    setSubmittingComment(true);
    try {
      const data = await apiFetch(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
      const added = [data.comment, data.aiReplyComment].filter(Boolean);
      setComments((prev) => [...prev, ...added]);
      setShowComments(true);
      if (overrideText === null) setCommentText('');
      onPostUpdated({ ...post, commentsCount: data.commentsCount });
      if (data.aiReplyComment) {
        onToast?.('@gemini replied in thread');
      }
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleAskGemini() {
    setMenuOpen(false);
    if (aiAnalysis) {
      setAiAnalysis(null);
      return;
    }
    setAnalyzing(true);
    try {
      const data = await apiFetch('/api/gemini/analyze-post', {
        method: 'POST',
        body: JSON.stringify({ postId: post.id }),
      });
      setAiAnalysis(data);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleDelete() {
    setMenuOpen(false);
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
      onPostDeleted?.(post.id);
      onToast?.('Post deleted');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  return (
    <article
      ref={articleRef}
      className="border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#07090E] pb-3"
    >
      {post.repostOf && (
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-4 pt-2.5">
          <Repeat2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>
            Reposted by <strong className="text-slate-700 dark:text-slate-200">@{post.author.username}</strong>
          </span>
        </div>
      )}

      {/* Instagram-style Post Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => onProfileClick?.(post.author.username)}
            className="p-[2px] rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-indigo-500 shrink-0"
          >
            <img
              src={post.author.avatarUrl}
              alt={post.author.displayName}
              className="w-8 h-8 rounded-full object-cover border-2 border-white dark:border-[#07090E] bg-indigo-500/20"
            />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => onProfileClick?.(post.author.username)}
                className="font-bold text-xs text-slate-900 dark:text-white hover:underline truncate"
              >
                {post.author.displayName}
              </button>
              {post.author.verified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
              <span className="text-slate-500 text-xs">•</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">{timeAgo(post.createdAt)}</span>
              {post.visibility === 'followers' && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-amber-500/15 text-amber-400">
                  <Lock className="w-2.5 h-2.5" /> Close
                </span>
              )}
              {post.geminiGenerated && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-indigo-500/15 text-cyan-300">
                  <Sparkles className="w-2.5 h-2.5" /> Gemini
                </span>
              )}
            </div>

            {post.music ? (
              <div className="text-[11px] text-cyan-400 flex items-center gap-1 truncate">
                <Music2 className="w-3 h-3 shrink-0" />
                <span className="truncate">{post.music.title} • {post.music.artist}</span>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 truncate">@{post.author.username}</div>
            )}
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-white/10"
            aria-label="More post options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1 w-44 rounded-xl bg-[#0D1119] border border-white/15 shadow-2xl py-1 z-20">
              <button
                type="button"
                onClick={handleAskGemini}
                className="w-full px-3 py-2 text-left text-xs text-cyan-300 hover:bg-white/5 flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" /> {aiAnalysis ? 'Hide Gemini TL;DR' : 'Ask Gemini TL;DR'}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}/?post=${post.id}`).catch(() => {});
                  setMenuOpen(false);
                  onToast?.('Post link copied');
                }}
                className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/5 flex items-center gap-2"
              >
                <Link2 className="w-3.5 h-3.5" /> Copy Link
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="w-full px-3 py-2 text-left text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Post
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Edge-to-Edge Media Stage with Double-Tap Heart Burst */}
      {post.mediaUrl && (
        <div
          onDoubleClick={handleDoubleTapLike}
          className="relative bg-[#0D1119] border-y border-slate-200 dark:border-white/10 select-none cursor-pointer overflow-hidden"
        >
          <img
            src={post.mediaUrl}
            alt={post.mediaAlt || 'Post attachment'}
            className="w-full max-h-[540px] object-cover"
            loading="lazy"
          />
          {heartBurst && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Heart className="w-24 h-24 text-white fill-rose-500 drop-shadow-2xl animate-pop" />
            </div>
          )}
          {post.mediaAlt && (
            <div className="px-4 py-1.5 bg-black/55 text-[11px] text-slate-300">
              ALT: {post.mediaAlt}
            </div>
          )}
        </div>
      )}

      {/* Repost Quote Box */}
      {post.repostOf && (
        <div className="mx-4 mt-2 p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/[0.03]">
          <div className="flex items-center gap-2 mb-1.5">
            <img src={post.repostOf.author.avatarUrl} alt={post.repostOf.author.displayName} className="w-5 h-5 rounded-full" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">{post.repostOf.author.displayName}</span>
            <span className="text-xs text-slate-500">@{post.repostOf.author.username}</span>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{post.repostOf.content}</p>
          {post.repostOf.mediaUrl && (
            <img
              src={post.repostOf.mediaUrl}
              alt={post.repostOf.mediaAlt || 'Repost media'}
              className="mt-2.5 rounded-xl max-h-64 w-full object-cover border border-white/10"
            />
          )}
        </div>
      )}

      {/* Text-only visual post body (when no media attached) */}
      {!post.mediaUrl && post.content && (
        <div
          onDoubleClick={handleDoubleTapLike}
          className="px-4 py-2 text-[15px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words relative cursor-pointer"
        >
          {renderRichText(post.content, {
            onHashtagClick,
            onMentionClick: (handle) => onProfileClick?.(handle),
          })}
          {heartBurst && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Heart className="w-16 h-16 text-rose-500 fill-rose-500 animate-pop" />
            </div>
          )}
        </div>
      )}

      {/* Attached Music Auto-Player */}
      {post.music && (
        <div className="px-4 mt-2.5">
          <MusicPlayerChip music={post.music} autoPlay={inView} />
        </div>
      )}

      {/* Instagram Action Bar: Left icons + Bookmark far-right */}
      <div className="px-4 pt-3 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => toggleLike(false)}
            className={`transition-transform active:scale-90 ${
              post.likedByMe ? 'text-rose-500 animate-pop' : 'text-slate-700 dark:text-slate-200 hover:text-rose-500'
            }`}
            aria-label="Like post"
          >
            <Heart className={`w-6 h-6 ${post.likedByMe ? 'fill-rose-500' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleToggleComments}
            className="text-slate-700 dark:text-slate-200 hover:text-cyan-400 transition-colors"
            aria-label="Comment on post"
          >
            <MessageCircle className="w-6 h-6" />
          </button>

          <button
            type="button"
            onClick={toggleRepost}
            className={`transition-colors ${
              post.repostedByMe ? 'text-emerald-400' : 'text-slate-700 dark:text-slate-200 hover:text-emerald-400'
            }`}
            aria-label="Repost"
          >
            <Repeat2 className="w-6 h-6" />
          </button>

          <button
            type="button"
            onClick={handleAskGemini}
            disabled={analyzing}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-all ${
              aiAnalysis
                ? 'gemini-gradient text-white shadow'
                : 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-400/20'
            }`}
          >
            {analyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
            {aiAnalysis ? 'Hide TL;DR' : 'Ask Gemini'}
          </button>
        </div>

        <button
          type="button"
          onClick={toggleBookmark}
          className={`transition-colors ${
            post.bookmarkedByMe ? 'text-indigo-400' : 'text-slate-700 dark:text-slate-200 hover:text-indigo-400'
          }`}
          aria-label="Save bookmark"
        >
          <Bookmark className={`w-6 h-6 ${post.bookmarkedByMe ? 'fill-indigo-400' : ''}`} />
        </button>
      </div>

      {/* Likes & Caption Summary */}
      <div className="px-4 pt-2 space-y-1.5">
        <div className="text-xs font-bold text-slate-900 dark:text-white">
          {post.likesCount} {post.likesCount === 1 ? 'like' : 'likes'}
          {post.repostsCount > 0 ? ` • ${post.repostsCount} reposts` : ''}
        </div>

        {post.mediaUrl && post.content && (
          <div className="text-[13px] leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
            <button
              type="button"
              onClick={() => onProfileClick?.(post.author.username)}
              className="font-bold text-slate-900 dark:text-white mr-1.5 hover:underline"
            >
              {post.author.username}
            </button>
            {renderRichText(post.content, {
              onHashtagClick,
              onMentionClick: (handle) => onProfileClick?.(handle),
            })}
          </div>
        )}

        {post.commentsCount > 0 && !showComments && (
          <button
            type="button"
            onClick={handleToggleComments}
            className="text-xs text-slate-500 hover:text-slate-300 block"
          >
            View all {post.commentsCount} {post.commentsCount === 1 ? 'comment' : 'comments'}
          </button>
        )}

        {/* Gemini AI Insights Card */}
        {aiAnalysis && (
          <div className="mt-2 p-3.5 rounded-2xl gemini-border space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Gemini Thread Insights
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-slate-300">
                Sentiment: {aiAnalysis.sentiment} • {aiAnalysis.mode === 'live' ? 'Gemini 2.5 Flash' : 'Smart Demo'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-200">{aiAnalysis.summary}</p>
            {aiAnalysis.keyTakeaways?.length > 0 && (
              <ul className="space-y-1 text-[11px] text-slate-400 list-disc pl-4">
                {aiAnalysis.keyTakeaways.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
            {aiAnalysis.suggestedReplies?.length > 0 && (
              <div className="pt-1 space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  1-Click Smart Replies
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {aiAnalysis.suggestedReplies.map((reply, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setShowComments(true);
                        setCommentText(reply);
                      }}
                      className="text-left px-2.5 py-1 rounded-lg bg-white/5 hover:bg-indigo-500/20 border border-white/10 text-[11px] text-slate-200 transition-colors"
                    >
                      “{reply}”
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Expanded Comments Drawer */}
        {showComments && (
          <div className="pt-2 space-y-2.5">
            {loadingComments ? (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading comments...
              </div>
            ) : comments.length === 0 ? (
              <p className="text-xs text-slate-500">
                No comments yet. Mention <span className="text-cyan-400 font-semibold">@gemini</span> to ask AI!
              </p>
            ) : (
              <div className="space-y-2">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className={`p-2 rounded-xl flex gap-2 ${
                      c.isAi ? 'gemini-border' : 'bg-slate-100 dark:bg-white/[0.03]'
                    }`}
                  >
                    <img src={c.author.avatarUrl} alt={c.author.displayName} className="w-6 h-6 rounded-full shrink-0" />
                    <div className="min-w-0 flex-1 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white mr-1.5">@{c.author.username}</span>
                      {c.isAi && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold gemini-gradient text-white mr-1.5">
                          AI
                        </span>
                      )}
                      <span className="text-slate-700 dark:text-slate-200">{c.content}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Inline Instagram Comment Input */}
        <form onSubmit={(e) => handleAddComment(e)} className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={commentText}
            onFocus={() => {
              if (!currentUser) onRequireAuth?.();
            }}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Add a comment... (or @gemini)"
            className="flex-1 bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none py-1"
          />
          {commentText.trim() && (
            <button
              type="submit"
              disabled={submittingComment}
              className="text-xs font-bold text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
            >
              {submittingComment ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
              Post
            </button>
          )}
        </form>
      </div>
    </article>
  );
}
