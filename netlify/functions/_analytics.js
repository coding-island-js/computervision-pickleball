// Shared analytics helpers (Netlify Blobs). Low-traffic MVP: read-modify-write
// on a single daily doc. Not strictly atomic, but fine at launch volumes.

const RATE_LIMIT = 15; // analyses per device per day
const SPIKE_THRESHOLD = 50; // unique devices/day that triggers an email alert
const EXCLUDED_IPS = new Set(["47.144.157.38"]); // Raj's own visits (backup to the ?notrack device flag)

function clientIp(event) {
  const h = event.headers || {};
  return (h["x-nf-client-connection-ip"] || (h["x-forwarded-for"] || "").split(",")[0] || "").trim();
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
  return (await s.get(`day:${date}`, { type: "json" })) || {
    date, visits: 0, analyses: 0, devices: {}, alerted: false,
  };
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

module.exports = { RATE_LIMIT, SPIKE_THRESHOLD, EXCLUDED_IPS, clientIp, store, today, getDay, json, maybeAlert };
