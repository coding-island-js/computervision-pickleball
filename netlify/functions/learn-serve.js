// Serves /learn/* (hub, articles, pillars) by rendering from Netlify Blobs.
// Wired live via a netlify.toml rewrite: /learn/* -> /.netlify/functions/learn-serve.
// Test hook (before the rewrite exists): /.netlify/functions/learn-serve?p=/learn/<slug>.html
const C = require("./_content.js");

exports.handler = async (event) => {
  const reqPath = (event.queryStringParameters && event.queryStringParameters.p) || event.path || "/learn/";
  const m = reqPath.match(/^\/learn\/([^\/?]+?)(?:\.html)?\/?$/);
  const slug = m ? m[1] : null;

  let s;
  try { s = await C.store(); } catch (e) { return resp(500, "text/html", "<h1>Content temporarily unavailable</h1>"); }
  const q = await C.getQueue(s);

  if (!slug) return page(C.renderHub(q));

  if (Object.values(C.PILLARS).includes(slug)) {
    const cluster = Object.keys(C.PILLARS).find((k) => C.PILLARS[k] === slug);
    return page(C.renderPillar(cluster, q));
  }

  const topic = C.published(q).find((t) => t.slug === slug);
  if (!topic) return notFound(q);
  const body = await C.getBody(s, slug);
  if (!body) return notFound(q);
  return page(C.renderArticle(topic, body, q));
};

function page(html) {
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // edge-cached 5 min, served stale up to a day while revalidating -> static-fast
      "Netlify-CDN-Cache-Control": "public, s-maxage=300, stale-while-revalidate=86400",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
    body: html,
  };
}
function notFound(q) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Not found — Pickleball Swing Check</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/site.css"></head>
<body><main id="main"><p class="crumb"><a href="/">pickleball swing check</a><span class="sep">/</span>learn</p><h1>Guide not found</h1><p>That guide doesn't exist (yet). Browse the <a href="/learn/">learn hub</a> or <a href="/">check your swing</a>.</p></main></body></html>`;
  return { statusCode: 404, headers: { "Content-Type": "text/html; charset=utf-8" }, body: html };
}
function resp(status, type, body) {
  return { statusCode: status, headers: { "Content-Type": type }, body };
}
