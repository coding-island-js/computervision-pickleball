#!/usr/bin/env node
// Regenerate public/sitemap.xml by scanning the indexable pages.
// Standalone (`node scripts/gen-sitemap.js`) and also called by write-article.js.

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUB = path.join(ROOT, "public");
const BASE = "https://pickleball.withmagic.ai";

// Pages we don't want in search (mirrors robots.txt).
const EXCLUDE = new Set(["admin.html", "og.html", "apple-icon.html", "compare.html", "loaders.html"]);

function lastmod(file) {
  try { return fs.statSync(file).mtime.toISOString().slice(0, 10); }
  catch (_) { return new Date().toISOString().slice(0, 10); }
}

function buildUrls() {
  const urls = [];
  // Home + learn hub (priority pages)
  urls.push({ loc: `${BASE}/`, lastmod: lastmod(path.join(PUB, "index.html")), priority: "1.0", changefreq: "weekly" });
  urls.push({ loc: `${BASE}/learn/`, lastmod: lastmod(path.join(PUB, "learn", "index.html")), priority: "0.8", changefreq: "weekly" });

  // Articles
  const learnDir = path.join(PUB, "learn");
  for (const f of fs.readdirSync(learnDir)) {
    if (f.endsWith(".html") && f !== "index.html") {
      urls.push({ loc: `${BASE}/learn/${f}`, lastmod: lastmod(path.join(learnDir, f)), priority: "0.7", changefreq: "monthly" });
    }
  }

  // Legal
  for (const f of ["privacy.html", "terms.html"]) {
    if (fs.existsSync(path.join(PUB, f))) {
      urls.push({ loc: `${BASE}/${f}`, lastmod: lastmod(path.join(PUB, f)), priority: "0.3", changefreq: "yearly" });
    }
  }
  return urls.filter((u) => !EXCLUDE.has(u.loc.replace(`${BASE}/`, "")));
}

function render(urls) {
  const body = urls.map((u) =>
    `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function generate() {
  const xml = render(buildUrls());
  fs.writeFileSync(path.join(PUB, "sitemap.xml"), xml);
  return xml;
}

if (require.main === module) {
  generate();
  console.log("sitemap.xml regenerated.");
}

module.exports = { generate };
