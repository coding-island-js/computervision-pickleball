// Shared analytics helpers (Netlify Blobs). Low-traffic MVP: read-modify-write
// on a single daily doc. Not strictly atomic, but fine at launch volumes.

const RATE_LIMIT = 15; // analyses per device per day
const SPIKE_THRESHOLD = 50; // unique devices/day that triggers an email alert
const EXCLUDED_IPS = new Set(["47.144.157.38"]); // Raj's own visits (backup to the ?notrack device flag)
const OUR_HOST = "pickleball.withmagic.ai";
const MAP_CAP = 300; // max distinct keys we keep per map per day (referrers/pages) — guards doc size

function clientIp(event) {
  const h = event.headers || {};
  return (h["x-nf-client-connection-ip"] || (h["x-forwarded-for"] || "").split(",")[0] || "").trim();
}

// --- traffic-source attribution (privacy-light: host + UTM only, no PII) ---

const SEARCH_HOSTS = ["google.", "bing.", "duckduckgo.", "duckduckgo", "yahoo.", "ecosia.", "yandex.", "baidu.", "brave.", "qwant.", "startpage."];
const SOCIAL_HOSTS = ["reddit.", "t.co", "twitter.", "x.com", "facebook.", "fb.", "instagram.", "youtube.", "youtu.be", "linkedin.", "lnkd.", "tiktok.", "pinterest.", "threads.", "telegram.", "t.me", "discord.", "quora.", "mastodon", "bsky."];

// Normalize a referrer URL to a bare host (lowercase, no www.). "" if none/garbage.
function refHost(ref) {
  if (!ref) return "";
  try {
    const u = new URL(ref);
    return u.hostname.toLowerCase().replace(/^www\./, "").slice(0, 80);
  } catch (_) {
    return "";
  }
}

// 'blog' | 'tool' | 'other' — which kind of page a path is.
function pageKind(path) {
  const p = (path || "/").toLowerCase();
  if (p.startsWith("/learn")) return "blog";
  if (p === "/" || p === "/index.html" || p === "") return "tool";
  return "other";
}

// Clean a pathname for use as a counter key.
function normPath(path) {
  let p = String(path || "/").split("?")[0].split("#")[0];
  if (!p.startsWith("/")) p = "/" + p;
  return p.slice(0, 100);
}

// Bucket a visit into a traffic source. UTM (if present) wins over referrer host.
function sourceBucket(host, utm) {
  const src = utm && String(utm.source || "").toLowerCase();
  const med = utm && String(utm.medium || "").toLowerCase();
  if (src || med) {
    if (/cpc|ppc|paid|ads?/.test(med)) return "paid";
    if (/social/.test(med) || SOCIAL_HOSTS.some((h) => src.includes(h.replace(/\.$/, "")))) return "social";
    if (/email|newsletter/.test(med)) return "email";
    if (/organic|search/.test(med) || SEARCH_HOSTS.some((h) => src.includes(h.replace(/\.$/, "")))) return "search";
    return "campaign";
  }
  if (!host) return "direct";
  if (host === OUR_HOST) return "internal";
  if (SEARCH_HOSTS.some((h) => host.startsWith(h) || host.includes(h))) return "search";
  if (SOCIAL_HOSTS.some((h) => host === h || host.startsWith(h) || host.includes(h))) return "social";
  return "referral";
}

// Increment map[key], adding new keys only until MAP_CAP is hit (then drop silently).
function bump(map, key, n = 1) {
  if (!key) return;
  if (map[key] != null) map[key] += n;
  else if (Object.keys(map).length < MAP_CAP) map[key] = n;
}

// Netlify only auto-configures Blobs for git-triggered builds. For CLI/manual
// deploys we pass siteID + token explicitly. Falls back to auto-config (works
// under `netlify dev` / git builds) when no token is set.
async function store() {
  const { getStore } = await import("@netlify/blobs");
  const siteID = process.env.NETLIFY_SITE_ID || "6caf0e35-84b5-41f0-8ddc-900fbabe1d78";
  const token = process.env.NETLIFY_API_TOKEN;
  if (token) return getStore({ name: "analytics", siteID, token });
  return getStore("analytics");
}

function today() {
  // UTC date string YYYY-MM-DD
  return new Date().toISOString().slice(0, 10);
}

async function getDay(s, date) {
  const day = (await s.get(`day:${date}`, { type: "json" })) || {
    date, visits: 0, analyses: 0, devices: {}, alerted: false,
  };
  // Ensure the v2 attribution maps exist (older docs predate them).
  if (!day.sources) day.sources = {};
  if (!day.referrers) day.referrers = {};
  if (!day.pages) day.pages = {};
  return day;
}

function json(status, body) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  };
}

// Fire a spike-alert email via Resend (best-effort; never throws).
async function maybeAlert(day, uniqueCount) {
  try {
    if (day.alerted || uniqueCount < SPIKE_THRESHOLD) return false;
    const key = process.env.RESEND_API_KEY;
    if (!key) return false;
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || "Pickleball Swing Check <onboarding@resend.dev>",
        to: ["rajanlakhani@gmail.com"],
        subject: `📈 Pickleball spike: ${uniqueCount} unique visitors today`,
        text: `Heads up — pickleball.withmagic.ai just passed ${SPIKE_THRESHOLD} unique visitors today (${uniqueCount} so far, ${day.analyses} swings analyzed).\n\nAdmin: https://pickleball.withmagic.ai/admin.html`,
      }),
    });
    return resp.ok;
  } catch (_) {
    return false;
  }
}

module.exports = {
  RATE_LIMIT, SPIKE_THRESHOLD, EXCLUDED_IPS, OUR_HOST,
  clientIp, store, today, getDay, json, maybeAlert,
  refHost, pageKind, normPath, sourceBucket, bump,
};
