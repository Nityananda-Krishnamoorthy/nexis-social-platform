import express from 'express';
import { getDb } from '../db.js';
import { requireAuth, sanitizeUser } from '../auth.js';
import { broadcastEvent } from '../events.js';
import { logActivity } from '../activity.js';

const router = express.Router();

const ALLOWED_THEMES = new Set(['obsidian', 'indigo', 'rose', 'emerald', 'amber', 'mono']);
const ALLOWED_MODES = new Set(['inherit', 'on', 'off']);

function safeJsonParse(raw, fallback = null) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function formatMessageRow(row) {
  if (!row) return null;
  const wiped = Boolean(row.is_view_once && row.view_once_opened);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    ciphertext: wiped ? '' : row.ciphertext,
    iv: wiped ? '' : row.iv,
    senderPubJwk: safeJsonParse(row.sender_pub_jwk),
    recipientPubJwk: safeJsonParse(row.recipient_pub_jwk),
    groupEnvelopes: wiped ? null : safeJsonParse(row.group_envelopes_json),
    reactions: safeJsonParse(row.reactions_json, {}),
    isViewOnce: Boolean(row.is_view_once),
    viewOnceOpened: Boolean(row.view_once_opened),
    expiresAt: row.expires_at || null,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}

function ensureParticipantsFor1to1(conv) {
  const db = getDb();
  if (!conv || conv.is_group) return;
  db.prepare('INSERT OR IGNORE INTO dm_participants (conversation_id, user_id, role) VALUES (?, ?, ?)').run(
    conv.id,
    conv.user_a_id,
    'member'
  );
  db.prepare('INSERT OR IGNORE INTO dm_participants (conversation_id, user_id, role) VALUES (?, ?, ?)').run(
    conv.id,
    conv.user_b_id,
    'member'
  );
}

function getConversationForUser(convId, userId) {
  const db = getDb();
  const conv = db.prepare('SELECT * FROM dm_conversations WHERE id = ?').get(convId);
  if (!conv) return null;
  ensureParticipantsFor1to1(conv);
  const member = db.prepare('SELECT * FROM dm_participants WHERE conversation_id = ? AND user_id = ?').get(
    conv.id,
    userId
  );
  if (!member) return null;
  return conv;
}

function getParticipantIds(convId) {
  const db = getDb();
  return db.prepare('SELECT user_id FROM dm_participants WHERE conversation_id = ?').all(convId).map((r) => r.user_id);
}

function isBlockedBetween(userA, userB) {
  const db = getDb();
  return Boolean(
    db.prepare(
      'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    ).get(userA, userB, userB, userA)
  );
}

function shouldEmitPrivacyFlag(userId, convId, kind) {
  const db = getDb();
  const part = db.prepare('SELECT read_receipts_mode, typing_mode FROM dm_participants WHERE conversation_id = ? AND user_id = ?').get(
    convId,
    userId
  );
  const mode = kind === 'read_receipts' ? part?.read_receipts_mode : part?.typing_mode;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  const userRow = db.prepare('SELECT global_read_receipts, global_typing_indicator FROM users WHERE id = ?').get(userId);
  if (!userRow) return true;
  return kind === 'read_receipts' ? Boolean(userRow.global_read_receipts) : Boolean(userRow.global_typing_indicator);
}

function buildConversationPayload(conv, viewerId) {
  const db = getDb();
  ensureParticipantsFor1to1(conv);

  const partRows = db.prepare(`
    SELECT p.*, u.*, k.public_key_jwk
    FROM dm_participants p
    JOIN users u ON u.id = p.user_id
    LEFT JOIN user_e2ee_keys k ON k.user_id = u.id
    WHERE p.conversation_id = ?
    ORDER BY p.joined_at ASC
  `).all(conv.id);

  const myPart = partRows.find((p) => Number(p.user_id) === Number(viewerId));
  const participants = partRows.map((p) => ({
    ...sanitizeUser(p),
    role: p.role,
    publicKeyJwk: safeJsonParse(p.public_key_jwk),
  }));

  const peer = !conv.is_group
    ? participants.find((p) => Number(p.id) !== Number(viewerId)) || participants[0]
    : null;

  const lastMsgRow = db.prepare(`
    SELECT * FROM direct_messages
    WHERE conversation_id = ?
      AND (expires_at IS NULL OR expires_at > datetime('now'))
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `).get(conv.id);

  const unreadCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM direct_messages
    WHERE conversation_id = ?
      AND sender_id != ?
      AND (recipient_id = ? OR ? = 1)
      AND is_read = 0
      AND (expires_at IS NULL OR expires_at > datetime('now'))
  `).get(conv.id, viewerId, viewerId, conv.is_group ? 1 : 0).cnt;

  return {
    id: conv.id,
    isGroup: Boolean(conv.is_group),
    groupName: conv.group_name || '',
    theme: conv.theme || 'obsidian',
    disappearingSec: Number(conv.disappearing_sec) || 0,
    updatedAt: conv.updated_at,
    unreadCount,
    mySettings: {
      isMuted: Boolean(myPart?.is_muted),
      readReceiptsMode: myPart?.read_receipts_mode || 'inherit',
      typingMode: myPart?.typing_mode || 'inherit',
    },
    peer,
    participants,
    lastMessage: formatMessageRow(lastMsgRow),
  };
}

// Global Chat Privacy (Read Receipts & Typing Indicators)
router.get('/privacy', requireAuth, (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT global_read_receipts, global_typing_indicator FROM users WHERE id = ?').get(req.user.id);
  return res.json({
    globalReadReceipts: row ? Boolean(row.global_read_receipts) : true,
    globalTypingIndicator: row ? Boolean(row.global_typing_indicator) : true,
  });
});

router.patch('/privacy', requireAuth, (req, res) => {
  const db = getDb();
  const current = db.prepare('SELECT global_read_receipts, global_typing_indicator FROM users WHERE id = ?').get(req.user.id);
  const nextRead = req.body?.globalReadReceipts !== undefined ? (req.body.globalReadReceipts ? 1 : 0) : current.global_read_receipts;
  const nextTyping = req.body?.globalTypingIndicator !== undefined ? (req.body.globalTypingIndicator ? 1 : 0) : current.global_typing_indicator;

  db.prepare('UPDATE users SET global_read_receipts = ?, global_typing_indicator = ? WHERE id = ?').run(
    nextRead,
    nextTyping,
    req.user.id
  );
  logActivity(
    req.user.id,
    'privacy',
    'Updated global chat privacy',
    `Read receipts: ${nextRead ? 'On' : 'Off'}, Typing indicator: ${nextTyping ? 'On' : 'Off'}`
  );
  return res.json({
    globalReadReceipts: Boolean(nextRead),
    globalTypingIndicator: Boolean(nextTyping),
  });
});

router.put('/keys', requireAuth, (req, res) => {
  const { publicKeyJwk } = req.body || {};
  if (!publicKeyJwk || typeof publicKeyJwk !== 'object' || publicKeyJwk.kty !== 'EC' || publicKeyJwk.crv !== 'P-256') {
    return res.status(400).json({ error: 'Valid ECDH P-256 public JWK is required' });
  }
  const db = getDb();
  db.prepare(`
    INSERT INTO user_e2ee_keys (user_id, public_key_jwk, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      public_key_jwk = excluded.public_key_jwk,
      updated_at = datetime('now')
  `).run(req.user.id, JSON.stringify(publicKeyJwk));

  return res.json({ ok: true, publicKeyJwk });
});

router.get('/keys/:username', requireAuth, (req, res) => {
  const db = getDb();
  const handle = String(req.params.username).toLowerCase().replace(/^@/, '');
  const user = db.prepare('SELECT id, username, display_name, avatar_url, verified FROM users WHERE username = ?').get(handle);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const keyRow = db.prepare('SELECT public_key_jwk, updated_at FROM user_e2ee_keys WHERE user_id = ?').get(user.id);
  return res.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      avatarUrl: user.avatar_url,
      verified: Boolean(user.verified),
    },
    publicKeyJwk: keyRow ? JSON.parse(keyRow.public_key_jwk) : null,
    updatedAt: keyRow?.updated_at || null,
  });
});

router.get('/people', requireAuth, (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = db.prepare(`
    SELECT u.*, k.public_key_jwk
    FROM users u
    LEFT JOIN user_e2ee_keys k ON k.user_id = u.id
    WHERE u.id != ? AND u.username != 'gemini'
      AND (LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ?)
    ORDER BY u.verified DESC, u.id ASC
    LIMIT 20
  `).all(req.user.id, `%${q}%`, `%${q}%`);

  const people = rows
    .filter((u) => !isBlockedBetween(req.user.id, u.id))
    .map((u) => ({
      ...sanitizeUser(u),
      publicKeyJwk: safeJsonParse(u.public_key_jwk),
    }));

  return res.json({ people });
});

router.get('/conversations', requireAuth, (req, res) => {
  const db = getDb();
  // Ensure any legacy 1:1 conversations have dm_participants rows
  const legacyConvs = db.prepare(
    'SELECT * FROM dm_conversations WHERE is_group = 0 AND (user_a_id = ? OR user_b_id = ?)'
  ).all(req.user.id, req.user.id);
  for (const c of legacyConvs) ensureParticipantsFor1to1(c);

  const convRows = db.prepare(`
    SELECT c.* FROM dm_conversations c
    JOIN dm_participants p ON p.conversation_id = c.id
    WHERE p.user_id = ?
    ORDER BY c.updated_at DESC, c.id DESC
  `).all(req.user.id);

  const conversations = convRows.map((c) => buildConversationPayload(c, req.user.id));
  const totalUnread = conversations.reduce(
    (sum, c) => sum + (c.mySettings.isMuted ? 0 : c.unreadCount || 0),
    0
  );

  return res.json({ conversations, totalUnread });
});

router.post('/conversations', requireAuth, (req, res) => {
  const db = getDb();
  const { isGroup = false, groupName = '', usernames = [], username = '' } = req.body || {};

  if (isGroup) {
    const handles = [...new Set((Array.isArray(usernames) ? usernames : []).map((u) => String(u).trim().toLowerCase().replace(/^@/, '')))].filter(
      (h) => h && h !== req.user.username && h !== 'gemini'
    );
    if (handles.length < 2) {
      return res.status(400).json({ error: 'Select at least 2 other members for a group chat' });
    }
    const memberRows = [];
    for (const h of handles) {
      const u = db.prepare('SELECT * FROM users WHERE username = ?').get(h);
      if (u && !isBlockedBetween(req.user.id, u.id)) memberRows.push(u);
    }
    if (memberRows.length < 2) {
      return res.status(400).json({ error: 'Could not find at least 2 valid members' });
    }
    const cleanName = String(groupName || '').trim().slice(0, 60) || `${req.user.displayName.split(' ')[0]}’s Group`;
    const ins = db.prepare(`
      INSERT INTO dm_conversations (user_a_id, user_b_id, is_group, group_name)
      VALUES (?, ?, 1, ?)
    `).run(req.user.id, memberRows[0].id, cleanName);
    const convId = Number(ins.lastInsertRowid);

    db.prepare('INSERT INTO dm_participants (conversation_id, user_id, role) VALUES (?, ?, ?)').run(convId, req.user.id, 'admin');
    for (const m of memberRows) {
      db.prepare('INSERT OR IGNORE INTO dm_participants (conversation_id, user_id, role) VALUES (?, ?, ?)').run(convId, m.id, 'member');
    }

    const convRow = db.prepare('SELECT * FROM dm_conversations WHERE id = ?').get(convId);
    logActivity(req.user.id, 'interaction', 'Created E2EE group chat', cleanName, convId);

    for (const m of memberRows) {
      broadcastEvent('dm_conversation_created', { conversation: buildConversationPayload(convRow, m.id) }, m.id);
    }
    return res.status(201).json({ conversation: buildConversationPayload(convRow, req.user.id) });
  }

  // 1:1 Conversation
  const handle = String(username || '').trim().toLowerCase().replace(/^@/, '');
  if (!handle) return res.status(400).json({ error: 'Target username is required' });
  if (handle === 'gemini') return res.status(400).json({ error: 'Use Gemini Studio for AI conversations' });

  const peer = db.prepare('SELECT * FROM users WHERE username = ?').get(handle);
  if (!peer) return res.status(404).json({ error: 'User not found' });
  if (Number(peer.id) === Number(req.user.id)) {
    return res.status(400).json({ error: 'Cannot start a DM with yourself' });
  }
  if (isBlockedBetween(req.user.id, peer.id)) {
    return res.status(403).json({ error: 'Messaging is unavailable with this user' });
  }

  const userA = Math.min(req.user.id, peer.id);
  const userB = Math.max(req.user.id, peer.id);

  let conv = db.prepare(
    'SELECT * FROM dm_conversations WHERE is_group = 0 AND user_a_id = ? AND user_b_id = ?'
  ).get(userA, userB);
  if (!conv) {
    const inserted = db.prepare('INSERT INTO dm_conversations (user_a_id, user_b_id, is_group) VALUES (?, ?, 0)').run(userA, userB);
    conv = db.prepare('SELECT * FROM dm_conversations WHERE id = ?').get(inserted.lastInsertRowid);
  }
  ensureParticipantsFor1to1(conv);

  return res.json({ conversation: buildConversationPayload(conv, req.user.id) });
});

router.post('/conversations/:id/members', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv || !conv.is_group) return res.status(404).json({ error: 'Group conversation not found' });
  const db = getDb();

  if (req.body?.action === 'leave') {
    db.prepare('DELETE FROM dm_participants WHERE conversation_id = ? AND user_id = ?').run(conv.id, req.user.id);
    return res.json({ ok: true, left: true });
  }

  const handle = String(req.body?.username || '').trim().toLowerCase().replace(/^@/, '');
  const target = db.prepare('SELECT * FROM users WHERE username = ?').get(handle);
  if (!target || target.username === 'gemini') return res.status(404).json({ error: 'User not found' });
  if (isBlockedBetween(req.user.id, target.id)) return res.status(403).json({ error: 'Cannot add blocked user' });

  db.prepare('INSERT OR IGNORE INTO dm_participants (conversation_id, user_id, role) VALUES (?, ?, ?)').run(
    conv.id,
    target.id,
    'member'
  );
  const updated = buildConversationPayload(conv, req.user.id);
  for (const uid of getParticipantIds(conv.id)) {
    broadcastEvent('dm_settings_updated', { conversation: buildConversationPayload(conv, uid) }, uid);
  }
  return res.json({ conversation: updated });
});

router.patch('/conversations/:id/settings', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const db = getDb();
  const { isMuted, readReceiptsMode, typingMode, theme, disappearingSec, groupName } = req.body || {};

  // Per-participant settings (mute, individual read receipt override, individual typing override)
  const myPart = db.prepare('SELECT * FROM dm_participants WHERE conversation_id = ? AND user_id = ?').get(conv.id, req.user.id);
  const nextMuted = isMuted !== undefined ? (isMuted ? 1 : 0) : myPart.is_muted;
  const nextReadMode = ALLOWED_MODES.has(readReceiptsMode) ? readReceiptsMode : myPart.read_receipts_mode;
  const nextTypingMode = ALLOWED_MODES.has(typingMode) ? typingMode : myPart.typing_mode;

  db.prepare(`
    UPDATE dm_participants
    SET is_muted = ?, read_receipts_mode = ?, typing_mode = ?
    WHERE conversation_id = ? AND user_id = ?
  `).run(nextMuted, nextReadMode, nextTypingMode, conv.id, req.user.id);

  // Shared conversation settings (theme, disappearing timer, group name)
  let sharedChanged = false;
  const nextTheme = ALLOWED_THEMES.has(theme) ? theme : conv.theme;
  const nextDisappearing = disappearingSec !== undefined ? Math.max(0, Number(disappearingSec) || 0) : conv.disappearing_sec;
  const nextGroupName = groupName !== undefined && conv.is_group ? String(groupName).trim().slice(0, 60) || conv.group_name : conv.group_name;

  if (nextTheme !== conv.theme || nextDisappearing !== conv.disappearing_sec || nextGroupName !== conv.group_name) {
    sharedChanged = true;
    db.prepare('UPDATE dm_conversations SET theme = ?, disappearing_sec = ?, group_name = ? WHERE id = ?').run(
      nextTheme,
      nextDisappearing,
      nextGroupName,
      conv.id
    );
  }

  logActivity(
    req.user.id,
    'privacy',
    'Updated chat settings',
    `Mute: ${nextMuted ? 'On' : 'Off'}, Theme: ${nextTheme}, Disappearing: ${nextDisappearing}s`,
    conv.id
  );

  const freshConv = db.prepare('SELECT * FROM dm_conversations WHERE id = ?').get(conv.id);
  if (sharedChanged) {
    for (const uid of getParticipantIds(conv.id)) {
      broadcastEvent('dm_settings_updated', { conversation: buildConversationPayload(freshConv, uid) }, uid);
    }
  }

  return res.json({ conversation: buildConversationPayload(freshConv, req.user.id) });
});

router.get('/conversations/:id/messages', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM direct_messages
    WHERE conversation_id = ?
      AND (expires_at IS NULL OR expires_at > datetime('now'))
    ORDER BY created_at ASC, id ASC
    LIMIT 200
  `).all(conv.id);

  return res.json({ messages: rows.map(formatMessageRow) });
});

router.post('/conversations/:id/messages', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const participantIds = getParticipantIds(conv.id);
  if (!conv.is_group) {
    const peerId = participantIds.find((id) => Number(id) !== Number(req.user.id));
    if (peerId && isBlockedBetween(req.user.id, peerId)) {
      return res.status(403).json({ error: 'Cannot message this user' });
    }
  }

  const {
    ciphertext = '',
    iv = '',
    senderPubJwk = null,
    recipientPubJwk = null,
    groupEnvelopes = null,
    viewOnce = false,
  } = req.body || {};

  if (!conv.is_group && (!ciphertext || !iv || !senderPubJwk || !recipientPubJwk)) {
    return res.status(400).json({ error: 'Encrypted payload (ciphertext, iv, senderPubJwk, recipientPubJwk) is required' });
  }
  if (conv.is_group && (!groupEnvelopes || typeof groupEnvelopes !== 'object')) {
    return res.status(400).json({ error: 'Encrypted group envelopes are required' });
  }

  const db = getDb();
  const recipientId = conv.is_group
    ? req.user.id
    : participantIds.find((id) => Number(id) !== Number(req.user.id)) || req.user.id;

  const disSec = Number(conv.disappearing_sec) || 0;
  const expiresExpr = disSec > 0 ? `datetime('now', '+${disSec} seconds')` : 'NULL';

  const inserted = db.prepare(`
    INSERT INTO direct_messages (
      conversation_id, sender_id, recipient_id, ciphertext, iv,
      sender_pub_jwk, recipient_pub_jwk, group_envelopes_json,
      is_view_once, expires_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${expiresExpr})
  `).run(
    conv.id,
    req.user.id,
    recipientId,
    String(ciphertext),
    String(iv),
    JSON.stringify(senderPubJwk || {}),
    JSON.stringify(recipientPubJwk || {}),
    groupEnvelopes ? JSON.stringify(groupEnvelopes) : '',
    viewOnce ? 1 : 0
  );

  db.prepare("UPDATE dm_conversations SET updated_at = datetime('now') WHERE id = ?").run(conv.id);

  const row = db.prepare('SELECT * FROM direct_messages WHERE id = ?').get(inserted.lastInsertRowid);
  const message = formatMessageRow(row);

  for (const uid of participantIds) {
    broadcastEvent('dm_message', { message, sender: req.user }, uid);
  }

  return res.status(201).json({ message });
});

router.post('/messages/:messageId/view-once', requireAuth, (req, res) => {
  const db = getDb();
  const msg = db.prepare('SELECT * FROM direct_messages WHERE id = ?').get(req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Message not found' });

  const conv = getConversationForUser(msg.conversation_id, req.user.id);
  if (!conv) return res.status(403).json({ error: 'Access denied' });
  if (!msg.is_view_once) return res.status(400).json({ error: 'Not a view-once message' });
  if (Number(msg.sender_id) === Number(req.user.id)) {
    return res.status(400).json({ error: 'Sender cannot consume recipient view-once message' });
  }
  if (msg.view_once_opened) {
    return res.status(410).json({ error: 'View-once message has already been opened and destroyed' });
  }

  // Burn ciphertext after single view
  db.prepare(`
    UPDATE direct_messages
    SET view_once_opened = 1, ciphertext = '', iv = '', group_envelopes_json = ''
    WHERE id = ?
  `).run(msg.id);

  logActivity(req.user.id, 'privacy', 'Opened View-Once message', `Message #${msg.id} burned after view`, msg.id);

  for (const uid of getParticipantIds(conv.id)) {
    broadcastEvent('dm_view_once_opened', { conversationId: conv.id, messageId: msg.id, openedBy: req.user.id }, uid);
  }

  return res.json({ ok: true, messageId: msg.id, viewOnceOpened: true });
});

router.post('/conversations/:id/read', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const db = getDb();
  const unreadRows = db.prepare(`
    SELECT id, sender_id FROM direct_messages
    WHERE conversation_id = ? AND sender_id != ? AND is_read = 0
  `).all(conv.id, req.user.id);

  const allowReceipt = shouldEmitPrivacyFlag(req.user.id, conv.id, 'read_receipts');

  if (unreadRows.length > 0) {
    db.prepare(`
      UPDATE direct_messages SET is_read = 1
      WHERE conversation_id = ? AND sender_id != ? AND is_read = 0
    `).run(conv.id, req.user.id);

    if (allowReceipt) {
      for (const uid of getParticipantIds(conv.id)) {
        if (Number(uid) === Number(req.user.id)) continue;
        broadcastEvent(
          'dm_read',
          { conversationId: conv.id, readerId: req.user.id, messageIds: unreadRows.map((r) => r.id) },
          uid
        );
      }
    }
  }

  return res.json({ ok: true, markedCount: unreadRows.length, suppressed: !allowReceipt });
});

router.post('/conversations/:id/typing', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  if (!shouldEmitPrivacyFlag(req.user.id, conv.id, 'typing')) {
    return res.json({ ok: true, suppressed: true });
  }

  for (const uid of getParticipantIds(conv.id)) {
    if (Number(uid) === Number(req.user.id)) continue;
    broadcastEvent(
      'dm_typing',
      {
        conversationId: conv.id,
        senderId: req.user.id,
        senderName: req.user.displayName,
        isTyping: Boolean(req.body?.isTyping),
      },
      uid
    );
  }

  return res.json({ ok: true });
});

router.delete('/messages/:messageId', requireAuth, (req, res) => {
  const db = getDb();
  const msg = db.prepare('SELECT * FROM direct_messages WHERE id = ?').get(req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Message not found' });
  if (Number(msg.sender_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Only the sender can unsend this message' });
  }
  db.prepare('DELETE FROM direct_messages WHERE id = ?').run(msg.id);
  for (const uid of getParticipantIds(msg.conversation_id)) {
    broadcastEvent('dm_deleted', { conversationId: msg.conversation_id, messageId: msg.id }, uid);
  }
  return res.json({ ok: true, messageId: msg.id });
});

router.post('/messages/:messageId/react', requireAuth, (req, res) => {
  const db = getDb();
  const msg = db.prepare('SELECT * FROM direct_messages WHERE id = ?').get(req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Message not found' });

  const conv = getConversationForUser(msg.conversation_id, req.user.id);
  if (!conv) return res.status(403).json({ error: 'Forbidden' });

  const emoji = String(req.body?.emoji || '❤️').slice(0, 8);
  const reactions = safeJsonParse(msg.reactions_json, {});
  const key = String(req.user.id);
  if (reactions[key] === emoji) {
    delete reactions[key];
  } else {
    reactions[key] = emoji;
  }

  db.prepare('UPDATE direct_messages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(reactions), msg.id);
  for (const uid of getParticipantIds(msg.conversation_id)) {
    broadcastEvent(
      'dm_reaction',
      { conversationId: msg.conversation_id, messageId: msg.id, reactions },
      uid
    );
  }
  return res.json({ ok: true, messageId: msg.id, reactions });
});

// Live Audio / Video WebRTC Call Signaling & Call Logs
router.get('/conversations/:id/calls', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const db = getDb();
  const calls = db.prepare(
    'SELECT * FROM call_logs WHERE conversation_id = ? ORDER BY started_at DESC, id DESC LIMIT 20'
  ).all(conv.id);

  return res.json({
    calls: calls.map((c) => ({
      id: c.id,
      conversationId: c.conversation_id,
      callerId: c.caller_id,
      calleeId: c.callee_id,
      callType: c.call_type,
      status: c.status,
      durationSec: c.duration_sec,
      startedAt: c.started_at,
      endedAt: c.ended_at,
    })),
  });
});

router.post('/conversations/:id/call', requireAuth, (req, res) => {
  const conv = getConversationForUser(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const participantIds = getParticipantIds(conv.id).filter((id) => Number(id) !== Number(req.user.id));
  const peerId = participantIds[0] || req.user.id;
  if (!conv.is_group && isBlockedBetween(req.user.id, peerId)) {
    return res.status(403).json({ error: 'Call blocked between users' });
  }

  const { action, callType = 'audio', callId = null, offer = null, answer = null, candidate = null, durationSec = 0 } = req.body || {};
  const db = getDb();

  if (action === 'start') {
    const type = callType === 'video' ? 'video' : 'audio';
    const ins = db.prepare(
      "INSERT INTO call_logs (conversation_id, caller_id, callee_id, call_type, status) VALUES (?, ?, ?, ?, 'ringing')"
    ).run(conv.id, req.user.id, peerId, type);
    const createdCallId = Number(ins.lastInsertRowid);

    logActivity(req.user.id, 'call', `Started ${type} call`, `Conversation #${conv.id}`, createdCallId);
    for (const uid of participantIds) {
      broadcastEvent(
        'dm_call',
        {
          type: 'incoming_call',
          callId: createdCallId,
          conversationId: conv.id,
          callType: type,
          offer,
          caller: req.user,
        },
        uid
      );
    }
    return res.status(201).json({ callId: createdCallId, status: 'ringing' });
  }

  if (action === 'answer' && callId) {
    db.prepare("UPDATE call_logs SET status = 'active' WHERE id = ?").run(Number(callId));
    logActivity(req.user.id, 'call', `Answered ${callType} call`, `Call #${callId}`, Number(callId));
    for (const uid of participantIds) {
      broadcastEvent(
        'dm_call',
        {
          type: 'call_answered',
          callId: Number(callId),
          conversationId: conv.id,
          answer,
          callee: req.user,
        },
        uid
      );
    }
    return res.json({ ok: true, status: 'active' });
  }

  if (action === 'ice' && callId && candidate) {
    for (const uid of participantIds) {
      broadcastEvent(
        'dm_call',
        {
          type: 'ice_candidate',
          callId: Number(callId),
          conversationId: conv.id,
          candidate,
        },
        uid
      );
    }
    return res.json({ ok: true });
  }

  if ((action === 'decline' || action === 'end') && callId) {
    const finalStatus = action === 'decline' ? 'declined' : 'ended';
    db.prepare(
      "UPDATE call_logs SET status = ?, duration_sec = ?, ended_at = datetime('now') WHERE id = ?"
    ).run(finalStatus, Math.max(0, Number(durationSec) || 0), Number(callId));

    for (const uid of participantIds) {
      broadcastEvent(
        'dm_call',
        {
          type: action === 'decline' ? 'call_declined' : 'call_ended',
          callId: Number(callId),
          conversationId: conv.id,
          durationSec: Math.max(0, Number(durationSec) || 0),
        },
        uid
      );
    }
    return res.json({ ok: true, status: finalStatus });
  }

  return res.status(400).json({ error: 'Invalid call signaling action' });
});

export default router;
