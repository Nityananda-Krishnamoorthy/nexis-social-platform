import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellOff,
  Bomb,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Eye,
  Flame,
  ImagePlus,
  Info,
  Loader2,
  Lock,
  LogOut,
  MessageSquarePlus,
  Palette,
  Phone,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  computeSafetyFingerprint,
  decryptDirectMessage,
  encryptDirectMessage,
  encryptGroupEnvelopes,
  ensureUserE2eeKeys,
  getStoredKeyPair,
} from '../utils/e2ee';
import { timeAgo } from '../utils/format';
import NotesBar from './NotesBar';

const CHAT_THEMES = {
  obsidian: {
    label: 'Obsidian',
    swatch: 'from-slate-700 to-slate-900',
    threadBg: 'bg-transparent',
    myBubble: 'bg-gradient-to-br from-indigo-600 to-cyan-600 text-white',
    accent: 'text-cyan-400',
  },
  indigo: {
    label: 'Midnight Iris',
    swatch: 'from-indigo-500 to-purple-600',
    threadBg: 'bg-gradient-to-b from-indigo-950/35 via-[#07090E] to-purple-950/30',
    myBubble: 'bg-gradient-to-br from-indigo-500 to-purple-600 text-white',
    accent: 'text-indigo-300',
  },
  rose: {
    label: 'Sunset Rose',
    swatch: 'from-rose-500 to-orange-500',
    threadBg: 'bg-gradient-to-b from-rose-950/35 via-[#07090E] to-amber-950/20',
    myBubble: 'bg-gradient-to-br from-rose-500 to-orange-500 text-white',
    accent: 'text-rose-300',
  },
  emerald: {
    label: 'Neon Mint',
    swatch: 'from-emerald-500 to-teal-500',
    threadBg: 'bg-gradient-to-b from-emerald-950/35 via-[#07090E] to-teal-950/25',
    myBubble: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
    accent: 'text-emerald-300',
  },
  amber: {
    label: 'Solar Gold',
    swatch: 'from-amber-500 to-pink-500',
    threadBg: 'bg-gradient-to-b from-amber-950/30 via-[#07090E] to-pink-950/25',
    myBubble: 'bg-gradient-to-br from-amber-500 to-pink-600 text-white',
    accent: 'text-amber-300',
  },
  mono: {
    label: 'Monochrome',
    swatch: 'from-zinc-400 to-zinc-700',
    threadBg: 'bg-gradient-to-b from-zinc-900/60 via-[#050608] to-zinc-950',
    myBubble: 'bg-zinc-200 text-zinc-950',
    accent: 'text-zinc-300',
  },
};

const DISAPPEARING_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 10, label: '10 seconds' },
  { value: 3600, label: '1 hour' },
  { value: 86400, label: '24 hours' },
  { value: 604800, label: '7 days' },
];

function formatDisappearingLabel(sec) {
  if (!sec || sec <= 0) return null;
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) return `${Math.round(sec / 3600)}h`;
  return `${Math.round(sec / 86400)}d`;
}

function getConversationTitle(conv) {
  if (!conv) return '';
  if (conv.isGroup) return conv.groupName || 'Encrypted Group';
  return conv.peer?.displayName || conv.peer?.username || 'Direct Chat';
}

export default function MessagesView({
  currentUser,
  initialTargetUsername = '',
  onTargetConsumed,
  onUnreadTotalChange,
  onProfileClick,
  onStartCall,
  onRequireAuth,
  onToast,
}) {
  const [myKeyPair, setMyKeyPair] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [decryptedPreviews, setDecryptedPreviews] = useState({});
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [text, setText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [viewOnce, setViewOnce] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);

  const [typingUserName, setTypingUserName] = useState('');
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatMode, setNewChatMode] = useState('dm'); // 'dm' | 'group'
  const [groupNameInput, setGroupNameInput] = useState('');
  const [selectedGroupMembers, setSelectedGroupMembers] = useState([]);
  const [creatingChat, setCreatingChat] = useState(false);

  const [peopleSearch, setPeopleSearch] = useState('');
  const [people, setPeople] = useState([]);

  const [showSafetyInfo, setShowSafetyInfo] = useState(false);
  const [showChatInfo, setShowChatInfo] = useState(false);
  const [safetyFingerprint, setSafetyFingerprint] = useState('');
  const [suggestingReply, setSuggestingReply] = useState(false);

  // Search in chat
  const [showSearchInChat, setShowSearchInChat] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);

  // Protected View-Once Viewer
  const [viewingOnceMsg, setViewingOnceMsg] = useState(null);
  const [captureBlurred, setCaptureBlurred] = useState(false);

  // Group settings add-member
  const [addMemberUsername, setAddMemberUsername] = useState('');
  const [editingGroupName, setEditingGroupName] = useState('');

  const bottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimerRef = useRef(null);
  const messageRefs = useRef({});
  const activeConvIdRef = useRef(activeConvId);
  activeConvIdRef.current = activeConvId;

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const activeTheme = CHAT_THEMES[activeConversation?.theme] || CHAT_THEMES.obsidian;

  useEffect(() => {
    setEditingGroupName(activeConversation?.groupName || '');
  }, [activeConversation?.id, activeConversation?.groupName]);

  // Ensure local ECDH keypair exists & is registered
  useEffect(() => {
    if (!currentUser) return;
    const stored = getStoredKeyPair(currentUser.id);
    if (stored?.publicKeyJwk && stored?.privateKeyJwk) {
      setMyKeyPair(stored);
      return;
    }
    ensureUserE2eeKeys(currentUser.id, apiFetch).then(setMyKeyPair);
  }, [currentUser?.id]);

  // Decrypt last-message previews for inbox list
  const decryptPreview = useCallback(
    async (conv, keyPair) => {
      const lm = conv?.lastMessage;
      if (!lm || !keyPair?.privateKeyJwk || !currentUser) return;
      if (lm.isViewOnce) {
        setDecryptedPreviews((prev) => ({
          ...prev,
          [conv.id]: lm.viewOnceOpened ? '💣 Opened view-once' : '💣 View-once message',
        }));
        return;
      }
      const dec = await decryptDirectMessage(keyPair.privateKeyJwk, lm, currentUser.id);
      setDecryptedPreviews((prev) => ({ ...prev, [conv.id]: dec.text || (dec.mediaUrl ? '📷 Photo' : '') }));
    },
    [currentUser]
  );

  const loadConversations = useCallback(async () => {
    if (!currentUser) {
      setLoadingConvs(false);
      return;
    }
    setLoadingConvs(true);
    try {
      const data = await apiFetch('/api/chat/conversations');
      setConversations(data.conversations || []);
      onUnreadTotalChange?.(data.totalUnread || 0);
      if (!activeConvIdRef.current && data.conversations?.length > 0 && window.innerWidth >= 768) {
        setActiveConvId(data.conversations[0].id);
      }
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setLoadingConvs(false);
    }
  }, [currentUser?.id, onUnreadTotalChange, onToast]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!myKeyPair) return;
    conversations.forEach((c) => decryptPreview(c, myKeyPair));
  }, [conversations, myKeyPair, decryptPreview]);

  // Open direct chat if navigated from Profile "Message" button
  useEffect(() => {
    if (!currentUser || !initialTargetUsername) return;
    (async () => {
      try {
        const data = await apiFetch('/api/chat/conversations', {
          method: 'POST',
          body: JSON.stringify({ username: initialTargetUsername }),
        });
        const conv = data.conversation;
        setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
        setActiveConvId(conv.id);
        onTargetConsumed?.();
      } catch (err) {
        onToast?.(err.message, 'error');
        onTargetConsumed?.();
      }
    })();
  }, [currentUser, initialTargetUsername, onTargetConsumed, onToast]);

  // Load & decrypt messages for active conversation
  useEffect(() => {
    if (!activeConvId || !currentUser || !myKeyPair) return;
    let cancelled = false;
    setShowSearchInChat(false);
    setChatSearchQuery('');

    (async () => {
      setLoadingMsgs(true);
      setTypingUserName('');
      try {
        const data = await apiFetch(`/api/chat/conversations/${activeConvId}/messages`);
        const decList = await Promise.all(
          (data.messages || []).map(async (m) => ({
            ...m,
            decrypted: await decryptDirectMessage(myKeyPair.privateKeyJwk, m, currentUser.id),
          }))
        );
        if (!cancelled) {
          setMessages(decList);
          await apiFetch(`/api/chat/conversations/${activeConvId}/read`, { method: 'POST' }).catch(() => {});
          setConversations((prev) => {
            const next = prev.map((c) => (c.id === activeConvId ? { ...c, unreadCount: 0 } : c));
            const total = next.reduce((acc, c) => acc + (c.mySettings?.isMuted ? 0 : c.unreadCount || 0), 0);
            onUnreadTotalChange?.(total);
            return next;
          });
        }
      } catch (err) {
        if (!cancelled) onToast?.(err.message, 'error');
      } finally {
        if (!cancelled) setLoadingMsgs(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeConvId, currentUser?.id, myKeyPair, onUnreadTotalChange, onToast]);

  // Periodically remove disappearing messages once their expiresAt passes
  useEffect(() => {
    if (!messages.some((m) => m.expiresAt)) return undefined;
    const timer = setInterval(() => {
      const nowIso = new Date().toISOString();
      setMessages((prev) => prev.filter((m) => !m.expiresAt || m.expiresAt > nowIso));
    }, 1000);
    return () => clearInterval(timer);
  }, [messages]);

  // Compute E2EE safety fingerprint when 1:1 conversation changes
  useEffect(() => {
    if (!myKeyPair?.publicKeyJwk || !activeConversation?.peer?.publicKeyJwk || activeConversation?.isGroup) {
      setSafetyFingerprint('');
      return;
    }
    computeSafetyFingerprint(myKeyPair.publicKeyJwk, activeConversation.peer.publicKeyJwk).then(
      setSafetyFingerprint
    );
  }, [myKeyPair, activeConversation?.peer?.publicKeyJwk, activeConversation?.isGroup]);

  // Scroll to bottom when messages update (unless user is actively searching)
  useEffect(() => {
    if (!chatSearchQuery.trim()) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, typingUserName, chatSearchQuery]);

  // Real-time SSE listeners
  useEffect(() => {
    if (!currentUser || !myKeyPair) return;

    const handleIncomingDm = async (evt) => {
      try {
        const { message } = JSON.parse(evt.detail ? JSON.stringify(evt.detail) : evt.data);
        const decrypted = await decryptDirectMessage(myKeyPair.privateKeyJwk, message, currentUser.id);
        const isCurrentConv = Number(activeConvIdRef.current) === Number(message.conversationId);
        const isFromPeer = Number(message.senderId) !== Number(currentUser.id);

        if (isCurrentConv) {
          setTypingUserName('');
          setMessages((prev) =>
            prev.some((m) => m.id === message.id) ? prev : [...prev, { ...message, decrypted }]
          );
          if (isFromPeer) {
            apiFetch(`/api/chat/conversations/${message.conversationId}/read`, { method: 'POST' }).catch(() => {});
          }
        }

        const previewStr = message.isViewOnce
          ? '💣 View-once message'
          : decrypted.text || (decrypted.mediaUrl ? '📷 Photo' : '');
        setDecryptedPreviews((prev) => ({
          ...prev,
          [message.conversationId]: previewStr,
        }));
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === message.conversationId);
          if (!exists) {
            loadConversations();
            return prev;
          }
          const updated = prev.map((c) => {
            if (c.id !== message.conversationId) return c;
            return {
              ...c,
              updatedAt: message.createdAt,
              lastMessage: message,
              unreadCount: isFromPeer && !isCurrentConv ? (c.unreadCount || 0) + 1 : c.unreadCount,
            };
          });
          updated.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
          onUnreadTotalChange?.(
            updated.reduce((acc, c) => acc + (c.mySettings?.isMuted ? 0 : c.unreadCount || 0), 0)
          );
          return updated;
        });
      } catch {
        // ignore malformed event
      }
    };

    const handleTyping = (evt) => {
      const data = evt.detail;
      if (Number(data.conversationId) === Number(activeConvIdRef.current) && Number(data.senderId) !== Number(currentUser.id)) {
        setTypingUserName(data.isTyping ? data.senderName || 'Typing' : '');
      }
    };

    const handleRead = (evt) => {
      const data = evt.detail;
      if (Number(data.conversationId) === Number(activeConvIdRef.current)) {
        const idSet = new Set(data.messageIds || []);
        setMessages((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, isRead: true } : m)));
      }
    };

    const handleDeleted = (evt) => {
      const data = evt.detail;
      if (Number(data.conversationId) === Number(activeConvIdRef.current)) {
        setMessages((prev) => prev.filter((m) => m.id !== data.messageId));
      }
    };

    const handleViewOnceOpened = (evt) => {
      const data = evt.detail;
      if (Number(data.conversationId) === Number(activeConvIdRef.current)) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === data.messageId
              ? { ...m, viewOnceOpened: true, decrypted: { text: '', mediaUrl: '', viewOnceOpened: true } }
              : m
          )
        );
      }
    };

    const handleSettingsUpdated = (evt) => {
      const { conversation } = evt.detail || {};
      if (!conversation) return;
      setConversations((prev) => {
        const next = prev.map((c) => {
          if (c.id !== conversation.id) return c;
          // Preserve our own per-user mySettings if the broadcast originated from another participant
          return {
            ...conversation,
            mySettings:
              conversation.mySettings && evt.detail.updatedBy === currentUser.id
                ? conversation.mySettings
                : c.mySettings,
          };
        });
        onUnreadTotalChange?.(
          next.reduce((acc, c) => acc + (c.mySettings?.isMuted ? 0 : c.unreadCount || 0), 0)
        );
        return next;
      });
    };

    const handleConvCreated = (evt) => {
      const { conversation } = evt.detail || {};
      if (!conversation) return;
      setConversations((prev) => (prev.some((c) => c.id === conversation.id) ? prev : [conversation, ...prev]));
    };

    window.addEventListener('nexis:dm_message', handleIncomingDm);
    window.addEventListener('nexis:dm_typing', handleTyping);
    window.addEventListener('nexis:dm_read', handleRead);
    window.addEventListener('nexis:dm_deleted', handleDeleted);
    window.addEventListener('nexis:dm_view_once_opened', handleViewOnceOpened);
    window.addEventListener('nexis:dm_settings_updated', handleSettingsUpdated);
    window.addEventListener('nexis:dm_conversation_created', handleConvCreated);

    return () => {
      window.removeEventListener('nexis:dm_message', handleIncomingDm);
      window.removeEventListener('nexis:dm_typing', handleTyping);
      window.removeEventListener('nexis:dm_read', handleRead);
      window.removeEventListener('nexis:dm_deleted', handleDeleted);
      window.removeEventListener('nexis:dm_view_once_opened', handleViewOnceOpened);
      window.removeEventListener('nexis:dm_settings_updated', handleSettingsUpdated);
      window.removeEventListener('nexis:dm_conversation_created', handleConvCreated);
    };
  }, [currentUser, myKeyPair, loadConversations, onUnreadTotalChange]);

  // Protected View-Once anti-capture listeners
  useEffect(() => {
    if (!viewingOnceMsg) {
      setCaptureBlurred(false);
      return undefined;
    }
    const triggerBlur = () => setCaptureBlurred(true);
    const handleVisibility = () => {
      if (document.hidden) setCaptureBlurred(true);
    };
    const handleKeyDown = (e) => {
      const key = (e.key || '').toLowerCase();
      if (
        key === 'printscreen' ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && ['3', '4', '5', 's'].includes(key)) ||
        ((e.metaKey || e.ctrlKey) && key === 's')
      ) {
        e.preventDefault();
        setCaptureBlurred(true);
        onToast?.('Screen capture & saving blocked on View-Once messages', 'error');
      }
    };
    window.addEventListener('blur', triggerBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('blur', triggerBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [viewingOnceMsg, onToast]);

  // Load people for New Chat / Add Group Member pickers
  useEffect(() => {
    if ((!showNewChat && !showChatInfo) || !currentUser) return;
    apiFetch(`/api/chat/people?q=${encodeURIComponent(peopleSearch)}`)
      .then((d) => setPeople(d.people || []))
      .catch(() => {});
  }, [showNewChat, showChatInfo, peopleSearch, currentUser]);

  // Search-in-chat matches
  const searchMatches = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return messages
      .filter((m) => !m.isViewOnce && (m.decrypted?.text || '').toLowerCase().includes(q))
      .map((m) => m.id);
  }, [messages, chatSearchQuery]);

  useEffect(() => {
    setSearchMatchIdx(0);
  }, [chatSearchQuery]);

  useEffect(() => {
    if (!searchMatches.length) return;
    const targetId = searchMatches[searchMatchIdx] || searchMatches[0];
    const el = messageRefs.current[targetId];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [searchMatchIdx, searchMatches]);

  async function startConversationWith(username) {
    try {
      const data = await apiFetch('/api/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({ username }),
      });
      const conv = data.conversation;
      setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      setActiveConvId(conv.id);
      setShowNewChat(false);
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function createGroupChat() {
    if (!groupNameInput.trim() || selectedGroupMembers.length < 2 || creatingChat) return;
    setCreatingChat(true);
    try {
      const data = await apiFetch('/api/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({
          isGroup: true,
          groupName: groupNameInput.trim(),
          usernames: selectedGroupMembers,
        }),
      });
      const conv = data.conversation;
      setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      setActiveConvId(conv.id);
      setShowNewChat(false);
      setNewChatMode('dm');
      setGroupNameInput('');
      setSelectedGroupMembers([]);
      onToast?.(`Created E2EE group "${conv.groupName}"`);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setCreatingChat(false);
    }
  }

  async function updateChatSettings(patch) {
    if (!activeConversation) return;
    try {
      const data = await apiFetch(`/api/chat/conversations/${activeConversation.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const updated = data.conversation;
      setConversations((prev) => {
        const next = prev.map((c) => (c.id === updated.id ? updated : c));
        onUnreadTotalChange?.(
          next.reduce((acc, c) => acc + (c.mySettings?.isMuted ? 0 : c.unreadCount || 0), 0)
        );
        return next;
      });
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleAddGroupMember(username) {
    if (!activeConversation || !username) return;
    try {
      const data = await apiFetch(`/api/chat/conversations/${activeConversation.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ username }),
      });
      setConversations((prev) => prev.map((c) => (c.id === data.conversation.id ? data.conversation : c)));
      setAddMemberUsername('');
      onToast?.(`Added @${username} to group`);
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleLeaveGroup() {
    if (!activeConversation) return;
    try {
      await apiFetch(`/api/chat/conversations/${activeConversation.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ action: 'leave' }),
      });
      setConversations((prev) => prev.filter((c) => c.id !== activeConversation.id));
      setActiveConvId(null);
      setShowChatInfo(false);
      onToast?.('Left group chat');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  function emitTyping(isTyping) {
    if (!activeConvId) return;
    apiFetch(`/api/chat/conversations/${activeConvId}/typing`, {
      method: 'POST',
      body: JSON.stringify({ isTyping }),
    }).catch(() => {});
  }

  function handleTextChange(val) {
    setText(val);
    emitTyping(Boolean(val.trim()));
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => emitTyping(false), 1800);
  }

  async function handleImagePick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('media', file);
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      setMediaUrl(data.url);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleSend(e) {
    e.preventDefault();
    if (!activeConversation || !myKeyPair || (!text.trim() && !mediaUrl) || sending) return;

    setSending(true);
    emitTyping(false);
    try {
      const payload = { text: text.trim(), mediaUrl };
      let body;

      if (activeConversation.isGroup) {
        const participants = activeConversation.participants || [];
        const resolvedParticipants = await Promise.all(
          participants.map(async (p) => {
            if (p.publicKeyJwk) return p;
            const k = await apiFetch(`/api/chat/keys/${p.username}`).catch(() => null);
            return k?.publicKeyJwk ? { ...p, publicKeyJwk: k.publicKeyJwk } : p;
          })
        );
        const groupEnvelopes = await encryptGroupEnvelopes(
          myKeyPair.privateKeyJwk,
          myKeyPair.publicKeyJwk,
          resolvedParticipants,
          payload
        );
        if (Object.keys(groupEnvelopes).length === 0) {
          throw new Error('Group members have not initialized E2EE keys yet.');
        }
        body = { groupEnvelopes, viewOnce };
      } else {
        let peerPub = activeConversation.peer?.publicKeyJwk;
        if (!peerPub && activeConversation.peer?.username) {
          const keyData = await apiFetch(`/api/chat/keys/${activeConversation.peer.username}`).catch(() => null);
          peerPub = keyData?.publicKeyJwk;
        }
        if (!peerPub) {
          onToast?.(
            `@${activeConversation.peer?.username} hasn't initialized an E2EE key yet. Ask them to sign in once to generate keys.`,
            'error'
          );
          setSending(false);
          return;
        }
        const encrypted = await encryptDirectMessage(myKeyPair.privateKeyJwk, peerPub, payload);
        body = {
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          senderPubJwk: myKeyPair.publicKeyJwk,
          recipientPubJwk: peerPub,
          viewOnce,
        };
      }

      const data = await apiFetch(`/api/chat/conversations/${activeConversation.id}/messages`, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      const msg = data.message;
      const decrypted = { text: text.trim(), mediaUrl, undecryptable: false };
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, { ...msg, decrypted }]));
      setDecryptedPreviews((prev) => ({
        ...prev,
        [activeConversation.id]: viewOnce ? '💣 View-once message' : decrypted.text || '📷 Photo',
      }));
      setText('');
      setMediaUrl('');
      setViewOnce(false);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  async function handleOpenViewOnce(msg) {
    if (!msg || msg.viewOnceOpened || Number(msg.senderId) === Number(currentUser.id)) return;
    const dec = msg.decrypted;
    if (!dec || dec.viewOnceOpened || (!dec.text && !dec.mediaUrl)) {
      onToast?.('This View-Once message has already expired.', 'error');
      return;
    }
    setCaptureBlurred(false);
    setViewingOnceMsg({ ...msg, decryptedCopy: { text: dec.text, mediaUrl: dec.mediaUrl } });
    try {
      await apiFetch(`/api/chat/messages/${msg.id}/view-once`, { method: 'POST' });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? { ...m, viewOnceOpened: true, decrypted: { text: '', mediaUrl: '', viewOnceOpened: true } }
            : m
        )
      );
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleUnsend(messageId) {
    try {
      await apiFetch(`/api/chat/messages/${messageId}`, { method: 'DELETE' });
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      onToast?.('Message unsent');
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  }

  async function handleGeminiSmartDraft() {
    const lastIncoming = [...messages].reverse().find((m) => Number(m.senderId) !== Number(currentUser.id));
    const contextText = lastIncoming?.decrypted?.text || text || 'Checking in on our project';
    setSuggestingReply(true);
    try {
      const data = await apiFetch('/api/gemini/compose', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `Write a friendly, concise 1-sentence direct message reply to: "${contextText}". Do not include hashtags.`,
          tone: 'concise',
        }),
      });
      const cleaned = (data.text || '').replace(/#[a-zA-Z0-9_]+/g, '').trim();
      setText(cleaned);
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSuggestingReply(false);
    }
  }

  if (!currentUser) {
    return (
      <div className="p-12 text-center space-y-3">
        <Lock className="w-9 h-9 text-cyan-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">End-to-End Encrypted Direct Messages</h2>
        <p className="text-xs text-slate-500 max-w-sm mx-auto">
          Sign in to generate your ECDH P-256 identity keypair and chat privately in real time.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
        >
          Sign In to Chat
        </button>
      </div>
    );
  }

  const isMuted = Boolean(activeConversation?.mySettings?.isMuted);
  const disappearingLabel = formatDisappearingLabel(activeConversation?.disappearingSec);

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] lg:h-screen overflow-hidden">
      <NotesBar
        currentUser={currentUser}
        onReplyDm={(handle) => startConversationWith(handle)}
        onToast={onToast}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Inbox Column */}
        <div
          className={`w-full md:w-[275px] shrink-0 border-r border-slate-200 dark:border-white/10 flex flex-col ${
            activeConvId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
            <div>
              <h1 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                Messages
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  E2EE
                </span>
              </h1>
              <p className="text-[11px] text-slate-500">Private & group chats</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowNewChat(true);
                setNewChatMode('dm');
              }}
              className="p-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
              title="New encrypted chat or group"
              data-testid="new-chat-btn"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loadingConvs ? (
              <div className="p-8 flex justify-center text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-slate-500">No private chats yet.</p>
                <button
                  type="button"
                  onClick={() => setShowNewChat(true)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
                >
                  Start a Conversation
                </button>
              </div>
            ) : (
              conversations.map((conv) => {
                const active = conv.id === activeConvId;
                const convMuted = Boolean(conv.mySettings?.isMuted);
                const convTitle = getConversationTitle(conv);
                const preview = decryptedPreviews[conv.id] || '🔒 Encrypted chat';
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActiveConvId(conv.id)}
                    className={`w-full p-3.5 flex items-center gap-3 border-b border-slate-200/70 dark:border-white/5 text-left transition-colors ${
                      active ? 'bg-indigo-600/15' : 'hover:bg-slate-100 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      {conv.isGroup ? (
                        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-bold shadow">
                          <Users className="w-5 h-5" />
                        </div>
                      ) : (
                        <img
                          src={conv.peer?.avatarUrl}
                          alt={convTitle}
                          className="w-11 h-11 rounded-full object-cover bg-indigo-500/20"
                        />
                      )}
                      {!conv.isGroup && (
                        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white dark:border-[#07090E]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1">
                          {convTitle}
                          {!conv.isGroup && conv.peer?.verified && (
                            <BadgeCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          )}
                          {convMuted && <BellOff className="w-3 h-3 text-slate-400 shrink-0" title="Muted" />}
                        </span>
                        {conv.lastMessage && (
                          <span className="text-[10px] text-slate-500 shrink-0">
                            {timeAgo(conv.lastMessage.createdAt)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p
                          className={`text-[11px] truncate ${
                            conv.unreadCount > 0 && !convMuted
                              ? 'font-bold text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {preview}
                        </p>
                        {conv.unreadCount > 0 && (
                          <span
                            className={`w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0 ${
                              convMuted ? 'bg-slate-600' : 'bg-indigo-500'
                            }`}
                          >
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Active Chat Thread */}
        <div className={`flex-1 flex flex-col min-w-0 relative ${!activeConvId ? 'hidden md:flex' : 'flex'}`}>
          {!activeConversation ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl gemini-gradient flex items-center justify-center text-white shadow-lg">
                <Lock className="w-7 h-7" />
              </div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Your Private & Group Messages</h2>
              <p className="text-xs text-slate-500 max-w-xs">
                End-to-end encrypted 1:1 & group chats with View-Once protection, disappearing messages, themes & privacy controls.
              </p>
              <button
                type="button"
                onClick={() => setShowNewChat(true)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
              >
                Send Message
              </button>
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 flex flex-col min-w-0">
                {/* Thread Header */}
                <div className="shrink-0 p-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 bg-white/90 dark:bg-[#07090E]/90 backdrop-blur-xl">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveConvId(null)}
                      className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white"
                      aria-label="Back to inbox"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeConversation.isGroup) setShowChatInfo(true);
                        else onProfileClick?.(activeConversation.peer?.username);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-left"
                    >
                      {activeConversation.isGroup ? (
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white shrink-0">
                          <Users className="w-4 h-4" />
                        </div>
                      ) : (
                        <img
                          src={activeConversation.peer?.avatarUrl}
                          alt={getConversationTitle(activeConversation)}
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-1">
                          {getConversationTitle(activeConversation)}
                          {!activeConversation.isGroup && activeConversation.peer?.verified && (
                            <BadgeCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                          )}
                          {isMuted && <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          {disappearingLabel && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold flex items-center gap-0.5">
                              <Flame className="w-2.5 h-2.5" /> {disappearingLabel}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-emerald-400 flex items-center gap-1 truncate">
                          {typingUserName
                            ? `${activeConversation.isGroup ? `${typingUserName} is typing...` : 'Typing...'}`
                            : activeConversation.isGroup
                            ? `${activeConversation.participants?.length || 0} members • E2EE Group`
                            : `@${activeConversation.peer?.username} • Active`}
                        </div>
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSearchInChat((v) => !v)}
                      className={`p-2 rounded-xl transition-colors ${
                        showSearchInChat
                          ? 'bg-indigo-600/20 text-indigo-300'
                          : 'bg-white/5 hover:bg-white/10 text-slate-300'
                      }`}
                      title="Search in conversation"
                      data-testid="search-in-chat-btn"
                    >
                      <Search className="w-4 h-4" />
                    </button>

                    {!activeConversation.isGroup && activeConversation.peer && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall?.({
                              direction: 'outgoing',
                              conversationId: activeConversation.id,
                              callType: 'audio',
                              peer: activeConversation.peer,
                            })
                          }
                          className="p-2 rounded-xl bg-white/5 hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-300 transition-colors"
                          title="Start encrypted audio call"
                          aria-label="Audio call"
                        >
                          <Phone className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall?.({
                              direction: 'outgoing',
                              conversationId: activeConversation.id,
                              callType: 'video',
                              peer: activeConversation.peer,
                            })
                          }
                          className="p-2 rounded-xl bg-white/5 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-300 transition-colors"
                          title="Start encrypted video call"
                          aria-label="Video call"
                        >
                          <Video className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowSafetyInfo((v) => !v)}
                      className="hidden sm:flex px-2 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold items-center gap-1 shrink-0"
                      title="View E2EE key verification"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      E2EE
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowChatInfo((v) => !v)}
                      className={`p-2 rounded-xl transition-colors ${
                        showChatInfo
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white/5 hover:bg-white/10 text-slate-300'
                      }`}
                      title="Chat settings, themes, disappearing messages & privacy"
                      data-testid="chat-info-btn"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Search In Chat Bar */}
                {showSearchInChat && (
                  <div className="shrink-0 px-3.5 py-2 border-b border-white/10 bg-[#0B0F17] flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={chatSearchQuery}
                      onChange={(e) => setChatSearchQuery(e.target.value)}
                      placeholder="Search decrypted messages in this chat..."
                      autoFocus
                      className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
                      data-testid="chat-search-input"
                    />
                    {chatSearchQuery.trim() && (
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {searchMatches.length === 0 ? '0 matches' : `${searchMatchIdx + 1}/${searchMatches.length}`}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={searchMatches.length === 0}
                      onClick={() => setSearchMatchIdx((i) => (i - 1 + searchMatches.length) % searchMatches.length)}
                      className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                      title="Previous match"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={searchMatches.length === 0}
                      onClick={() => setSearchMatchIdx((i) => (i + 1) % searchMatches.length)}
                      className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                      title="Next match"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSearchInChat(false);
                        setChatSearchQuery('');
                      }}
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {showSafetyInfo && (
                  <div className="shrink-0 px-4 py-3 bg-emerald-950/30 border-b border-emerald-500/20 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5" /> End-to-End Encrypted (ECDH P-256 + AES-GCM-256)
                      </span>
                      <button type="button" onClick={() => setShowSafetyInfo(false)} className="text-slate-400 hover:text-white">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-300">
                      {activeConversation.isGroup
                        ? 'Each group message is encrypted client-side with a dedicated key envelope per member.'
                        : 'Messages are encrypted on your device before leaving the browser. The server stores only ciphertext and random IVs.'}
                    </p>
                    {!activeConversation.isGroup && (
                      <p className="text-[11px] font-mono text-cyan-300">
                        Safety Fingerprint: {safetyFingerprint || 'Generating...'}
                      </p>
                    )}
                  </div>
                )}

                {/* Messages Feed */}
                <div className={`flex-1 overflow-y-auto p-4 space-y-3 transition-colors ${activeTheme.threadBg}`}>
                  <div className="text-center py-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] text-slate-400">
                      <Lock className="w-3 h-3 text-emerald-400" />
                      {activeConversation.isGroup
                        ? 'Group messages are end-to-end encrypted for all members'
                        : 'Messages in this chat are end-to-end encrypted'}
                    </span>
                  </div>

                  {loadingMsgs ? (
                    <div className="py-10 flex justify-center text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  ) : (
                    messages.map((m, idx) => {
                      const isMine = Number(m.senderId) === Number(currentUser.id);
                      const isLastMine =
                        isMine &&
                        idx === messages.map((x) => Number(x.senderId) === Number(currentUser.id)).lastIndexOf(true);
                      const isHighlightedMatch =
                        chatSearchQuery.trim() && searchMatches[searchMatchIdx] === m.id;
                      const senderParticipant = activeConversation.participants?.find(
                        (p) => Number(p.id) === Number(m.senderId)
                      );

                      return (
                        <div
                          key={m.id}
                          ref={(el) => {
                            if (el) messageRefs.current[m.id] = el;
                          }}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          {activeConversation.isGroup && !isMine && (
                            <span className="text-[10px] font-semibold text-slate-400 mb-0.5 px-1">
                              {senderParticipant?.displayName || `@${senderParticipant?.username || 'member'}`}
                            </span>
                          )}

                          <div className={`group flex items-end gap-1.5 max-w-[82%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                            {m.isViewOnce ? (
                              m.viewOnceOpened || m.decrypted?.viewOnceOpened ? (
                                <div className="rounded-2xl px-3.5 py-2.5 text-xs bg-white/5 border border-white/10 text-slate-400 flex items-center gap-2 select-none">
                                  <Bomb className="w-3.5 h-3.5 text-slate-500" />
                                  <span>{isMine ? 'Viewed & destroyed' : 'Opened'}</span>
                                </div>
                              ) : isMine ? (
                                <div className="rounded-2xl px-3.5 py-2.5 text-xs bg-amber-500/15 border border-amber-500/30 text-amber-200 flex items-center gap-2 select-none">
                                  <Bomb className="w-3.5 h-3.5 text-amber-400" />
                                  <span>View-once sent (protected)</span>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenViewOnce(m)}
                                  className="rounded-2xl px-4 py-2.5 text-xs font-bold bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-600 text-white shadow-lg flex items-center gap-2 hover:brightness-110 transition-all"
                                  data-testid={`open-view-once-${m.id}`}
                                >
                                  <Eye className="w-4 h-4" />
                                  <span>Tap to view once (Protected)</span>
                                </button>
                              )
                            ) : (
                              <div
                                className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words transition-all ${
                                  isMine
                                    ? `${activeTheme.myBubble} rounded-br-md`
                                    : 'bg-slate-100 dark:bg-[#131924] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-white/10 rounded-bl-md'
                                } ${isHighlightedMatch ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-[#07090E]' : ''}`}
                              >
                                {m.decrypted?.mediaUrl && (
                                  <img
                                    src={m.decrypted.mediaUrl}
                                    alt="Encrypted attachment"
                                    className="rounded-xl max-h-56 object-cover mb-2"
                                  />
                                )}
                                {m.decrypted?.text && <p className="whitespace-pre-wrap">{m.decrypted.text}</p>}
                              </div>
                            )}

                            {isMine && (
                              <button
                                type="button"
                                onClick={() => handleUnsend(m.id)}
                                className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-rose-400 transition-opacity"
                                title="Unsend message"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="mt-1 px-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                            <span>{timeAgo(m.createdAt)}</span>
                            {m.expiresAt && (
                              <span className="text-amber-400 flex items-center gap-0.5" title="Disappearing message">
                                <Flame className="w-2.5 h-2.5" /> Disappearing
                              </span>
                            )}
                            {isLastMine && (
                              <span className={`flex items-center gap-0.5 font-medium ${activeTheme.accent}`}>
                                {m.isRead ? (
                                  <>
                                    <CheckCheck className="w-3 h-3" /> Seen
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-3 h-3" /> Sent
                                  </>
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {typingUserName && (
                    <div className="flex items-start">
                      <div className="px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-[#131924] border border-white/10 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce" />
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce [animation-delay:120ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce [animation-delay:240ms]" />
                        {activeConversation.isGroup && (
                          <span className="text-[10px] text-slate-400 ml-1">{typingUserName}</span>
                        )}
                      </div>
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>

                {/* Composer */}
                <form
                  onSubmit={handleSend}
                  className="shrink-0 p-3 border-t border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#0D1119]/90 space-y-2"
                >
                  {mediaUrl && (
                    <div className="relative inline-block">
                      <img src={mediaUrl} alt="Preview" className="h-20 rounded-xl border border-white/10 object-cover" />
                      <button
                        type="button"
                        onClick={() => setMediaUrl('')}
                        className="absolute -top-1.5 -right-1.5 p-1 rounded-full bg-black text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleImagePick}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="p-2 rounded-xl text-slate-400 hover:text-cyan-400 hover:bg-white/5"
                      title="Send encrypted image"
                    >
                      {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setViewOnce((v) => !v)}
                      className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-colors border ${
                        viewOnce
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                          : 'border-white/10 text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                      title="Toggle View-Once protected message"
                      data-testid="view-once-toggle"
                    >
                      <Bomb className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">1x</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleGeminiSmartDraft}
                      disabled={suggestingReply}
                      className="p-2 rounded-xl text-cyan-400 hover:bg-cyan-500/10"
                      title="Opt-in: Suggest a quick reply with Gemini"
                    >
                      {suggestingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    </button>

                    <input
                      type="text"
                      value={text}
                      onChange={(e) => handleTextChange(e.target.value)}
                      placeholder={
                        viewOnce
                          ? 'Write protected View-Once message...'
                          : activeConversation.isGroup
                          ? `Encrypted message to ${activeConversation.groupName}...`
                          : `Encrypted message to @${activeConversation.peer?.username}...`
                      }
                      className="flex-1 px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-[#07090E] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />

                    <button
                      type="submit"
                      disabled={sending || (!text.trim() && !mediaUrl)}
                      className="p-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white"
                      aria-label="Send encrypted message"
                    >
                      {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                </form>
              </div>

              {/* Chat Info & Privacy Settings Drawer */}
              {showChatInfo && (
                <div className="w-72 shrink-0 border-l border-white/10 bg-[#0B0F17] flex flex-col overflow-y-auto p-4 space-y-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">Chat Details</h2>
                    <button
                      type="button"
                      onClick={() => setShowChatInfo(false)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Group Rename */}
                  {activeConversation.isGroup && (
                    <div className="space-y-2">
                      <label className="text-[11px] font-bold text-slate-400">Group Name</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={editingGroupName}
                          onChange={(e) => setEditingGroupName(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => updateChatSettings({ groupName: editingGroupName })}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mute Chat */}
                  <button
                    type="button"
                    onClick={() => updateChatSettings({ isMuted: !isMuted })}
                    data-testid="mute-chat-toggle"
                    className="w-full p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between text-left hover:bg-white/5"
                  >
                    <div className="flex items-center gap-2">
                      {isMuted ? <BellOff className="w-4 h-4 text-rose-400" /> : <Bell className="w-4 h-4 text-cyan-400" />}
                      <div>
                        <div className="text-xs font-semibold text-white">Mute Notifications</div>
                        <div className="text-[10px] text-slate-400">{isMuted ? 'Muted (no unread badge)' : 'Alerts active'}</div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isMuted ? 'bg-rose-500/20 text-rose-300' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {isMuted ? 'Muted' : 'On'}
                    </span>
                  </button>

                  {/* Chat Themes */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <Palette className="w-3.5 h-3.5 text-indigo-400" /> Chat Theme
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {Object.entries(CHAT_THEMES).map(([key, th]) => {
                        const selected = (activeConversation.theme || 'obsidian') === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => updateChatSettings({ theme: key })}
                            data-testid={`theme-option-${key}`}
                            className={`p-2 rounded-xl border text-center transition-all ${
                              selected ? 'border-cyan-400 bg-white/10' : 'border-white/10 bg-white/[0.02] hover:bg-white/5'
                            }`}
                          >
                            <div className={`w-6 h-6 rounded-full mx-auto mb-1 bg-gradient-to-br ${th.swatch}`} />
                            <div className="text-[10px] font-semibold text-slate-200 truncate">{th.label}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Disappearing Messages */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <Flame className="w-3.5 h-3.5 text-amber-400" /> Disappearing Messages
                    </div>
                    <select
                      value={activeConversation.disappearingSec || 0}
                      onChange={(e) => updateChatSettings({ disappearingSec: Number(e.target.value) })}
                      data-testid="disappearing-select"
                      className="w-full px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white"
                    >
                      {DISAPPEARING_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Individual Chat Privacy Controls */}
                  <div className="space-y-3 p-3 rounded-xl bg-white/[0.02] border border-white/10">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-emerald-400" /> Chat Privacy (This Chat)
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] text-slate-400">Read Receipts</div>
                      <div className="grid grid-cols-3 gap-1 bg-[#07090E] p-1 rounded-lg">
                        {[
                          { v: 'inherit', l: 'Global' },
                          { v: 'on', l: 'On' },
                          { v: 'off', l: 'Off' },
                        ].map((opt) => (
                          <button
                            key={opt.v}
                            type="button"
                            onClick={() => updateChatSettings({ readReceiptsMode: opt.v })}
                            data-testid={`chat-read-receipts-${opt.v}`}
                            className={`py-1 rounded-md text-[10px] font-bold ${
                              (activeConversation.mySettings?.readReceiptsMode || 'inherit') === opt.v
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {opt.l}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] text-slate-400">Typing Indicator</div>
                      <div className="grid grid-cols-3 gap-1 bg-[#07090E] p-1 rounded-lg">
                        {[
                          { v: 'inherit', l: 'Global' },
                          { v: 'on', l: 'On' },
                          { v: 'off', l: 'Off' },
                        ].map((opt) => (
                          <button
                            key={opt.v}
                            type="button"
                            onClick={() => updateChatSettings({ typingMode: opt.v })}
                            data-testid={`chat-typing-mode-${opt.v}`}
                            className={`py-1 rounded-md text-[10px] font-bold ${
                              (activeConversation.mySettings?.typingMode || 'inherit') === opt.v
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {opt.l}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Group Members */}
                  {activeConversation.isGroup && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-cyan-400" /> Members ({activeConversation.participants?.length || 0})
                      </div>

                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {(activeConversation.participants || []).map((p) => (
                          <div key={p.id} className="flex items-center justify-between text-xs p-1.5 rounded-lg bg-white/[0.02]">
                            <button
                              type="button"
                              onClick={() => onProfileClick?.(p.username)}
                              className="flex items-center gap-2 min-w-0 text-left"
                            >
                              <img src={p.avatarUrl} alt={p.displayName} className="w-6 h-6 rounded-full" />
                              <span className="text-slate-200 truncate">@{p.username}</span>
                            </button>
                            {p.role === 'admin' && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-bold">
                                Admin
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="flex gap-1.5">
                        <select
                          value={addMemberUsername}
                          onChange={(e) => setAddMemberUsername(e.target.value)}
                          className="flex-1 px-2 py-1.5 rounded-lg bg-[#07090E] border border-white/10 text-[11px] text-white"
                        >
                          <option value="">+ Add member...</option>
                          {people
                            .filter((person) => !(activeConversation.participants || []).some((m) => m.id === person.id))
                            .map((person) => (
                              <option key={person.id} value={person.username}>
                                @{person.username}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={!addMemberUsername}
                          onClick={() => handleAddGroupMember(addMemberUsername)}
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-600 disabled:opacity-40 text-white text-xs"
                          title="Add to group"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleLeaveGroup}
                        className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Leave Group
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Protected View-Once Viewer Modal */}
      {viewingOnceMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col items-center justify-center p-4 select-none"
          style={{ WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          data-testid="view-once-modal"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0D1119] border border-amber-500/30 overflow-hidden shadow-2xl relative">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-amber-500/10">
              <div className="flex items-center gap-2 text-amber-300 text-xs font-bold">
                <ShieldAlert className="w-4 h-4" />
                Protected View-Once • Screenshot & Copy Disabled
              </div>
              <button
                type="button"
                onClick={() => setViewingOnceMsg(null)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
              >
                Done
              </button>
            </div>

            <div className="relative p-6 min-h-[260px] flex flex-col items-center justify-center text-center overflow-hidden">
              {/* Diagonal Anti-Capture Watermark */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-10 opacity-15 -rotate-12 select-none"
              >
                <span className="text-[11px] font-mono tracking-widest text-white">
                  PROTECTED VIEW-ONCE • @{currentUser.username} • NEXIS
                </span>
                <span className="text-[11px] font-mono tracking-widest text-white">
                  CONFIDENTIAL • @{currentUser.username} • DO NOT CAPTURE
                </span>
              </div>

              <div className={`transition-all duration-150 ${captureBlurred ? 'blur-2xl opacity-20' : ''}`}>
                {viewingOnceMsg.decryptedCopy?.mediaUrl && (
                  <img
                    src={viewingOnceMsg.decryptedCopy.mediaUrl}
                    alt="Protected View-Once"
                    draggable={false}
                    className="pointer-events-none max-h-72 rounded-xl object-contain mx-auto mb-3"
                  />
                )}
                {viewingOnceMsg.decryptedCopy?.text && (
                  <p className="text-base font-medium text-white whitespace-pre-wrap">
                    {viewingOnceMsg.decryptedCopy.text}
                  </p>
                )}
              </div>

              {captureBlurred && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 p-4 space-y-2">
                  <Lock className="w-7 h-7 text-amber-400" />
                  <p className="text-xs font-bold text-amber-200">
                    Screen Capture Protection Active
                  </p>
                  <button
                    type="button"
                    onClick={() => setCaptureBlurred(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/15 text-white text-xs font-semibold"
                  >
                    Tap to Resume Viewing
                  </button>
                </div>
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-white/10 text-[11px] text-slate-400 text-center">
              Server ciphertext was wiped on open. Closing destroys this view permanently.
            </div>
          </div>
        </div>
      )}

      {/* New Encrypted Chat / Group Chat Modal */}
      {showNewChat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0D1119] border border-white/10 overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">New Encrypted Chat</h2>
              <button type="button" onClick={() => setShowNewChat(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 pt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setNewChatMode('dm')}
                className={`flex-1 py-2 rounded-xl text-xs font-bold ${
                  newChatMode === 'dm' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-300'
                }`}
              >
                Direct Message
              </button>
              <button
                type="button"
                onClick={() => setNewChatMode('group')}
                data-testid="new-group-tab"
                className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                  newChatMode === 'group' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-300'
                }`}
              >
                <Users className="w-3.5 h-3.5" /> Group Chat
              </button>
            </div>

            <div className="p-4 space-y-3">
              {newChatMode === 'group' && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={groupNameInput}
                    onChange={(e) => setGroupNameInput(e.target.value)}
                    placeholder="Group name (e.g. Builders Squad)..."
                    className="w-full px-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
                    data-testid="group-name-input"
                  />
                  {selectedGroupMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedGroupMembers.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setSelectedGroupMembers((prev) => prev.filter((x) => x !== u))}
                          className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[11px] flex items-center gap-1"
                        >
                          @{u} <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder="Search people by name or @username..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#07090E] border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="max-h-60 overflow-y-auto space-y-1.5">
                {people.map((person) => {
                  const isPicked = selectedGroupMembers.includes(person.username);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => {
                        if (newChatMode === 'group') {
                          setSelectedGroupMembers((prev) =>
                            prev.includes(person.username)
                              ? prev.filter((x) => x !== person.username)
                              : [...prev, person.username]
                          );
                        } else {
                          startConversationWith(person.username);
                        }
                      }}
                      className={`w-full p-2.5 rounded-xl flex items-center justify-between text-left transition-colors ${
                        isPicked ? 'bg-indigo-600/20 border border-indigo-500/40' : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img src={person.avatarUrl} alt={person.displayName} className="w-9 h-9 rounded-full" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate flex items-center gap-1">
                            {person.displayName}
                            {person.verified && <BadgeCheck className="w-3.5 h-3.5 text-cyan-400" />}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">@{person.username}</div>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 shrink-0">
                        {newChatMode === 'group' ? (isPicked ? 'Selected ✓' : 'Select') : person.publicKeyJwk ? 'E2EE Ready' : 'New Key'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {newChatMode === 'group' && (
                <button
                  type="button"
                  disabled={!groupNameInput.trim() || selectedGroupMembers.length < 2 || creatingChat}
                  onClick={createGroupChat}
                  data-testid="create-group-btn"
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold"
                >
                  {creatingChat
                    ? 'Creating Encrypted Group...'
                    : selectedGroupMembers.length < 2
                    ? `Select at least 2 members (${selectedGroupMembers.length}/2)`
                    : `Create Group (${selectedGroupMembers.length + 1} members)`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
