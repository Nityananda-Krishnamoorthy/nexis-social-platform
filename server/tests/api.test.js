import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { webcrypto } from 'node:crypto';
import { createApp } from '../app.js';
import { closeDb, getDb } from '../db.js';

let server;
let baseUrl;

function extractCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const map = {};
  for (const cookieStr of raw) {
    const [pair] = cookieStr.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return map;
}

function cookieHeader(map) {
  return Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

before(async () => {
  const app = createApp({ dbPath: ':memory:', skipSeed: false, seedDemo: true });
  await app.locals.seedPromise;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  closeDb();
});

describe('NEXIS Full-Stack API', () => {
  let userCookies = {};

  it('registers a user and sets HTTP-only JWT access & refresh cookies', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'tester_one',
        displayName: 'Tester One',
        email: 'tester1@nexis.dev',
        password: 'Password123!',
      }),
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.user.username, 'tester_one');
    userCookies = extractCookies(res);
    assert.ok(userCookies.nexis_access);
    assert.ok(userCookies.nexis_refresh);
  });

  it('rotates refresh tokens and revokes on replay', async () => {
    const oldRefresh = userCookies.nexis_refresh;
    const res1 = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(res1.status, 200);
    const rotatedCookies = extractCookies(res1);
    assert.ok(rotatedCookies.nexis_refresh);
    assert.notEqual(rotatedCookies.nexis_refresh, oldRefresh);
    userCookies = rotatedCookies;

    // Replay old refresh token -> should reject with 401
    const replayRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: `nexis_refresh=${oldRefresh}` },
    });
    assert.equal(replayRes.status, 401);
  });

  it('creates posts, filters by hashtag, and enforces followers-only visibility', async () => {
    // Re-login after reuse detection revoked tokens
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'tester_one', password: 'Password123!' }),
    });
    assert.equal(loginRes.status, 200);
    userCookies = extractCookies(loginRes);

    // Public post with hashtag
    const pubRes = await fetch(`${baseUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        content: 'Testing #nexisrebuild algorithmic feed and #gemini integration!',
        visibility: 'public',
      }),
    });
    assert.equal(pubRes.status, 201);
    const { post: pubPost } = await pubRes.json();
    assert.ok(pubPost.hashtags.includes('nexisrebuild'));

    // Followers-only post
    const privRes = await fetch(`${baseUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        content: 'Secret followers-only roadmap note',
        visibility: 'followers',
      }),
    });
    assert.equal(privRes.status, 201);
    const { post: privPost } = await privRes.json();

    // Guest should see public hashtag post, NOT followers-only post
    const guestTagRes = await fetch(`${baseUrl}/api/posts?tag=nexisrebuild`);
    assert.equal(guestTagRes.status, 200);
    const guestTagData = await guestTagRes.json();
    assert.equal(guestTagData.posts.length, 1);

    const guestPrivRes = await fetch(`${baseUrl}/api/posts/${privPost.id}`);
    assert.equal(guestPrivRes.status, 403);
  });

  it('supports likes, bookmarks, and @gemini comment auto-replies', async () => {
    const feedRes = await fetch(`${baseUrl}/api/posts?feed=for_you`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    const { posts } = await feedRes.json();
    assert.ok(posts.length > 0);
    const targetId = posts[0].id;

    const likeRes = await fetch(`${baseUrl}/api/posts/${targetId}/like`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(likeRes.status, 200);
    const likeData = await likeRes.json();
    assert.equal(likeData.liked, true);

    const bmRes = await fetch(`${baseUrl}/api/posts/${targetId}/bookmark`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(bmRes.status, 200);
    assert.equal((await bmRes.json()).bookmarked, true);

    const commentRes = await fetch(`${baseUrl}/api/posts/${targetId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ content: 'Hey @gemini what is the key takeaway here?' }),
    });
    assert.equal(commentRes.status, 201);
    const commentData = await commentRes.json();
    assert.ok(commentData.comment);
    assert.ok(commentData.aiReplyComment);
    assert.equal(commentData.aiReplyComment.isAi, true);
  });

  it('provides Gemini compose, hashtag suggestion, analysis, and pulse endpoints', async () => {
    const composeRes = await fetch(`${baseUrl}/api/gemini/compose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ prompt: 'Building a real-time social app', tone: 'technical' }),
    });
    assert.equal(composeRes.status, 200);
    const composeData = await composeRes.json();
    assert.ok(composeData.text.length > 20);

    const pulseRes = await fetch(`${baseUrl}/api/gemini/pulse`);
    assert.equal(pulseRes.status, 200);
    const pulseData = await pulseRes.json();
    assert.ok(pulseData.headline);
    assert.ok(pulseData.summary);
  });

  it('supports E2EE 1:1 private chat with ECDH P-256 + AES-GCM-256 and read receipts', async () => {
    const { subtle } = webcrypto;
    // Register second user
    const reg2 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'tester_two',
        displayName: 'Tester Two',
        email: 'tester2@nexis.dev',
        password: 'Password123!',
      }),
    });
    assert.equal(reg2.status, 201);
    const user2Cookies = extractCookies(reg2);

    // Generate client-side ECDH P-256 keypairs for user 1 & user 2
    const kp1 = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    const kp2 = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    const pub1Jwk = await subtle.exportKey('jwk', kp1.publicKey);
    const pub2Jwk = await subtle.exportKey('jwk', kp2.publicKey);

    assert.equal(
      (await fetch(`${baseUrl}/api/chat/keys`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
        body: JSON.stringify({ publicKeyJwk: pub1Jwk }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/chat/keys`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(user2Cookies) },
        body: JSON.stringify({ publicKeyJwk: pub2Jwk }),
      })).status,
      200
    );

    // Start conversation from user 1 to tester_two
    const convRes = await fetch(`${baseUrl}/api/chat/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ username: 'tester_two' }),
    });
    assert.equal(convRes.status, 200);
    const { conversation } = await convRes.json();

    // Encrypt message client-side from user 1 -> user 2
    const secretText = 'Top secret Instagram-style DM message!';
    const aes1 = await subtle.deriveKey(
      { name: 'ECDH', public: kp2.publicKey },
      kp1.privateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const cipherBuf = await subtle.encrypt(
      { name: 'AES-GCM', iv },
      aes1,
      new TextEncoder().encode(JSON.stringify({ text: secretText }))
    );

    const sendRes = await fetch(`${baseUrl}/api/chat/conversations/${conversation.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        ciphertext: Buffer.from(cipherBuf).toString('base64'),
        iv: Buffer.from(iv).toString('base64'),
        senderPubJwk: pub1Jwk,
        recipientPubJwk: pub2Jwk,
      }),
    });
    assert.equal(sendRes.status, 201);
    const { message: sentMsg } = await sendRes.json();

    // Verify database contains ZERO plaintext
    const dbRow = getDb().prepare('SELECT ciphertext FROM direct_messages WHERE id = ?').get(sentMsg.id);
    assert.ok(!dbRow.ciphertext.includes('Top secret'));

    // Recipient fetches and decrypts message
    const msgsRes = await fetch(`${baseUrl}/api/chat/conversations/${conversation.id}/messages`, {
      headers: { Cookie: cookieHeader(user2Cookies) },
    });
    assert.equal(msgsRes.status, 200);
    const { messages } = await msgsRes.json();
    assert.equal(messages.length, 1);

    const senderPubImported = await subtle.importKey(
      'jwk',
      messages[0].senderPubJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const aes2 = await subtle.deriveKey(
      { name: 'ECDH', public: senderPubImported },
      kp2.privateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const decryptedBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(messages[0].iv, 'base64') },
      aes2,
      Buffer.from(messages[0].ciphertext, 'base64')
    );
    const parsed = JSON.parse(new TextDecoder().decode(decryptedBuf));
    assert.equal(parsed.text, secretText);

    // Mark read
    const readRes = await fetch(`${baseUrl}/api/chat/conversations/${conversation.id}/read`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(user2Cookies) },
    });
    assert.equal(readRes.status, 200);
    assert.equal((await readRes.json()).markedCount, 1);

    // Production build disables passwordless /api/auth/demo endpoint
    const demoRes = await fetch(`${baseUrl}/api/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nityananda' }),
    });
    assert.equal(demoRes.status, 404);
  });

  it('supports 24h Stories, Instants, Account Activity, Blocking/Unblocking, and Live Video Call signaling', async () => {
    // 1. Stories
    const createStory = await fetch(`${baseUrl}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        textOverlay: 'Shipping Stories on NEXIS!',
        caption: '24h story test',
        visibility: 'public',
      }),
    });
    assert.equal(createStory.status, 201);
    const { story } = await createStory.json();

    const storiesList = await fetch(`${baseUrl}/api/stories`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(storiesList.status, 200);
    const { groups } = await storiesList.json();
    assert.ok(groups.some((g) => g.stories.some((s) => s.id === story.id)));

    // 2. Instants
    const createInst = await fetch(`${baseUrl}/api/instants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        title: 'Quick NEXIS Instant',
        caption: 'Short vertical moment #instants',
        mediaType: 'card',
      }),
    });
    assert.equal(createInst.status, 201);
    const { instant } = await createInst.json();

    const likeInst = await fetch(`${baseUrl}/api/instants/${instant.id}/like`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(likeInst.status, 200);
    assert.equal((await likeInst.json()).liked, true);

    // 3. WebRTC Audio/Video Call Signaling & Call Logs
    const convRes = await fetch(`${baseUrl}/api/chat/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ username: 'maya_ai' }),
    });
    const { conversation } = await convRes.json();

    const startCall = await fetch(`${baseUrl}/api/chat/conversations/${conversation.id}/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ action: 'start', callType: 'video', offer: { type: 'offer', sdp: 'v=0' } }),
    });
    assert.equal(startCall.status, 201);
    const { callId } = await startCall.json();

    const endCall = await fetch(`${baseUrl}/api/chat/conversations/${conversation.id}/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ action: 'end', callId, durationSec: 18 }),
    });
    assert.equal(endCall.status, 200);

    // 4. Activity Log & Search History
    await fetch(`${baseUrl}/api/activity/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ query: '#nexis' }),
    });
    const actRes = await fetch(`${baseUrl}/api/activity`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(actRes.status, 200);
    const actData = await actRes.json();
    assert.ok(actData.summary.storiesCount >= 1);
    assert.ok(actData.summary.instantsCount >= 1);
    assert.ok(actData.summary.callsCount >= 1);
    assert.ok(actData.logs.length > 0);

    // 5. Blocking & Unblocking
    const blkRes = await fetch(`${baseUrl}/api/users/arjun_dev/block`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(blkRes.status, 200);
    assert.equal((await blkRes.json()).blocked, true);

    const blkList = await fetch(`${baseUrl}/api/users/blocked`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(blkList.status, 200);
    assert.ok((await blkList.json()).blockedUsers.some((u) => u.username === 'arjun_dev'));

    // Unblock
    const unblkRes = await fetch(`${baseUrl}/api/users/arjun_dev/block`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(unblkRes.status, 200);
    assert.equal((await unblkRes.json()).blocked, false);
  });

  it('supports Instagram-style Notes, built-in free music catalog, Spotify/YT Music link resolution, and music attachments', async () => {
    // 1. Free Music Search returns trending & built-in royalty-free WAV tracks
    const trendingMusicRes = await fetch(`${baseUrl}/api/music/search`);
    assert.equal(trendingMusicRes.status, 200);
    const trendingData = await trendingMusicRes.json();
    assert.ok(trendingData.tracks.length >= 6);

    const musicRes = await fetch(`${baseUrl}/api/music/search?q=midnight`);
    assert.equal(musicRes.status, 200);
    const { tracks } = await musicRes.json();
    assert.ok(tracks.length > 0);
    const freeTrack = tracks.find((t) => t.source === 'nexis_free');
    assert.ok(freeTrack);
    assert.ok(freeTrack.previewUrl.endsWith('.wav'));

    // 1b. Spotify OAuth status endpoint (server-env controlled, no client key override callback)
    const spStatus = await fetch(`${baseUrl}/api/spotify/status`);
    assert.equal(spStatus.status, 200);
    const spStatusData = await spStatus.json();
    assert.equal(typeof spStatusData.configured, 'boolean');

    const spLogin = await fetch(`${baseUrl}/api/spotify/login`, { redirect: 'manual' });
    assert.ok([302, 400].includes(spLogin.status));

    // 2. Spotify & YouTube Music link resolution
    const spotifyRes = await fetch(`${baseUrl}/api/music/resolve-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT' }),
    });
    assert.equal(spotifyRes.status, 200);
    const spData = await spotifyRes.json();
    assert.equal(spData.track.source, 'spotify');
    assert.ok(spData.track.embedUrl.includes('open.spotify.com/embed/track/'));

    const ytmRes = await fetch(`${baseUrl}/api/music/resolve-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ' }),
    });
    assert.equal(ytmRes.status, 200);
    const ytmData = await ytmRes.json();
    assert.equal(ytmData.track.source, 'youtube_music');
    assert.ok(ytmData.track.embedUrl.includes('youtube.com/embed/dQw4w9WgXcQ'));

    // 3. Create 24h Note with Music
    const noteRes = await fetch(`${baseUrl}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        text: 'Coding late with synthwave!',
        music: freeTrack,
        visibility: 'public',
      }),
    });
    assert.equal(noteRes.status, 201);
    const { note } = await noteRes.json();
    assert.equal(note.music.id, freeTrack.id);

    const notesList = await fetch(`${baseUrl}/api/notes`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(notesList.status, 200);
    assert.ok((await notesList.json()).notes.some((n) => n.id === note.id));

    // 4. Attach 30s clipped music segment to Post
    const clippedTrack = { ...freeTrack, clipStartSec: 2, clipDurationSec: 15 };
    const postRes = await fetch(`${baseUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        content: 'Post with 15s trimmed music clip!',
        music: clippedTrack,
      }),
    });
    assert.equal(postRes.status, 201);
    const createdPost = (await postRes.json()).post;
    assert.equal(createdPost.music.id, freeTrack.id);
    assert.equal(createdPost.music.clipStartSec, 2);
    assert.equal(createdPost.music.clipDurationSec, 15);

    // 5. Profile Connections (followers/following) & User Instants filter
    const connRes = await fetch(`${baseUrl}/api/users/nityananda/connections?type=followers`);
    assert.equal(connRes.status, 200);
    const connData = await connRes.json();
    assert.ok(Array.isArray(connData.users));
    assert.ok(connData.users.length > 0);

    const userInstRes = await fetch(`${baseUrl}/api/instants?username=nityananda`);
    assert.equal(userInstRes.status, 200);
    const userInstData = await userInstRes.json();
    assert.ok(userInstData.instants.every((i) => i.author.username === 'nityananda'));
  });

  it('supports story 15-60s durations, E2EE group chats, privacy overrides, mute, theme, disappearing & view-once', async () => {
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `alice_v2_${Date.now()}`,
        displayName: 'Alice V2',
        email: `alice_v2_${Date.now()}@nexis.app`,
        password: 'password123',
      }),
    });
    assert.equal(regA.status, 201);
    const cookiesA = extractCookies(regA);
    const userA = (await regA.json()).user;

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `bob_v2_${Date.now()}`,
        displayName: 'Bob V2',
        email: `bob_v2_${Date.now()}@nexis.app`,
        password: 'password123',
      }),
    });
    assert.equal(regB.status, 201);
    const cookiesB = extractCookies(regB);
    const userB = (await regB.json()).user;

    const regC = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `carol_v2_${Date.now()}`,
        displayName: 'Carol V2',
        email: `carol_v2_${Date.now()}@nexis.app`,
        password: 'password123',
      }),
    });
    assert.equal(regC.status, 201);
    const userC = (await regC.json()).user;

    // 1. Story duration clamping: minimum 15s, maximum 60s
    const sLow = await fetch(`${baseUrl}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesA) },
      body: JSON.stringify({ textOverlay: 'Short story test', durationSec: 5 }),
    });
    assert.equal(sLow.status, 201);
    assert.equal((await sLow.json()).story.durationSec, 15);

    const sHigh = await fetch(`${baseUrl}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesA) },
      body: JSON.stringify({ textOverlay: 'Long story test', durationSec: 120 }),
    });
    assert.equal(sHigh.status, 201);
    assert.equal((await sHigh.json()).story.durationSec, 60);

    // 2. Group chat creation + multi-recipient E2EE envelope message
    const grpRes = await fetch(`${baseUrl}/api/chat/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesA) },
      body: JSON.stringify({
        isGroup: true,
        groupName: 'Core Team',
        usernames: [userB.username, userC.username],
      }),
    });
    assert.equal(grpRes.status, 201);
    const groupConv = (await grpRes.json()).conversation;
    assert.equal(groupConv.isGroup, true);
    assert.equal(groupConv.groupName, 'Core Team');
    assert.ok(groupConv.participants.length >= 3);

    const grpMsgRes = await fetch(`${baseUrl}/api/chat/conversations/${groupConv.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesA) },
      body: JSON.stringify({
        groupEnvelopes: {
          [userA.id]: { ciphertext: 'AAA', iv: '111' },
          [userB.id]: { ciphertext: 'BBB', iv: '222' },
        },
      }),
    });
    assert.equal(grpMsgRes.status, 201);
    const grpMsg = (await grpMsgRes.json()).message;
    assert.equal(grpMsg.groupEnvelopes[userB.id].ciphertext, 'BBB');

    // 3. Global privacy off -> read receipts suppressed, then per-chat override 'on' restores them
    const privPatch = await fetch(`${baseUrl}/api/chat/privacy`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesB) },
      body: JSON.stringify({ globalReadReceipts: false, globalTypingIndicator: false }),
    });
    assert.equal(privPatch.status, 200);
    assert.equal((await privPatch.json()).globalReadReceipts, false);

    const readSuppressed = await fetch(`${baseUrl}/api/chat/conversations/${groupConv.id}/read`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(cookiesB) },
    });
    assert.equal(readSuppressed.status, 200);
    assert.equal((await readSuppressed.json()).suppressed, true);

    // Enable readReceiptsMode: 'on', mute, theme, and disappearingSec on this chat for User B
    const settingsRes = await fetch(`${baseUrl}/api/chat/conversations/${groupConv.id}/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesB) },
      body: JSON.stringify({
        isMuted: true,
        theme: 'rose',
        disappearingSec: 3600,
        readReceiptsMode: 'on',
      }),
    });
    assert.equal(settingsRes.status, 200);
    const updatedConvB = (await settingsRes.json()).conversation;
    assert.equal(updatedConvB.theme, 'rose');
    assert.equal(updatedConvB.disappearingSec, 3600);
    assert.equal(updatedConvB.mySettings.isMuted, true);
    assert.equal(updatedConvB.mySettings.readReceiptsMode, 'on');

    const readOverridden = await fetch(`${baseUrl}/api/chat/conversations/${groupConv.id}/read`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(cookiesB) },
    });
    assert.equal(readOverridden.status, 200);
    assert.equal((await readOverridden.json()).suppressed, false);

    // Muted chat does not add to totalUnread
    const msg2Res = await fetch(`${baseUrl}/api/chat/conversations/${groupConv.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesA) },
      body: JSON.stringify({
        groupEnvelopes: {
          [userA.id]: { ciphertext: 'CCC', iv: '333' },
          [userB.id]: { ciphertext: 'DDD', iv: '444' },
        },
        viewOnce: true,
      }),
    });
    assert.equal(msg2Res.status, 201);
    const voMsg = (await msg2Res.json()).message;
    assert.equal(voMsg.isViewOnce, true);
    assert.ok(voMsg.expiresAt);

    const listB = await fetch(`${baseUrl}/api/chat/conversations`, {
      headers: { Cookie: cookieHeader(cookiesB) },
    });
    const listBData = await listB.json();
    assert.equal(listBData.totalUnread, 0);

    // 4. View-Once consumption burns ciphertext on server
    const voOpenRes = await fetch(`${baseUrl}/api/chat/messages/${voMsg.id}/view-once`, {
      method: 'POST',
      headers: { Cookie: cookieHeader(cookiesB) },
    });
    assert.equal(voOpenRes.status, 200);
    assert.equal((await voOpenRes.json()).viewOnceOpened, true);

    const threadRes = await fetch(`${baseUrl}/api/chat/conversations/${groupConv.id}/messages`, {
      headers: { Cookie: cookieHeader(cookiesB) },
    });
    const threadMsgs = (await threadRes.json()).messages;
    const consumedVo = threadMsgs.find((m) => m.id === voMsg.id);
    assert.equal(consumedVo.viewOnceOpened, true);
    assert.equal(consumedVo.ciphertext, '');
    assert.equal(consumedVo.groupEnvelopes, null);
  });

  it('provides background Sentry monitoring status and accepts silent client error beacons', async () => {
    const statusRes = await fetch(`${baseUrl}/api/diagnostics/status`);
    assert.equal(statusRes.status, 200);
    const statusData = await statusRes.json();
    assert.equal(statusData.release, 'nexis-social-platform@2.0.0');
    assert.equal('clientDsn' in statusData, false);

    // Client ErrorBoundary / 5xx failure beacon works silently without exposing error logs in client Settings
    const clientErrRes = await fetch(`${baseUrl}/api/diagnostics/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Simulated React render failure',
        route: '/messages',
        level: 'error',
        statusCode: 500,
      }),
    });
    assert.equal(clientErrRes.status, 201);
    assert.equal((await clientErrRes.json()).ok, true);

    // Client config override callbacks are removed
    const geminiCfg = await fetch(`${baseUrl}/api/gemini/config`, { method: 'POST' });
    assert.equal(geminiCfg.status, 404);
  });

  it('supports Instagram-style Edit Profile fields (username, pronouns, category, gender, links, suggestions)', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `ig_edit_${Date.now()}`,
        displayName: 'IG Edit User',
        email: `ig_edit_${Date.now()}@nexis.app`,
        password: 'password123',
      }),
    });
    assert.equal(reg.status, 201);
    const cookies = extractCookies(reg);

    // Reject taken username
    const clashRes = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies) },
      body: JSON.stringify({ username: 'nityananda' }),
    });
    assert.equal(clashRes.status, 409);

    const newHandle = `ig_updated_${Date.now()}`;
    const patchRes = await fetch(`${baseUrl}/api/users/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies) },
      body: JSON.stringify({
        username: newHandle,
        displayName: 'Updated Creator',
        pronouns: 'they/them',
        category: 'Digital Creator',
        gender: 'custom',
        bio: 'Building on NEXIS',
        links: [
          { title: 'Portfolio', url: 'https://nexis.dev' },
          { title: 'GitHub', url: 'https://github.com/nexis' },
        ],
        showAccountSuggestions: false,
      }),
    });
    assert.equal(patchRes.status, 200);
    const updatedUser = (await patchRes.json()).user;
    assert.equal(updatedUser.username, newHandle);
    assert.equal(updatedUser.pronouns, 'they/them');
    assert.equal(updatedUser.category, 'Digital Creator');
    assert.equal(updatedUser.gender, 'custom');
    assert.equal(updatedUser.links.length, 2);
    assert.equal(updatedUser.showAccountSuggestions, false);
  });

  it('supports Instagram Story stickers, interactive polls, and Close Friends visibility', async () => {
    const storyRes = await fetch(`${baseUrl}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        textOverlay: 'Shipping Stories v2!',
        visibility: 'close_friends',
        stickers: {
          textStyle: 'neon',
          location: 'Bengaluru',
          link: 'https://nexis.dev',
          poll: {
            question: 'Dark mode or Light mode?',
            options: ['Dark', 'Light'],
          },
        },
      }),
    });
    assert.equal(storyRes.status, 201);
    const createdStory = (await storyRes.json()).story;
    assert.equal(createdStory.visibility, 'close_friends');
    assert.equal(createdStory.stickers.textStyle, 'neon');
    assert.equal(createdStory.stickers.location, 'Bengaluru');
    assert.equal(createdStory.stickers.poll.question, 'Dark mode or Light mode?');

    const voteRes = await fetch(`${baseUrl}/api/stories/${createdStory.id}/poll-vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ optionIndex: 0 }),
    });
    assert.equal(voteRes.status, 200);
    const voteData = await voteRes.json();
    assert.equal(voteData.pollResults.total, 1);
    assert.deepEqual(voteData.pollResults.counts, [1, 0]);
    assert.equal(voteData.pollResults.myVote, 0);
  });

  it('supports Instagram DM emoji reactions and toggle removal', async () => {
    const convRes = await fetch(`${baseUrl}/api/chat/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ username: 'maya_ai' }),
    });
    const conv = (await convRes.json()).conversation;

    const msgRes = await fetch(`${baseUrl}/api/chat/conversations/${conv.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        ciphertext: 'abc',
        iv: 'def',
        senderPubJwk: { kty: 'EC', crv: 'P-256', x: '1', y: '2' },
        recipientPubJwk: { kty: 'EC', crv: 'P-256', x: '3', y: '4' },
      }),
    });
    assert.equal(msgRes.status, 201);
    const msg = (await msgRes.json()).message;

    const react1 = await fetch(`${baseUrl}/api/chat/messages/${msg.id}/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ emoji: '❤️' }),
    });
    assert.equal(react1.status, 200);
    const r1Data = await react1.json();
    assert.equal(Object.values(r1Data.reactions)[0], '❤️');

    // Toggling the same emoji removes it
    const react2 = await fetch(`${baseUrl}/api/chat/messages/${msg.id}/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({ emoji: '❤️' }),
    });
    assert.equal(react2.status, 200);
    assert.deepEqual((await react2.json()).reactions, {});
  });

  it('supports unified Instagram-style search across accounts, tags, audio, and recent searches', async () => {
    const searchRes = await fetch(`${baseUrl}/api/search?q=maya`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(Array.isArray(searchData.accounts));
    assert.ok(searchData.accounts.some((u) => u.username === 'maya_ai'));
    assert.ok(Array.isArray(searchData.tags));
    assert.ok(Array.isArray(searchData.reels));
    assert.ok(Array.isArray(searchData.audio));
    assert.ok(Array.isArray(searchData.posts));

    const saveRes = await fetch(`${baseUrl}/api/activity/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(userCookies) },
      body: JSON.stringify({
        type: 'account',
        username: 'maya_ai',
        displayName: 'Maya Lin',
        query: '@maya_ai',
      }),
    });
    assert.equal(saveRes.status, 200);

    const recentRes = await fetch(`${baseUrl}/api/activity/search`, {
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(recentRes.status, 200);
    const recentData = await recentRes.json();
    assert.ok(recentData.recentSearches.length >= 1);
    const mayaEntry = recentData.recentSearches.find((r) => r.username === 'maya_ai');
    assert.ok(mayaEntry);

    const delRes = await fetch(`${baseUrl}/api/activity/search/${mayaEntry.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader(userCookies) },
    });
    assert.equal(delRes.status, 200);
  });
});
