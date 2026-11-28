import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Camera,
  Edit3,
  Globe,
  Grid3X3,
  Heart,
  Link2,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Plus,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import PostCard from './PostCard';

export default function ProfileView({
  username,
  currentUser,
  onUserUpdated,
  onHashtagClick,
  onProfileClick,
  onMessageUser,
  onOpenInstants,
  onRequireAuth,
  onToast,
}) {
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [instants, setInstants] = useState([]);
  const [privateRestricted, setPrivateRestricted] = useState(false);
  const [subTab, setSubTab] = useState('posts'); // posts | instants | likes
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState(null);

  const [connectionsModal, setConnectionsModal] = useState(null); // { type: 'followers'|'following', users: [] }
  const [loadingConnections, setLoadingConnections] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    username: '',
    displayName: '',
    pronouns: '',
    bio: '',
    category: '',
    gender: 'prefer_not_to_say',
    links: [],
    location: '',
    avatarUrl: '',
    isPrivate: false,
    showAccountSuggestions: true,
    allowComments: 'everyone',
  });
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef(null);

  async function loadProfile() {
    setLoading(true);
    try {
      const [profData, postsData, instData] = await Promise.all([
        apiFetch(`/api/users/${username}`),
        apiFetch(
          subTab === 'likes'
            ? `/api/posts?username=${encodeURIComponent(username)}&liked=true`
            : `/api/posts?username=${encodeURIComponent(username)}`
        ),
        apiFetch(`/api/instants?username=${encodeURIComponent(username)}`),
      ]);
      setProfile(profData.profile);
      setPosts(postsData.posts || []);
      setInstants(instData.instants || []);
      setPrivateRestricted(Boolean(postsData.privateRestricted));
      const p = profData.profile;
      const initialLinks =
        Array.isArray(p.links) && p.links.length > 0
          ? p.links
          : p.website
          ? [{ title: 'Website', url: p.website }]
          : [];
      setEditForm({
        username: p.username || '',
        displayName: p.displayName || '',
        pronouns: p.pronouns || '',
        bio: p.bio || '',
        category: p.category || '',
        gender: p.gender || 'prefer_not_to_say',
        links: initialLinks,
        location: p.location || '',
        avatarUrl: p.avatarUrl || '',
        isPrivate: Boolean(p.isPrivate),
        showAccountSuggestions: p.showAccountSuggestions !== undefined ? Boolean(p.showAccountSuggestions) : true,
        allowComments: p.allowComments || 'everyone',
      });
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, [username, subTab]);

  async function openConnections(type) {
    setConnectionsModal({ type, users: [] });
    setLoadingConnections(true);
    try {
      const data = await apiFetch(`/api/users/${profile.username}/connections?type=${type}`);
      setConnectionsModal({ type, users: data.users || [] });
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoadingConnections(false);
    }
  }

  async function handleFollow() {
    if (!currentUser) return onRequireAuth?.();
    try {
      const data = await apiFetch(`/api/users/${profile.username}/follow`, { method: 'POST' });
      setProfile((p) => ({ ...p, followStatus: data.followStatus, followersCount: data.followersCount }));
      onToast?.(
        data.followStatus === 'pending'
          ? 'Follow request sent'
          : data.followStatus === 'accepted'
          ? `Following @${profile.username}`
          : `Unfollowed @${profile.username}`
      );
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleBlock() {
    if (!currentUser) return onRequireAuth?.();
    try {
      const data = await apiFetch(`/api/users/${profile.username}/block`, { method: 'POST' });
      setProfile((p) => ({ ...p, isBlocked: data.blocked, followStatus: data.blocked ? 'none' : p.followStatus }));
      onToast?.(data.blocked ? `Blocked @${profile.username}` : `Unblocked @${profile.username}`);
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleAvatarPick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const form = new FormData();
      form.append('media', file);
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      setEditForm((prev) => ({ ...prev, avatarUrl: data.url }));
      onToast?.('Profile photo uploaded');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  }

  function handleAddLink() {
    const rawUrl = newLinkUrl.trim();
    if (!rawUrl) return;
    const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    setEditForm((prev) => ({
      ...prev,
      links: [...(prev.links || []).slice(0, 4), { title: newLinkTitle.trim() || normalizedUrl.replace(/^https?:\/\//, ''), url: normalizedUrl }],
    }));
    setNewLinkTitle('');
    setNewLinkUrl('');
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiFetch('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      onUserUpdated?.(data.user);
      setEditing(false);
      if (data.user?.username && data.user.username !== profile?.username) {
        onProfileClick?.(data.user.username);
      } else {
        await loadProfile();
      }
      onToast?.('Profile updated');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !profile) {
    return (
      <div className="p-12 flex items-center justify-center text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (!profile) {
    return <div className="p-8 text-center text-slate-400">User not found.</div>;
  }

  const isMe = currentUser && Number(currentUser.id) === Number(profile.id);

  return (
    <div>
      {/* Instagram-style Profile Header */}
      <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-white/10 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-8">
          {/* Left Avatar with Instagram Story Ring */}
          <div className="p-[3px] rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-indigo-500 self-start shrink-0">
            <img
              src={profile.avatarUrl}
              alt={profile.displayName}
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-white dark:border-[#07090E] bg-indigo-500/20 object-cover"
            />
          </div>

          {/* Right Handle, Actions & Counters */}
          <div className="flex-1 min-w-0 space-y-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5 mr-2">
                <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">@{profile.username}</h1>
                {profile.verified && <BadgeCheck className="w-4 h-4 text-cyan-400" />}
                {profile.isPrivate && <Lock className="w-3.5 h-3.5 text-amber-400" title="Private Account" />}
              </div>

              {isMe ? (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="px-4 py-1.5 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit profile
                </button>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleFollow}
                    className={`px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      profile.followStatus === 'accepted'
                        ? 'bg-white/10 text-white hover:bg-rose-500/20 hover:text-rose-300'
                        : profile.followStatus === 'pending'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    {profile.followStatus === 'accepted' ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" /> Following
                      </>
                    ) : profile.followStatus === 'pending' ? (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Requested
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" /> Follow
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) return onRequireAuth?.();
                      onMessageUser?.(profile.username);
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-indigo-500/20 text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-cyan-400" /> Message
                  </button>

                  <button
                    type="button"
                    onClick={handleBlock}
                    className={`p-1.5 rounded-xl border text-xs ${
                      profile.isBlocked
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'border-slate-200 dark:border-white/10 text-slate-400 hover:text-rose-400'
                    }`}
                    title={profile.isBlocked ? 'Unblock user' : 'Block user'}
                  >
                    <ShieldAlert className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Classic Instagram Horizontal Stats */}
            <div className="flex items-center gap-6 text-sm">
              <span>
                <strong className="text-slate-900 dark:text-white">{profile.postsCount}</strong>{' '}
                <span className="text-slate-500">posts</span>
              </span>
              <button type="button" onClick={() => openConnections('followers')} className="hover:underline">
                <strong className="text-slate-900 dark:text-white">{profile.followersCount}</strong>{' '}
                <span className="text-slate-500">followers</span>
              </button>
              <button type="button" onClick={() => openConnections('following')} className="hover:underline">
                <strong className="text-slate-900 dark:text-white">{profile.followingCount}</strong>{' '}
                <span className="text-slate-500">following</span>
              </button>
            </div>

            {/* Bio & Links */}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">{profile.displayName}</span>
                {profile.pronouns && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">{profile.pronouns}</span>
                )}
              </div>
              {profile.category && (
                <div className="text-xs font-medium text-indigo-400">{profile.category}</div>
              )}
              {profile.bio && (
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{profile.bio}</p>
              )}
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                {profile.location && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> {profile.location}
                  </span>
                )}
                {Array.isArray(profile.links) && profile.links.length > 0 ? (
                  profile.links.map((lk, idx) => (
                    <a
                      key={idx}
                      href={lk.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-cyan-400 hover:underline font-medium"
                    >
                      <Link2 className="w-3 h-3" /> {lk.title || lk.url.replace(/^https?:\/\//, '')}
                    </a>
                  ))
                ) : profile.website ? (
                  <a
                    href={profile.website}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-cyan-400 hover:underline font-medium"
                  >
                    <Globe className="w-3 h-3" /> {profile.website.replace(/^https?:\/\//, '')}
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Instagram 3-Tab Switcher: POSTS | INSTANTS | LIKED */}
        <div className="grid grid-cols-3 border-t border-slate-200 dark:border-white/10 pt-2">
          <button
            type="button"
            onClick={() => setSubTab('posts')}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 border-t-2 -mt-[9px] transition-colors ${
              subTab === 'posts'
                ? 'border-white text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 hover:text-slate-300'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" /> POSTS
          </button>
          <button
            type="button"
            onClick={() => setSubTab('instants')}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 border-t-2 -mt-[9px] transition-colors ${
              subTab === 'instants'
                ? 'border-white text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 hover:text-slate-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5" /> INSTANTS
          </button>
          <button
            type="button"
            onClick={() => setSubTab('likes')}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 border-t-2 -mt-[9px] transition-colors ${
              subTab === 'likes'
                ? 'border-white text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 hover:text-slate-300'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" /> LIKED
          </button>
        </div>
      </div>

      {/* Content Grid / Privacy Wall */}
      {profile.isBlocked ? (
        <div className="p-10 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">You blocked @{profile.username}</h3>
          <p className="text-xs text-slate-400">Their posts, stories, and direct messages are hidden while blocked.</p>
          <button
            type="button"
            onClick={handleBlock}
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-emerald-500/20 text-xs font-bold text-white"
          >
            Unblock @{profile.username}
          </button>
        </div>
      ) : privateRestricted ? (
        <div className="p-10 text-center space-y-2">
          <Lock className="w-8 h-8 text-amber-400 mx-auto" />
          <h3 className="text-sm font-bold text-white">This account is private</h3>
          <p className="text-xs text-slate-400">
            Follow @{profile.username} to view their posts and media once approved.
          </p>
        </div>
      ) : subTab === 'instants' ? (
        instants.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">No Instants yet.</div>
        ) : (
          <div className="p-1.5 grid grid-cols-3 gap-1.5">
            {instants.map((inst) => (
              <button
                key={inst.id}
                type="button"
                onClick={() => onOpenInstants?.()}
                className="group relative aspect-[3/4] rounded-xl overflow-hidden border border-white/10 text-left"
                style={{ background: inst.bgGradient }}
              >
                {inst.mediaUrl && (
                  <img src={inst.mediaUrl} alt={inst.title} className="w-full h-full object-cover opacity-80" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent p-2.5 flex flex-col justify-end">
                  <div className="text-[11px] font-bold text-white line-clamp-2">{inst.title}</div>
                  <div className="text-[10px] text-slate-300 flex items-center gap-2 mt-1">
                    <span className="flex items-center gap-0.5"><Heart className="w-3 h-3" /> {inst.likesCount}</span>
                    <span>{inst.durationSec}s</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )
      ) : posts.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500">No posts here yet.</div>
      ) : (
        <div className="p-1.5 grid grid-cols-3 gap-1.5">
          {posts.map((post) => (
            <button
              key={post.id}
              type="button"
              onClick={() => setSelectedPost(post)}
              className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 bg-[#0D1119] text-left"
            >
              {post.mediaUrl ? (
                <img src={post.mediaUrl} alt={post.mediaAlt || post.content} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full p-2.5 bg-gradient-to-br from-indigo-950 via-[#0D1119] to-cyan-950 flex flex-col justify-between">
                  <p className="text-[11px] text-slate-100 font-medium line-clamp-4 leading-snug">{post.content}</p>
                  {post.music && (
                    <span className="text-[9px] text-cyan-300 truncate">♫ {post.music.title}</span>
                  )}
                </div>
              )}
              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 text-white text-xs font-bold">
                <span className="flex items-center gap-1"><Heart className="w-4 h-4 fill-white" /> {post.likesCount}</span>
                <span className="flex items-center gap-1"><MessageCircle className="w-4 h-4 fill-white" /> {post.commentsCount}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Post Lightbox Modal */}
      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0D1119] border border-white/10 shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between sticky top-0 bg-white dark:bg-[#0D1119] z-10">
              <span className="text-xs font-bold text-slate-900 dark:text-white">Post</span>
              <button type="button" onClick={() => setSelectedPost(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <PostCard
              post={posts.find((p) => p.id === selectedPost.id) || selectedPost}
              currentUser={currentUser}
              onPostUpdated={(updated) => {
                setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                setSelectedPost(updated);
              }}
              onPostDeleted={(id) => {
                setPosts((prev) => prev.filter((p) => p.id !== id));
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

      {/* Followers / Following Modal */}
      {connectionsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#0D1119] border border-white/10 overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white capitalize">{connectionsModal.type}</h2>
              <button type="button" onClick={() => setConnectionsModal(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 max-h-80 overflow-y-auto space-y-2">
              {loadingConnections ? (
                <div className="py-8 flex justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
              ) : connectionsModal.users.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No {connectionsModal.type} yet.</p>
              ) : (
                connectionsModal.users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setConnectionsModal(null);
                      onProfileClick(u.username);
                    }}
                    className="w-full p-2 rounded-xl hover:bg-white/5 flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={u.avatarUrl} alt={u.displayName} className="w-9 h-9 rounded-full" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{u.displayName}</div>
                        <div className="text-[11px] text-slate-400 truncate">@{u.username}</div>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Instagram-style Edit Profile Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0D1119] border border-white/10 p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="text-base font-extrabold text-white">Edit profile</h2>
              <button type="button" onClick={() => setEditing(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Profile Photo Banner Card (Instagram-exact) */}
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src={editForm.avatarUrl || profile.avatarUrl}
                  alt={editForm.displayName}
                  className="w-14 h-14 rounded-full object-cover bg-indigo-500/20 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">@{editForm.username || profile.username}</div>
                  <div className="text-xs text-slate-400 truncate">{editForm.displayName || profile.displayName}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarPick}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  Change photo
                </button>
                {editForm.avatarUrl && !editForm.avatarUrl.includes('api.dicebear.com') && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((prev) => ({
                        ...prev,
                        avatarUrl: `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(prev.username || 'nexis')}&backgroundColor=6366f1`,
                      }))
                    }
                    className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                    title="Remove custom photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Name & Username */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Name</label>
                <input
                  type="text"
                  maxLength={60}
                  value={editForm.displayName}
                  onChange={(e) => setEditForm({ ...editForm, displayName: e.target.value })}
                  placeholder="Full name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                  data-testid="edit-profile-name"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  maxLength={30}
                  value={editForm.username}
                  onChange={(e) => setEditForm({ ...editForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
                  placeholder="username"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                  data-testid="edit-profile-username"
                />
              </div>
            </div>

            {/* Pronouns & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Pronouns</label>
                <input
                  type="text"
                  maxLength={24}
                  value={editForm.pronouns}
                  onChange={(e) => setEditForm({ ...editForm, pronouns: e.target.value })}
                  placeholder="e.g. they/them, he/him, she/her"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                  data-testid="edit-profile-pronouns"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Category</label>
                <select
                  value={editForm.category}
                  onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                  data-testid="edit-profile-category"
                >
                  <option value="">None</option>
                  <option value="Digital Creator">Digital Creator</option>
                  <option value="Software Engineer">Software Engineer</option>
                  <option value="Designer">Designer</option>
                  <option value="Photographer">Photographer</option>
                  <option value="Artist">Artist</option>
                  <option value="Musician">Musician</option>
                  <option value="Entrepreneur">Entrepreneur</option>
                  <option value="Public Figure">Public Figure</option>
                </select>
              </div>
            </div>

            {/* Bio with 150-char Instagram counter */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-300">Bio</label>
                <span className="text-[11px] text-slate-400">{(editForm.bio || '').length} / 150</span>
              </div>
              <textarea
                rows={3}
                maxLength={150}
                value={editForm.bio}
                onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                placeholder="Write a short bio..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white resize-none focus:outline-none focus:border-indigo-500"
                data-testid="edit-profile-bio"
              />
            </div>

            {/* External Links */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-300">
                Links ({(editForm.links || []).length}/5)
              </label>
              {(editForm.links || []).map((lk, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{lk.title || 'Link'}</div>
                    <div className="text-[11px] text-cyan-400 truncate">{lk.url}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((prev) => ({
                        ...prev,
                        links: prev.links.filter((_, i) => i !== idx),
                      }))
                    }
                    className="p-1 text-slate-400 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {(editForm.links || []).length < 5 && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newLinkTitle}
                    onChange={(e) => setNewLinkTitle(e.target.value)}
                    placeholder="Title (e.g. Portfolio)"
                    className="sm:w-36 px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    placeholder="https://yourwebsite.com"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                    data-testid="edit-profile-link-url"
                  />
                  <button
                    type="button"
                    onClick={handleAddLink}
                    disabled={!newLinkUrl.trim()}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-bold text-white flex items-center justify-center gap-1"
                    data-testid="edit-profile-add-link"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              )}
            </div>

            {/* Gender & Location */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Gender</label>
                <select
                  value={editForm.gender}
                  onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="prefer_not_to_say">Prefer not to say</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="custom">Custom</option>
                </select>
                <p className="text-[10px] text-slate-500 mt-1">This won&apos;t be part of your public profile.</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Location</label>
                <input
                  type="text"
                  maxLength={80}
                  value={editForm.location}
                  onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                  placeholder="City, Country"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090E] border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Instagram Account Suggestions & Privacy Toggles */}
            <div className="space-y-2.5">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Show account suggestions on profiles</div>
                  <div className="text-[11px] text-slate-400">
                    Choose whether people can see similar account suggestions on your profile
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={editForm.showAccountSuggestions}
                  onChange={(e) => setEditForm({ ...editForm, showAccountSuggestions: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 shrink-0"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div className="pr-3">
                  <div className="text-xs font-semibold text-white">Private Account</div>
                  <div className="text-[11px] text-slate-400">Require follow approval to view posts &amp; stories</div>
                </div>
                <input
                  type="checkbox"
                  checked={editForm.isPrivate}
                  onChange={(e) => setEditForm({ ...editForm, isPrivate: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 shrink-0"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
                data-testid="edit-profile-submit"
              >
                {saving ? 'Submitting...' : 'Submit'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
