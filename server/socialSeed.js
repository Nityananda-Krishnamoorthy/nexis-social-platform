import { getDb } from './db.js';
import { getBuiltInTracks } from './musicLibrary.js';

export function seedSocialExtras() {
  const db = getDb();
  const tracks = getBuiltInTracks();
  const nitya = db.prepare("SELECT id FROM users WHERE username = 'nityananda'").get();
  const maya = db.prepare("SELECT id FROM users WHERE username = 'maya_ai'").get();
  const arjun = db.prepare("SELECT id FROM users WHERE username = 'arjun_dev'").get();
  if (!nitya || !maya || !arjun) return;

  // Seed 24h Instagram-style Notes if none active
  const activeNotes = db.prepare("SELECT COUNT(*) AS c FROM notes WHERE expires_at > datetime('now')").get().c;
  if (activeNotes === 0) {
    const insertNote = db.prepare(`
      INSERT OR REPLACE INTO notes (user_id, text, music_json, visibility, expires_at, created_at)
      VALUES (?, ?, ?, 'public', datetime('now', '+24 hours'), datetime('now', ?))
    `);
    insertNote.run(maya.id, 'Shipping Gemini 2.5 Flash UI ✨', JSON.stringify(tracks[0]), '-15 minutes');
    insertNote.run(arjun.id, 'Deep focus mode + E2EE 🔐', JSON.stringify(tracks[1]), '-35 minutes');
  }

  // Attach free music to seeded stories/instants that don't have music yet
  const storiesMissingMusic = db.prepare("SELECT id FROM stories WHERE music_json = '' OR music_json IS NULL").all();
  storiesMissingMusic.forEach((s, idx) => {
    db.prepare('UPDATE stories SET music_json = ? WHERE id = ?').run(JSON.stringify(tracks[idx % tracks.length]), s.id);
  });
  const instantsMissingMusic = db.prepare("SELECT id FROM instants WHERE music_json = '' OR music_json IS NULL").all();
  instantsMissingMusic.forEach((inst, idx) => {
    const tr = tracks[(idx + 1) % tracks.length];
    db.prepare('UPDATE instants SET music_json = ?, audio_tag = ? WHERE id = ?').run(
      JSON.stringify(tr),
      `${tr.title} • ${tr.artist}`,
      inst.id
    );
  });

  // Seed 24h Stories if none active
  const activeStories = db
    .prepare("SELECT COUNT(*) AS c FROM stories WHERE expires_at > datetime('now')")
    .get().c;
  if (activeStories === 0) {
    const insertStory = db.prepare(`
      INSERT INTO stories (user_id, media_url, bg_gradient, text_overlay, caption, visibility, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'), datetime('now', ?))
    `);
    insertStory.run(
      nitya.id,
      '/uploads/demo-nexis-arch.svg',
      'linear-gradient(135deg, #312e81 0%, #0e7490 100%)',
      'NEXIS v2.0 + E2EE Chat + Calls Live 🚀',
      'Testing 24h Stories, Instants, and WebRTC calls!',
      'public',
      '-25 minutes'
    );
    insertStory.run(
      maya.id,
      '/uploads/demo-gemini-pulse.svg',
      'linear-gradient(135deg, #042f2e 0%, #4f46e5 100%)',
      'Gemini 2.5 Flash Thread Insights ✨',
      'Try Ask Gemini on any thread for instant TL;DR + smart replies.',
      'public',
      '-1 hours'
    );
    insertStory.run(
      arjun.id,
      '',
      'linear-gradient(135deg, #064e3b 0%, #0f172a 60%, #0284c7 100%)',
      'Zero plaintext on the wire 🔐\nECDH P-256 + AES-GCM-256 + DTLS-SRTP',
      'Security engineering update from Bengaluru.',
      'public',
      '-2 hours'
    );
  }

  // Seed Instants (short-form visual moments)
  const instantsCount = db.prepare('SELECT COUNT(*) AS c FROM instants').get().c;
  if (instantsCount === 0) {
    const insertInstant = db.prepare(`
      INSERT INTO instants (user_id, title, caption, media_url, media_type, bg_gradient, audio_tag, duration_sec, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    const i1 = insertInstant.run(
      nitya.id,
      'Building NEXIS v2.0 in 60s',
      'From JWT HTTP-only refresh rotation to real-time WebRTC video calls & Gemini Copilot. #nexis #fullstack #instants',
      '/uploads/demo-nexis-arch.svg',
      'image',
      'linear-gradient(160deg, #1e1b4b 0%, #090d16 60%, #0891b2 100%)',
      'Synthwave Focus • NEXIS Studio',
      18,
      '-40 minutes'
    ).lastInsertRowid;
    const i2 = insertInstant.run(
      maya.id,
      'Designing Calm AI Interfaces',
      'Why contextual AI summaries and 1-click alt-text beat noisy floating chatbots every time. #gemini #uxdesign',
      '/uploads/demo-gemini-pulse.svg',
      'image',
      'linear-gradient(160deg, #042f2e 0%, #0f172a 60%, #4338ca 100%)',
      'Ambient Lo-Fi • Maya Lin',
      15,
      '-2 hours'
    ).lastInsertRowid;
    const i3 = insertInstant.run(
      arjun.id,
      'How E2EE Key Exchange Works',
      'Your private ECDH P-256 key stays in the browser; only ciphertext + random 96-bit IVs hit SQLite. #security #crypto',
      '',
      'card',
      'linear-gradient(160deg, #064e3b 0%, #090d16 55%, #0369a1 100%)',
      'Original Audio • Arjun Rao',
      22,
      '-5 hours'
    ).lastInsertRowid;

    db.prepare('INSERT OR IGNORE INTO instant_likes (user_id, instant_id) VALUES (?, ?)').run(maya.id, i1);
    db.prepare('INSERT OR IGNORE INTO instant_likes (user_id, instant_id) VALUES (?, ?)').run(arjun.id, i1);
    db.prepare('INSERT OR IGNORE INTO instant_likes (user_id, instant_id) VALUES (?, ?)').run(nitya.id, i2);
    db.prepare('INSERT OR IGNORE INTO instant_likes (user_id, instant_id) VALUES (?, ?)').run(nitya.id, i3);
  }

  // Seed initial activity logs for Nityananda if empty
  const actCount = db.prepare('SELECT COUNT(*) AS c FROM activity_logs WHERE user_id = ?').get(nitya.id).c;
  if (actCount === 0) {
    const insertAct = db.prepare(
      "INSERT INTO activity_logs (user_id, category, action, detail, created_at) VALUES (?, ?, ?, ?, datetime('now', ?))"
    );
    insertAct.run(nitya.id, 'auth', 'Signed in via JWT session', 'HTTP-only cookie rotation enabled', '-3 hours');
    insertAct.run(nitya.id, 'privacy', 'Registered ECDH P-256 E2EE key', 'End-to-end encrypted DMs active', '-2 hours');
    insertAct.run(nitya.id, 'interaction', 'Published NEXIS v2.0 announcement', 'Public post with #nexis #gemini', '-35 minutes');
    insertAct.run(nitya.id, 'media', 'Shared 24h Story', 'NEXIS v2.0 + E2EE Chat + Calls Live', '-25 minutes');
  }
}
