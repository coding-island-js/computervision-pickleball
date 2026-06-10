// Admin stats. GET ?token=ADMIN_TOKEN&days=14
// Returns per-day aggregates for the admin dashboard. Token-gated.

const { store, today, getDay, json } = require("./_analytics.js");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") return json(405, { error: "Method not allowed" });

  const params = event.queryStringParameters || {};
  const token = params.token || "";
  const admin = process.env.ADMIN_TOKEN;
  if (!admin) return json(500, { error: "Server missing ADMIN_TOKEN." });
  if (token !== admin) return json(401, { error: "Unauthorized" });

  let s;
  try { s = await store(); } catch (_) {
    return json(200, { degraded: true, days: [], totals: { visits: 0, analyses: 0, unique: 0 } });
  }

  const n = Math.min(parseInt(params.days, 10) || 14, 60);
  const base = today();
  const baseMs = Date.parse(base + "T00:00:00Z");
  const days = [];
  let tVisits = 0, tAnalyses = 0, tUnique = 0;

  for (let i = 0; i < n; i++) {
    const d = new Date(baseMs - i * 86400000).toISOString().slice(0, 10);
    const day = await getDay(s, d);
    const unique = Object.keys(day.devices || {}).length;
    tVisits += day.visits; tAnalyses += day.analyses; tUnique += unique;
    days.push({ date: d, visits: day.visits, analyses: day.analyses, unique });
  }

  // Captured emails (we own the list). Token-gated, so returning PII is fine.
  let emails = [], emailCount = 0;
  try {
    const listing = await s.list({ prefix: "email:" });
    const keys = (listing.blobs || []).map((b) => b.key);
    emailCount = keys.length;
    const recs = await Promise.all(keys.slice(0, 500).map((k) => s.get(k, { type: "json" }).catch(() => null)));
    emails = recs.filter(Boolean)
      .sort((a, b) => String(b.firstTs || "").localeCompare(String(a.firstTs || "")))
      .map((r) => ({ email: r.email, firstTs: r.firstTs, source: r.source }));
  } catch (_) {}

  return json(200, {
    generated: base,
    totals: { visits: tVisits, analyses: tAnalyses, unique: tUnique },
    days,
    emailCount,
    emails,
  });
};
