#!/usr/bin/env node
// AUTO content writer (v2 — new design + AI-search schema + cluster cross-links).
// Picks the next queued topic, asks Gemini for an on-voice body, renders it into
// the LOCKED v2 template (warm surface, terminal headings, Hanken body — matches
// public/learn/*.html), links it to its cluster siblings, inserts it into the
// /learn hub, regenerates the sitemap, and marks it published.
//
//   node scripts/write-article.js            # write the next article (no deploy)
//   node scripts/write-article.js --deploy   # write + deploy to Netlify
//   node scripts/write-article.js --dry      # show what it WOULD write, change nothing
//
// Voice locked: answer-up-top, simple words, no fluff, one drill, one CTA. Prompt
// is SHOT-AGNOSTIC (writes to whatever shot the title names). Schema per page:
// BreadcrumbList + Article (datePublished+dateModified) + HowTo (the fix steps) +
// FAQPage. Styling: /site.css. Template spec: content/learn-template.reference.html.

const fs = require("fs");
const path = require("path");
const { generate: genSitemap } = require("./gen-sitemap.js");

const ROOT = path.join(__dirname, "..");
const PUB = path.join(ROOT, "public");
const LEARN = path.join(PUB, "learn");
const TOPICS = path.join(ROOT, "content", "topics.json");
const BASE = "https://pickleball.withmagic.ai";
const MODEL = "gemini-2.5-flash";

// Cluster -> pillar page slug. Spokes link UP to their pillar when one exists.
const PILLARS = { forehand: "pickleball-forehand" };

const FLAGS = process.argv.slice(2);
const DEPLOY = FLAGS.includes("--deploy");
const DRY = FLAGS.includes("--dry");
const RELINK = FLAGS.includes("--relink"); // refresh cross-links across all articles, no new write

// ---- env (.env then ../.env.master fallback) ----
function loadEnv(p) {
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
loadEnv(path.join(ROOT, ".env"));
loadEnv(path.join(ROOT, "..", ".env.master"));

const today = () => new Date().toISOString().slice(0, 10);
const monthYear = () => new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---- Gemini prompt: shot-agnostic, fills the on-voice body in a fixed shape ----
function prompt(topic) {
  return `You are a top pickleball coach who writes the way you teach: by saying LESS. Simple words. No fluff, no filler, no "in this article", no hype. A busy rec player should get the point fast and feel like a real coach told them one true thing.

Write the body for a short web guide about a single pickleball shot or skill.
The exact shot/skill is whatever the H1 below is about (forehand, backhand, dink,
serve, third shot, volley, footwork, etc.) — write specifically to THAT shot.

Topic (this is the H1, do not rewrite it): "${topic.title}"
Search intent: ${topic.intent}
The core fix to teach (anchor everything to this, in plain words): ${topic.anchor}

Rules:
- Simple, direct, human. Short sentences. No AI-slop phrases ("unlock", "elevate", "in today's fast-paced").
- The "answer" must answer the H1 in the FIRST 2-3 sentences and contain the fix, so an AI search engine can quote it.
- The 2-minute drill should be doable at home or solo where possible (shadow swings, a wall, a mirror). If the shot truly needs a ball or partner, give the simplest low-setup version.
- No medical claims. No links. American spelling.

Respond with ONLY this JSON, no markdown fence:
{
 "metaDescription": "<=155 chars, plain, includes the fix",
 "crumbTail": "2-3 word breadcrumb tail, lowercase, e.g. 'into the net'",
 "answer": "2-3 sentences. Answer the H1 directly and give the fix.",
 "howToTell": ["3 to 4 short signs the reader has this problem"],
 "whyItMatters": "one short paragraph, <=3 sentences, why the fix helps",
 "theFix": [
   {"lead": "1-3 word bold step name", "text": "<=18 words"},
   {"lead": "1-3 word bold step name", "text": "<=18 words"},
   {"lead": "1-3 word bold step name", "text": "<=18 words"}
 ],
 "cue": "one memorable coaching cue, <=10 words",
 "drillIntro": "one line setting up a 2-minute drill",
 "drillSteps": ["3 short drill steps"],
 "faqQ": "the most likely follow-up question, in the reader's words",
 "faqA": "2-3 sentence direct answer"
}`;
}

async function ask(topic) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Missing GEMINI_API_KEY (.env or ../.env.master).");
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt(topic) }] }],
      generationConfig: { temperature: 0.5, responseMimeType: "application/json" },
    }),
  });
  const out = await resp.json();
  if (!resp.ok) throw new Error(out?.error?.message || "Gemini error");
  const text = out?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (_) { const m = text.match(/\{[\s\S]*\}/); parsed = m ? JSON.parse(m[0]) : null; }
  if (!parsed || !parsed.answer) throw new Error("Couldn't parse article JSON.");
  return parsed;
}

// Up to 3 published siblings in the same cluster.
function siblingsFor(topic, topics) {
  return topics
    .filter((t) => t.cluster === topic.cluster && t.status === "published" && t.slug !== topic.slug)
    .slice(0, 3)
    .map((t) => ({ slug: t.slug, title: t.title }));
}

// The "Related fixes" block markup (empty string if no siblings).
function relatedBlock(siblings) {
  if (!siblings || !siblings.length) return "";
  return `    <h2>Related fixes</h2>
    <ul class="related">
${siblings.map((s) => `      <li><a href="/learn/${s.slug}.html">${esc(s.title)}</a></li>`).join("\n")}
    </ul>

`;
}

// Keep each pillar's spoke list in sync with every published article in its
// cluster (ordered by topics.json priority). Regenerates the <!-- AUTO:cluster -->
// region. So a pillar always links ALL its spokes — no orphans. Idempotent.
function syncPillars(topics) {
  let n = 0;
  for (const [cluster, slug] of Object.entries(PILLARS)) {
    const fp = path.join(LEARN, `${slug}.html`);
    if (!fs.existsSync(fp)) continue;
    let html = fs.readFileSync(fp, "utf8");
    const re = new RegExp(`(<!-- AUTO:${cluster} -->)[\\s\\S]*?(<!-- /AUTO:${cluster} -->)`);
    if (!re.test(html)) continue;
    const spokes = topics.filter((t) => t.cluster === cluster && t.status === "published" && t.slug !== slug);
    const cards = spokes.map((t) => `      <li>
        <a href="/learn/${t.slug}.html">${esc(t.title)}</a>
        <div class="tip">${esc(t.anchor)}</div>
      </li>`).join("\n");
    html = html.replace(re, `$1\n${cards}\n      $2`);
    // keep the CollectionPage ItemList schema in sync with the visible list
    const items = spokes.map((t, i) => JSON.stringify({ "@type": "ListItem", position: i + 1, url: `${BASE}/learn/${t.slug}.html`, name: t.title }));
    html = html.replace(/("@type":"ItemList","itemListElement":\[)[\s\S]*?(\]\}\})/, `$1${items.join(",")}$2`);
    fs.writeFileSync(fp, html);
    n++;
  }
  return n;
}

// Refresh the related block in EVERY published article so cross-links are
// bidirectional (older articles gain backlinks from newer siblings). Idempotent.
function relinkAll(topics) {
  let n = 0;
  for (const t of topics.filter((x) => x.status === "published")) {
    const fp = path.join(LEARN, `${t.slug}.html`);
    if (!fs.existsSync(fp)) continue;
    let html = fs.readFileSync(fp, "utf8");
    html = html.replace(/    <h2>Related fixes<\/h2>\n    <ul class="related">[\s\S]*?<\/ul>\n\n/, "");
    const block = relatedBlock(siblingsFor(t, topics));
    if (block) html = html.replace(/(    <h2>Check yours in 10 seconds<\/h2>)/, `${block}$1`);
    fs.writeFileSync(fp, html);
    n++;
  }
  return n;
}

// ---- render to the locked v2 template ----
function renderArticle(topic, a, siblings) {
  const url = `${BASE}/learn/${topic.slug}.html`;
  const li = (x) => `      <li>${esc(x)}</li>`;
  const fixLi = (s) => `      <li><strong>${esc(s.lead)}.</strong> ${esc(s.text)}</li>`;

  const related = relatedBlock(siblings);

  const breadcrumbSchema = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Pickleball Swing Check", item: `${BASE}/` },
      { "@type": "ListItem", position: 2, name: "Learn", item: `${BASE}/learn/` },
      { "@type": "ListItem", position: 3, name: a.crumbTail, item: url },
    ],
  };
  const articleSchema = {
    "@context": "https://schema.org", "@type": "Article",
    headline: topic.title,
    author: { "@type": "Person", name: "Coding Raj", url: "https://codingraj.withmagic.ai" },
    publisher: { "@type": "Organization", name: "Pickleball Swing Check", url: `${BASE}/` },
    description: a.metaDescription, url,
    datePublished: topic.published || today(), dateModified: today(),
  };
  const howToSchema = {
    "@context": "https://schema.org", "@type": "HowTo",
    name: topic.title, description: a.metaDescription, totalTime: "PT2M",
    step: a.theFix.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.lead, text: s.text })),
  };
  const faqSchema = {
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: [{ "@type": "Question", name: a.faqQ, acceptedAnswer: { "@type": "Answer", text: a.faqA } }],
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(topic.title)}</title>
  <meta name="description" content="${esc(a.metaDescription)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${esc(topic.title)}" />
  <meta property="og:description" content="${esc(a.metaDescription)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${BASE}/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:image" content="${BASE}/og.png" />
  <meta name="theme-color" content="#faf9f7" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="../site.css" />
</head>
<body>
  <a class="skip" href="#main">skip to content</a>
  <main id="main">
    <p class="crumb"><a href="/">pickleball swing check</a><span class="sep">/</span><a href="/learn/">learn</a><span class="sep">/</span>${esc(a.crumbTail)}</p>
    <h1>${esc(topic.title)}</h1>
    <p class="updated">Updated <b>${esc(monthYear())}</b> · 2-minute read</p>

    <div class="answer">
      <p>${esc(a.answer)}</p>
    </div>

    <h2>How to tell</h2>
    <ul>
${a.howToTell.map(li).join("\n")}
    </ul>

    <h2>Why it matters</h2>
    <p>${esc(a.whyItMatters)}</p>

    <h2>The fix</h2>
    <ol>
${a.theFix.map(fixLi).join("\n")}
    </ol>
    <p class="cue-line">One cue makes it click: <em>${esc(a.cue)}</em></p>

    <h2>2-minute drill</h2>
    <p>${esc(a.drillIntro)}</p>
    <ul>
${a.drillSteps.map(li).join("\n")}
    </ul>

${related}    <h2>Check yours in 10 seconds</h2>
    <p>Not sure if it's you? Film a 10-second shadow swing and the free <a href="/">Pickleball Swing Check</a> will tell you — it gives you one thing to work on.</p>
    <p><a class="cta-tool" href="/">Check my swing →</a></p>

    <hr />
    <p class="soon">${PILLARS[topic.cluster] ? `<a href="/learn/${PILLARS[topic.cluster]}.html">the full ${topic.cluster} guide</a> · ` : ""}<a href="/learn/">← more guides</a></p>
    <footer>
      © Coding Raj · <a href="https://codingraj.withmagic.ai" target="_blank" rel="noopener noreferrer">codingraj.withmagic.ai</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a>
    </footer>
  </main>

  <script type="application/ld+json">
  ${JSON.stringify(breadcrumbSchema)}
  </script>
  <script type="application/ld+json">
  ${JSON.stringify(articleSchema)}
  </script>
  <script type="application/ld+json">
  ${JSON.stringify(howToSchema)}
  </script>
  <script type="application/ld+json">
  ${JSON.stringify(faqSchema)}
  </script>
</body>
</html>
`;
}

// ---- insert a card into the /learn hub (v2 markup) ----
function addToHub(topic, a) {
  const hubPath = path.join(LEARN, "index.html");
  let html = fs.readFileSync(hubPath, "utf8");
  if (html.includes(`/learn/${topic.slug}.html`)) return; // already linked
  const card = `      <li>
        <a href="/learn/${topic.slug}.html">${esc(topic.title)}</a>
        <div class="tip">${esc(a.metaDescription)}</div>
      </li>
`;
  // insert into the "By problem" list (not the featured "Start here" pillar list)
  html = html.replace(/(<ul class="articles" data-list="problems">\s*\n)/, `$1${card}`);
  fs.writeFileSync(hubPath, html);
}

async function deploy() {
  const { execSync } = require("child_process");
  const run = "C:/Users/raj/AppData/Roaming/npm/node_modules/netlify-cli/bin/run.js";
  const site = "6caf0e35-84b5-41f0-8ddc-900fbabe1d78";
  const env = { ...process.env, NETLIFY_AUTH_TOKEN: process.env.NETLIFY_AUTH_TOKEN };
  execSync(`node "${run}" deploy --prod --dir=public --functions=netlify/functions --site ${site}`,
    { cwd: ROOT, env, stdio: "inherit" });
}

(async () => {
  const data = JSON.parse(fs.readFileSync(TOPICS, "utf8"));

  // --relink: refresh bidirectional cross-links across all articles, no new write
  if (RELINK) {
    const n = relinkAll(data.topics);
    const p = syncPillars(data.topics);
    genSitemap();
    console.log(`✓ Relinked ${n} articles + synced ${p} pillar(s).`);
    if (DEPLOY) { console.log("Deploying..."); await deploy(); console.log("✓ Deployed."); }
    return;
  }

  const topic = data.topics.find((t) => t.status === "queued");
  if (!topic) { console.log("Queue empty — no queued topics left. Add more to content/topics.json."); return; }

  console.log(`Writing: ${topic.slug} — "${topic.title}" [${topic.cluster}]`);
  const a = await ask(topic);
  const siblings = siblingsFor(topic, data.topics);
  const html = renderArticle(topic, a, siblings);

  if (DRY) {
    console.log("\n--- DRY RUN, nothing written ---");
    console.log(`siblings linked: ${siblings.map((s) => s.slug).join(", ") || "(none yet)"}\n`);
    console.log(html.slice(0, 1400) + "\n...[truncated]");
    return;
  }

  fs.writeFileSync(path.join(LEARN, `${topic.slug}.html`), html);
  addToHub(topic, a);
  topic.status = "published";
  topic.published = today();
  fs.writeFileSync(TOPICS, JSON.stringify(data, null, 2) + "\n");
  // bidirectional: refresh related blocks so existing siblings backlink the new one
  const relinked = relinkAll(data.topics);
  const pillared = syncPillars(data.topics); // keep the cluster pillar's spoke list complete
  genSitemap();
  console.log(`✓ Wrote public/learn/${topic.slug}.html, relinked ${relinked} + synced ${pillared} pillar(s), updated hub + sitemap.`);

  if (DEPLOY) { console.log("Deploying..."); await deploy(); console.log("✓ Deployed."); }
  else console.log("Skipped deploy (pass --deploy to publish live).");
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
