// Serves /sitemap.xml from the live queue (wired via netlify.toml rewrite).
// Test hook: /.netlify/functions/sitemap
const C = require("./_content.js");

exports.handler = async () => {
  let s;
  try { s = await C.store(); } catch (e) { return { statusCode: 500, body: "error" }; }
  const q = await C.getQueue(s);
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Netlify-CDN-Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400",
    },
    body: C.renderSitemap(q),
  };
};
