#!/usr/bin/env node
// One-time migration: load the queue (topics.json) + the 4 already-published
// articles into Netlify Blobs (parsing each article's body back out of its
// rendered HTML so content is preserved exactly). After this, Blobs is the
// source of truth and the dynamic serve function renders from it.
//   node scripts/seed-blobs.js
const fs = require("fs");
const path = require("path");

function loadEnv(p) {
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
loadEnv(path.join(__dirname, "..", ".env"));
loadEnv(path.join(__dirname, "..", "..", ".env.master"));
if (!process.env.NETLIFY_API_TOKEN && process.env.NETLIFY_AUTH_TOKEN) {
  process.env.NETLIFY_API_TOKEN = process.env.NETLIFY_AUTH_TOKEN;
}

const C = require("../netlify/functions/_content.js");
const LEARN = path.join(__dirname, "..", "public", "learn");
// body fields are PLAIN text (the renderer escapes them) — strip any inline HTML,
// decode entities, collapse whitespace.
const clean = (s) => String(s).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

function parseArticle(html) {
  const one = (re) => { const m = html.match(re); return m ? clean(m[1]) : ""; };
  const list = (block) => [...(block || "").matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => clean(x[1]));

  const metaDescription = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  const crumbTail = one(/<span class="sep">\/<\/span>([^<]+)<\/p>/);
  const answer = one(/<div class="answer">\s*<p>([\s\S]*?)<\/p>/);
  const howToTell = list((html.match(/<h2>How to tell<\/h2>\s*<ul>([\s\S]*?)<\/ul>/) || [])[1]);
  const whyItMatters = one(/<h2>Why it matters<\/h2>\s*<p>([\s\S]*?)<\/p>/);
  const fixBlock = (html.match(/<h2>The fix<\/h2>\s*<ol>([\s\S]*?)<\/ol>/) || [])[1] || "";
  const theFix = [...fixBlock.matchAll(/<li><strong>([\s\S]*?)\.<\/strong>\s*([\s\S]*?)<\/li>/g)].map((x) => ({ lead: clean(x[1]), text: clean(x[2]) }));
  const cue = one(/<p class="cue-line">One cue makes it click: <em>([\s\S]*?)<\/em>/);
  const drillIntro = one(/<h2>2-minute drill<\/h2>\s*<p>([\s\S]*?)<\/p>/);
  const drillSteps = list((html.match(/<h2>2-minute drill<\/h2>\s*<p>[\s\S]*?<\/p>\s*<ul>([\s\S]*?)<\/ul>/) || [])[1]);

  let faqQ = "", faqA = "";
  const faqJson = (html.match(/(\{"@context":"https:\/\/schema\.org","@type":"FAQPage","mainEntity":\[[\s\S]*?\]\})\s*<\/script>/) || [])[1];
  if (faqJson) { try { const f = JSON.parse(faqJson); faqQ = f.mainEntity[0].name; faqA = f.mainEntity[0].acceptedAnswer.text; } catch (_) {} }

  return { metaDescription, crumbTail, answer, howToTell, whyItMatters, theFix, cue, drillIntro, drillSteps, faqQ, faqA };
}

function validate(slug, a) {
  const problems = [];
  if (!a.answer) problems.push("answer");
  if (!a.howToTell.length) problems.push("howToTell");
  if (a.theFix.length < 1) problems.push("theFix");
  if (!a.cue) problems.push("cue");
  if (!a.drillSteps.length) problems.push("drillSteps");
  if (!a.faqQ || !a.faqA) problems.push("faq");
  return problems;
}

(async () => {
  const s = await C.store();
  const topics = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "content", "topics.json"), "utf8")).topics;
  await C.setQueue(s, topics);
  console.log(`✓ queue stored: ${topics.length} topics (${topics.filter((t) => t.status === "published").length} published)`);

  for (const t of topics.filter((x) => x.status === "published")) {
    const fp = path.join(LEARN, `${t.slug}.html`);
    if (!fs.existsSync(fp)) { console.log(`  ✗ MISSING html: ${t.slug}`); continue; }
    const a = parseArticle(fs.readFileSync(fp, "utf8"));
    const problems = validate(t.slug, a);
    if (problems.length) { console.log(`  ✗ ${t.slug} — incomplete parse: ${problems.join(", ")}`); continue; }
    await C.setBody(s, t.slug, a);
    console.log(`  ✓ ${t.slug} — fix steps:${a.theFix.length} howToTell:${a.howToTell.length} drill:${a.drillSteps.length}`);
  }
  console.log("seed done.");
})().catch((e) => { console.error("SEED FAILED:", e.message); process.exit(1); });
