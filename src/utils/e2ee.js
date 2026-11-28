const KEY_PREFIX = 'nexis_e2ee_pair_';

function toBase64(uint8) {
  let binary = '';
  for (let i = 0; i < uint8.length; i++) {
    binary += String.fromCharCode(uint8[i]);
  }
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function getStoredKeyPair(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveKeyPair(userId, pair) {
  if (!userId || !pair) return;
  try {
    localStorage.setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(pair));
  } catch {
    // ignore storage quota errors
  }
}

export async function generateBrowserEcdhKeyPair() {
  const pair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );
  const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.publicKey);
  const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKeyJwk, privateKeyJwk };
}

export async function ensureUserE2eeKeys(userId, apiFetch, demoKeyPair = null) {
  if (!userId) return null;
  if (demoKeyPair?.publicKeyJwk && demoKeyPair?.privateKeyJwk) {
    saveKeyPair(userId, demoKeyPair);
    await apiFetch('/api/chat/keys', {
      method: 'PUT',
      body: JSON.stringify({ publicKeyJwk: demoKeyPair.publicKeyJwk }),
    }).catch(() => {});
    return demoKeyPair;
  }

  let existing = getStoredKeyPair(userId);
  if (!existing?.publicKeyJwk || !existing?.privateKeyJwk) {
    existing = await generateBrowserEcdhKeyPair();
    saveKeyPair(userId, existing);
  }

  await apiFetch('/api/chat/keys', {
    method: 'PUT',
    body: JSON.stringify({ publicKeyJwk: existing.publicKeyJwk }),
  }).catch(() => {});

  return existing;
}

async function deriveSharedAesKey(myPrivateKeyJwk, peerPublicKeyJwk) {
  const privKey = await window.crypto.subtle.importKey(
    'jwk',
    myPrivateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
  const pubKey = await window.crypto.subtle.importKey(
    'jwk',
    peerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: pubKey },
    privKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptDirectMessage(myPrivateKeyJwk, peerPublicKeyJwk, payloadObj) {
  const aesKey = await deriveSharedAesKey(myPrivateKeyJwk, peerPublicKeyJwk);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payloadObj));
  const encryptedBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded
  );
  return {
    ciphertext: toBase64(new Uint8Array(encryptedBuf)),
    iv: toBase64(iv),
  };
}

export async function encryptGroupEnvelopes(myPrivateKeyJwk, myPublicKeyJwk, participants, payloadObj) {
  const envelopes = {};
  for (const member of participants || []) {
    if (!member?.publicKeyJwk) continue;
    const { ciphertext, iv } = await encryptDirectMessage(myPrivateKeyJwk, member.publicKeyJwk, payloadObj);
    envelopes[String(member.id)] = {
      ciphertext,
      iv,
      senderPubJwk: myPublicKeyJwk,
      recipientPubJwk: member.publicKeyJwk,
    };
  }
  return envelopes;
}

export async function decryptDirectMessage(myPrivateKeyJwk, msg, currentUserId) {
  if (msg?.isViewOnce && msg?.viewOnceOpened) {
    return {
      text: '💣 View-Once opened • Disappeared',
      viewOnceOpened: true,
      undecryptable: false,
    };
  }

  // Support group E2EE envelope lookup
  const targetEnvelope = msg?.groupEnvelopes ? msg.groupEnvelopes[String(currentUserId)] : msg;
  if (!myPrivateKeyJwk || !targetEnvelope?.ciphertext || !targetEnvelope?.iv) {
    return { text: '🔒 Encrypted message (missing local key)', undecryptable: true };
  }
  try {
    const peerPubJwk =
      Number(msg.senderId) === Number(currentUserId)
        ? targetEnvelope.recipientPubJwk
        : targetEnvelope.senderPubJwk;
    const aesKey = await deriveSharedAesKey(myPrivateKeyJwk, peerPubJwk);
    const iv = fromBase64(targetEnvelope.iv);
    const cipherBytes = fromBase64(targetEnvelope.ciphertext);
    const decryptedBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      cipherBytes
    );
    const parsed = JSON.parse(new TextDecoder().decode(decryptedBuf));
    return {
      text: parsed.text || '',
      mediaUrl: parsed.mediaUrl || '',
      mediaAlt: parsed.mediaAlt || '',
      audioUrl: parsed.audioUrl || '',
      audioDuration: parsed.audioDuration || 0,
      waveform: Array.isArray(parsed.waveform) ? parsed.waveform : null,
      replyTo: parsed.replyTo || null,
      undecryptable: false,
    };
  } catch {
    return {
      text: '🔒 Encrypted with another device keypair',
      undecryptable: true,
    };
  }
}

export async function computeSafetyFingerprint(pubJwkA, pubJwkB) {
  if (!pubJwkA?.x || !pubJwkB?.x) return 'Pending key exchange';
  const keys = [`${pubJwkA.x}.${pubJwkA.y}`, `${pubJwkB.x}.${pubJwkB.y}`].sort();
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(keys.join('|'))
  );
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return hex.match(/.{1,4}/g)?.join(' ') || hex;
}
