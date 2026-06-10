// Email capture -> Netlify Blobs. We own the list (the data moat).
// POST { email, source?, deviceId? }. Single opt-in, no verification.
// Deduped by lowercased email; repeat submits bump count + lastTs.
const { store, json } = require("./_analytics.js");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (_) {}
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) return json(400, { error: "Invalid email" });
  const source = String(body.source || "result").slice(0, 40);
  const deviceId = String(body.deviceId || "").slice(0, 64);

  let s;
  try { s = await store(); } catch (_) {
    // Blobs unavailable (e.g. local) — accept gracefully so the UX still confirms.
    console.log("FORMCHECK_SIGNUP(degraded)", email);
    return json(200, { ok: true, degraded: true });
  }

  const key = `email:${email}`;
  const now = new Date().toISOString();
  const existing = await s.get(key, { type: "json" }).catch(() => null);
  const rec = existing
    ? { ...existing, email, lastTs: now, count: (existing.count || 1) + 1, source, deviceId: deviceId || existing.deviceId }
    : { email, firstTs: now, lastTs: now, count: 1, source, deviceId };
  await s.setJSON(key, rec);

  return json(200, { ok: true, returning: !!existing });
};
