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

  // Aggregated attribution across the window.
  const sources = {}, referrers = {}, pages = {};
  let blogEntrants = 0, blogConversions = 0;
  const add = (into, from) => { for (const k in (from || {})) into[k] = (into[k] || 0) + from[k]; };

  for (let i = 0; i < n; i++) {
    const d = new Date(baseMs - i * 86400000).toISOString().slice(0, 10);
    const day = await getDay(s, d);
    const devs = day.devices || {};
    const unique = Object.keys(devs).length;
    tVisits += day.visits; tAnalyses += day.analyses; tUnique += unique;

    add(sources, day.sources);
    add(referrers, day.referrers);
    add(pages, day.pages);

    // Per-day blog views (from this day's page map) + blog funnel (from device entries).
    let dBlogViews = 0;
    for (const p in (day.pages || {})) if (p.startsWith("/learn")) dBlogViews += day.pages[p];
    for (const id in devs) {
      const v = devs[id];
      if (v && typeof v === "object" && v.e === "blog") {
        blogEntrants++;
        if (v.a) blogConversions++;
      }
    }
    days.push({ date: d, visits: day.visits, analyses: day.analyses, unique, blogViews: dBlogViews });
  }

  // Total blog vs tool page views across the window.
  let blogViews = 0, toolViews = 0;
  for (const p in pages) {
    if (p.startsWith("/learn")) blogViews += pages[p];
    else if (p === "/" || p === "/index.html") toolViews += pages[p];
  }
  const sortDesc = (obj) => Object.entries(obj).map(([k, v]) => ({ key: k, n: v })).sort((a, b) => b.n - a.n);
  const topReferrers = sortDesc(referrers).slice(0, 12);
  const topArticles = sortDesc(Object.fromEntries(Object.entries(pages).filter(([p]) => p.startsWith("/learn")))).slice(0, 10);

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
    sources,
    referrers: topReferrers,
    articles: topArticles,
    blog: { entrants: blogEntrants, conversions: blogConversions, views: blogViews, toolViews },
    emailCount,
    emails,
  });
};
