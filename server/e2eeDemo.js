import { webcrypto } from 'node:crypto';
import { getDb } from './db.js';

const { subtle } = webcrypto;

async function generateEcdhJwkPair() {
  const pair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );
  const publicKeyJwk = await subtle.exportKey('jwk', pair.publicKey);
  const privateKeyJwk = await subtle.exportKey('jwk', pair.privateKey);
  return { publicKeyJwk, privateKeyJwk };
}

async function encryptDemoMessage(senderPrivJwk, recipientPubJwk, payloadObj) {
  const privKey = await subtle.importKey(
    'jwk',
    senderPrivJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
  const pubKey = await subtle.importKey(
    'jwk',
    recipientPubJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const aesKey = await subtle.deriveKey(
    { name: 'ECDH', public: pubKey },
    privKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payloadObj));
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);

  return {
    ciphertext: Buffer.from(encrypted).toString('base64'),
    iv: Buffer.from(iv).toString('base64'),
  };
}

export async function seedDemoE2eeChat() {
  const db = getDb();
  const demoUsernames = ['nityananda', 'maya_ai', 'arjun_dev', 'elena_design'];
  const keyMap = new Map();

  for (const uname of demoUsernames) {
    const user = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
    if (!user) continue;
    const existingPub = db.prepare('SELECT public_key_jwk FROM user_e2ee_keys WHERE user_id = ?').get(user.id);
    const existingPriv = db.prepare('SELECT private_key_jwk FROM demo_e2ee_keys WHERE user_id = ?').get(user.id);

    if (existingPriv) {
      const privateKeyJwk = JSON.parse(existingPriv.private_key_jwk);
      const { d: _secret, ...rest } = privateKeyJwk;
      const publicKeyJwk = { ...rest, key_ops: [] };
      if (!existingPub || existingPub.public_key_jwk !== JSON.stringify(publicKeyJwk)) {
        db.prepare('INSERT OR REPLACE INTO user_e2ee_keys (user_id, public_key_jwk) VALUES (?, ?)')
          .run(user.id, JSON.stringify(publicKeyJwk));
      }
      keyMap.set(uname, {
        userId: user.id,
        publicKeyJwk,
        privateKeyJwk,
      });
    } else {
      const { publicKeyJwk, privateKeyJwk } = await generateEcdhJwkPair();
      db.prepare(
        'INSERT OR REPLACE INTO user_e2ee_keys (user_id, public_key_jwk) VALUES (?, ?)'
      ).run(user.id, JSON.stringify(publicKeyJwk));
      db.prepare(
        'INSERT OR REPLACE INTO demo_e2ee_keys (user_id, private_key_jwk) VALUES (?, ?)'
      ).run(user.id, JSON.stringify(privateKeyJwk));
      keyMap.set(uname, { userId: user.id, publicKeyJwk, privateKeyJwk });
    }
  }

  const convCount = db.prepare('SELECT COUNT(*) AS c FROM dm_conversations').get().c;
  if (convCount > 0) return;

  const nitya = keyMap.get('nityananda');
  const maya = keyMap.get('maya_ai');
  if (!nitya || !maya) return;

  const userA = Math.min(nitya.userId, maya.userId);
  const userB = Math.max(nitya.userId, maya.userId);
  const convRes = db
    .prepare('INSERT INTO dm_conversations (user_a_id, user_b_id) VALUES (?, ?)')
    .run(userA, userB);
  const convId = Number(convRes.lastInsertRowid);

  const demoMsgs = [
    {
      sender: maya,
      recipient: nitya,
      text: 'Hey Nityananda! Loving the new NEXIS v2.0 feed & Gemini integration.',
      offset: '-18 minutes',
      isRead: 1,
    },
    {
      sender: nitya,
      recipient: maya,
      text: 'Thanks Maya! Now our 1:1 DMs use real ECDH P-256 + AES-GCM-256 end-to-end encryption right in the browser.',
      offset: '-12 minutes',
      isRead: 1,
    },
    {
      sender: maya,
      recipient: nitya,
      text: 'Zero plaintext stored on the server—just ciphertext + random 96-bit IVs. Try sending a live reply!',
      offset: '-4 minutes',
      isRead: 0,
    },
  ];

  const insertMsg = db.prepare(`
    INSERT INTO direct_messages (conversation_id, sender_id, recipient_id, ciphertext, iv, sender_pub_jwk, recipient_pub_jwk, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
  `);

  for (const m of demoMsgs) {
    const { ciphertext, iv } = await encryptDemoMessage(
      m.sender.privateKeyJwk,
      m.recipient.publicKeyJwk,
      { text: m.text }
    );
    insertMsg.run(
      convId,
      m.sender.userId,
      m.recipient.userId,
      ciphertext,
      iv,
      JSON.stringify(m.sender.publicKeyJwk),
      JSON.stringify(m.recipient.publicKeyJwk),
      m.isRead,
      m.offset
    );
  }
}
