import { getDb } from './db.js';

export function logActivity(userId, category, action, detail = '', targetId = null) {
  if (!userId) return;
  try {
    const db = getDb();
    db.prepare(
      'INSERT INTO activity_logs (user_id, category, action, detail, target_id) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, category, action, String(detail || '').slice(0, 240), targetId);
  } catch {
    // never fail primary request due to telemetry log
  }
}
