// Privacy-light analytics + per-device rate limit.
// POST { event: "visit" | "analyze", deviceId, ref?, path?, utm? }
//   visit   -> count a page visit + unique device, attribute source/referrer/page, returns { ok }
//   analyze -> check + enforce daily rate limit, returns { allowed, remaining }
// Device id is a random client-generated token in localStorage — no PII.
// ref/path/utm let us answer "where from" + "did they visit the blog" (no PII —
// just the referring host, the page path, and any UTM tags).

const {
  RATE_LIMIT, EXCLUDED_IPS, clientIp, store, today, getDay, json, maybeAlert,
  refHost, pageKind, normPath, sourceBucket, bump,
} = require("./_analytics.js");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  // Raj's own IP — don't count (backup to the ?notrack device flag)
  if (EXCLUDED_IPS.has(clientIp(event))) return json(200, { ok: true, allowed: true, remaining: RATE_LIMIT, excluded: true });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (_) {}
  const deviceId = String(body.deviceId || "").slice(0, 64) || "anon";
  const kind = body.event === "analyze" ? "analyze" : "visit";

  let s;
  try { s = await store(); } catch (_) {
    // Blobs unavailable (e.g. local) — never block the user.
    return json(200, { ok: true, allowed: true, remaining: RATE_LIMIT, degraded: true });
  }

  const date = today();
  const day = await getDay(s, date);
  const firstSeenToday = !day.devices[deviceId];

  const path = normPath(body.path);
  const pk = pageKind(path);

  if (kind === "visit") {
    day.visits += 1;
    bump(day.pages, path); // page-view counts (all views) -> top pages / blog views
    if (firstSeenToday) {
      // First touch of this device today: record entry page + attribute the source.
      day.devices[deviceId] = { e: pk, a: 0 };
      const host = refHost(body.ref);
      const src = sourceBucket(host, body.utm);
      bump(day.sources, src);
      if (host && src !== "internal") bump(day.referrers, host);
    }
    const uniqueCount = Object.keys(day.devices).length;
    const alerted = await maybeAlert(day, uniqueCount);
    if (alerted) day.alerted = true;
    await s.setJSON(`day:${date}`, day);
    return json(200, { ok: true, unique: uniqueCount });
  }

  // analyze: enforce per-device daily cap
  const rlKey = `rl:${date}:${deviceId}`;
  const rl = (await s.get(rlKey, { type: "json" })) || { count: 0 };
  if (rl.count >= RATE_LIMIT) {
    return json(200, { allowed: false, remaining: 0, limit: RATE_LIMIT });
  }
  rl.count += 1;
  await s.setJSON(rlKey, rl);

  day.analyses += 1;
  // Mark this device as converted (analyzed) so we can measure the blog->swing funnel.
  let dev = day.devices[deviceId];
  if (!dev || typeof dev !== "object") dev = day.devices[deviceId] = { e: "tool", a: 0 };
  dev.a = 1;
  await s.setJSON(`day:${date}`, day);

  return json(200, { allowed: true, remaining: RATE_LIMIT - rl.count, limit: RATE_LIMIT });
};
