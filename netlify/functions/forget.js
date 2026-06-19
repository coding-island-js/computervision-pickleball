// "Forget this device" — removes the identifiers we hold for a device.
// POST { deviceId }                  -> clears the device from TODAY (public, self-serve).
// POST { deviceId, token, allDays }  -> admin: strips the device from EVERY stored day
//                                       (last 60). Used by the admin page to pull Raj's
//                                       own testing out of the visitor/funnel numbers.
// Best-effort; honest about what it can clear. Raw page-view/source counters are not
// per-device, so those can't be decremented — only the unique-device + funnel data.

const { store, today, getDay, json } = require("./_analytics.js");

const PURGE_DAYS = 60;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (_) {}
  const deviceId = String(body.deviceId || "").slice(0, 64);
  if (!deviceId) return json(400, { error: "Missing deviceId" });

  // Admin "remove me from all stats": token-gated, sweeps the whole window.
  const isAdminAll = !!body.allDays && body.token && body.token === process.env.ADMIN_TOKEN;
  if (body.allDays && !isAdminAll) return json(401, { error: "Unauthorized" });

  let s;
  try { s = await store(); } catch (_) { return json(200, { ok: true, degraded: true }); }

  const base = today();
  const baseMs = Date.parse(base + "T00:00:00Z");
  const span = isAdminAll ? PURGE_DAYS : 1;
  let daysCleared = 0;

  for (let i = 0; i < span; i++) {
    const date = new Date(baseMs - i * 86400000).toISOString().slice(0, 10);
    try { await s.delete(`rl:${date}:${deviceId}`); } catch (_) {}
    const day = await getDay(s, date);
    if (day.devices && day.devices[deviceId]) {
      delete day.devices[deviceId];
      await s.setJSON(`day:${date}`, day);
      daysCleared++;
    }
  }

  // Also drop any captured email tied to this device (emails are keyed by
  // address, so we list + match on deviceId). Best-effort.
  try {
    const listing = await s.list({ prefix: "email:" });
    for (const b of listing.blobs || []) {
      const rec = await s.get(b.key, { type: "json" }).catch(() => null);
      if (rec && rec.deviceId === deviceId) await s.delete(b.key).catch(() => {});
    }
  } catch (_) {}

  return json(200, { ok: true, daysCleared });
};
