// "Forget this device" — removes the identifiers we hold for a device today.
// POST { deviceId }. Deletes the device's rate-limit doc and drops it from
// today's unique-device map. Best-effort; honest about what it can clear.

const { store, today, getDay, json } = require("./_analytics.js");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (_) {}
  const deviceId = String(body.deviceId || "").slice(0, 64);
  if (!deviceId) return json(400, { error: "Missing deviceId" });

  let s;
  try { s = await store(); } catch (_) { return json(200, { ok: true, degraded: true }); }

  const date = today();
  try { await s.delete(`rl:${date}:${deviceId}`); } catch (_) {}

  const day = await getDay(s, date);
  if (day.devices && day.devices[deviceId]) {
    delete day.devices[deviceId];
    await s.setJSON(`day:${date}`, day);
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

  return json(200, { ok: true });
};
