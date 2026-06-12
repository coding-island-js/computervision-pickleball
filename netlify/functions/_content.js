// Shared content layer for the dynamic /learn system.
// Source of truth = Netlify Blobs (store "content"):
//   queue        -> JSON array of topic objects {slug,cluster,fit,title,intent,anchor,status,published}
//   body:<slug>  -> JSON of the Gemini article body {metaDescription,crumbTail,answer,howToTell[],
//                   whyItMatters,theFix[{lead,text}],cue,drillIntro,drillSteps[],faqQ,faqA}
// Cross-links and pillar spoke-lists are computed LIVE from the queue on every
// render, so they're always complete + bidirectional with zero upkeep.

const BASE = "https://pickleball.withmagic.ai";
const PILLARS = { forehand: "pickleball-forehand" };

// Bespoke pillar copy (the spoke list is injected live from the queue).
const PILLAR_META = {
  forehand: {
    slug: "pickleball-forehand",
    title: "How to fix your pickleball forehand at home (faults + fixes)",
    h1: "How to fix your pickleball forehand at home",
    crumbTail: "forehand",
    metaDescription: "The most common pickleball forehand mistakes and the one fix for each — body rotation, contact point, and net clearance. Free guides plus a 10-second AI swing check.",
    ogDescription: "The most common forehand mistakes and the one fix for each — turn your body, contact out front, swing low-to-high.",
    answer: "Most forehand problems come from the same root: swinging with your arm instead of turning your body. Fix your rotation, your contact point, and your swing path, and your forehand gets more power, more consistency, and less strain. Below is the one fix for each common fault, plus a way to check your own swing in 10 seconds.",
    fundamentals: [
      { lead: "Turn, don't arm it", text: "Power starts from your legs and hips, not your elbow." },
      { lead: "Contact out front", text: "Meet the ball ahead of your body for control and pace." },
      { lead: "Low to high", text: "Swing up through the ball so it clears the net with margin." },
      { lead: "Finish high", text: "End with the paddle up near your opposite shoulder, chest to target." },
    ],
    faq: [
      { q: "What's the most common pickleball forehand mistake?", a: "Swinging with just your arm instead of turning your body. It saps power and is hard to repeat. Turning your shoulders and hips first fixes most forehand problems at once." },
      { q: "Can I practice my pickleball forehand at home without a court?", a: "Yes. Shadow swings, a mirror, and a wall build a reliable forehand with no ball, court, or partner. Two focused minutes a day beats one long weekend session." },
    ],
  },
};

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const monthYear = () => new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
const today = () => new Date().toISOString().slice(0, 10);

// ---- Blobs ----
async function store() {
  const { getStore } = await import("@netlify/blobs");
  const siteID = process.env.NETLIFY_SITE_ID || "6caf0e35-84b5-41f0-8ddc-900fbabe1d78";
  const token = process.env.NETLIFY_API_TOKEN;
  if (token) return getStore({ name: "content", siteID, token });
  return getStore("content");
}
async function getQueue(s) { return (await s.get("queue", { type: "json" })) || []; }
async function setQueue(s, q) { await s.setJSON("queue", q); }
async function getBody(s, slug) { return await s.get(`body:${slug}`, { type: "json" }); }
async function setBody(s, slug, a) { await s.setJSON(`body:${slug}`, a); }

// ---- helpers over the queue ----
const published = (q) => q.filter((t) => t.status === "published");
function siblingsFor(topic, q) {
  return published(q)
    .filter((t) => t.cluster === topic.cluster && t.slug !== topic.slug)
    .slice(0, 3)
    .map((t) => ({ slug: t.slug, title: t.title }));
}
const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />`;
const head = (title, desc, url, ogType, ogDesc) => `<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="${ogType}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(ogDesc || desc)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${BASE}/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:image" content="${BASE}/og.png" />
  <meta name="theme-color" content="#faf9f7" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  ${fonts}
  <link rel="stylesheet" href="/site.css" />
</head>`;
const footer = `    <footer>
      © Coding Raj · <a href="https://codingraj.withmagic.ai" target="_blank" rel="noopener noreferrer">codingraj.withmagic.ai</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a>
    </footer>
    <script>
    // Privacy-light blog view tracking. Shares the tool's random device id (no PII),
    // honors the owner ?notrack flag, and never blocks the page.
    (function () {
      try {
        var q = new URLSearchParams(location.search);
        if (q.get("owner") === "r4j-2026") localStorage.setItem("psc_notrack", "1");
        else if (q.get("owner") === "off") localStorage.removeItem("psc_notrack");
        if (localStorage.getItem("psc_notrack")) return;
        var id = localStorage.getItem("psc_device");
        if (!id) {
          id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
             : "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
          localStorage.setItem("psc_device", id);
        }
        var utm = {};
        if (q.get("utm_source")) utm.source = q.get("utm_source").slice(0, 60);
        if (q.get("utm_medium")) utm.medium = q.get("utm_medium").slice(0, 60);
        fetch("/.netlify/functions/track", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            event: "visit", deviceId: id, ref: document.referrer || "",
            path: location.pathname, utm: Object.keys(utm).length ? utm : undefined
          }),
        }).catch(function () {});
      } catch (e) {}
    })();
    </script>`;
const ld = (obj) => `  <script type="application/ld+json">\n  ${JSON.stringify(obj)}\n  </script>`;

// ---- render: article ----
function renderArticle(topic, a, q) {
  const url = `${BASE}/learn/${topic.slug}.html`;
  const li = (x) => `      <li>${esc(x)}</li>`;
  const fixLi = (s) => `      <li><strong>${esc(s.lead)}.</strong> ${esc(s.text)}</li>`;
  const siblings = siblingsFor(topic, q);
  const related = siblings.length ? `    <h2>Related fixes</h2>
    <ul class="related">
${siblings.map((s) => `      <li><a href="/learn/${s.slug}.html">${esc(s.title)}</a></li>`).join("\n")}
    </ul>

` : "";
  const pillar = PILLARS[topic.cluster];
  const breadcrumb = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Pickleball Swing Check", item: `${BASE}/` },
    { "@type": "ListItem", position: 2, name: "Learn", item: `${BASE}/learn/` },
    { "@type": "ListItem", position: 3, name: a.crumbTail, item: url } ] };
  const article = { "@context": "https://schema.org", "@type": "Article", headline: topic.title,
    author: { "@type": "Person", name: "Coding Raj", url: "https://codingraj.withmagic.ai" },
    publisher: { "@type": "Organization", name: "Pickleball Swing Check", url: `${BASE}/` },
    description: a.metaDescription, url, datePublished: topic.published || today(), dateModified: today() };
  const howto = { "@context": "https://schema.org", "@type": "HowTo", name: topic.title, description: a.metaDescription, totalTime: "PT2M",
    step: a.theFix.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.lead, text: s.text })) };
  const faq = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: a.faqQ, acceptedAnswer: { "@type": "Answer", text: a.faqA } }] };
  return `<!DOCTYPE html>
<html lang="en">
${head(topic.title, a.metaDescription, url, "article")}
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
    <p class="soon">${pillar ? `<a href="/learn/${pillar}.html">the full ${topic.cluster} guide</a> · ` : ""}<a href="/learn/">← more guides</a></p>
${footer}
  </main>

${ld(breadcrumb)}
${ld(article)}
${ld(howto)}
${ld(faq)}
</body>
</html>
`;
}

// ---- render: pillar ----
function renderPillar(cluster, q) {
  const m = PILLAR_META[cluster];
  const url = `${BASE}/learn/${m.slug}.html`;
  const spokes = published(q).filter((t) => t.cluster === cluster && t.slug !== m.slug);
  const cards = spokes.map((t) => `      <li>
        <a href="/learn/${t.slug}.html">${esc(t.title)}</a>
        <div class="tip">${esc(t.anchor)}</div>
      </li>`).join("\n");
  const breadcrumb = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Pickleball Swing Check", item: `${BASE}/` },
    { "@type": "ListItem", position: 2, name: "Learn", item: `${BASE}/learn/` },
    { "@type": "ListItem", position: 3, name: "Forehand", item: url } ] };
  const collection = { "@context": "https://schema.org", "@type": "CollectionPage", name: m.h1, url, description: m.metaDescription,
    mainEntity: { "@type": "ItemList", itemListElement: spokes.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${BASE}/learn/${t.slug}.html`, name: t.title })) } };
  const faq = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: m.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
  return `<!DOCTYPE html>
<html lang="en">
${head(m.title, m.metaDescription, url, "article", m.ogDescription)}
<body>
  <a class="skip" href="#main">skip to content</a>
  <main id="main">
    <p class="crumb"><a href="/">pickleball swing check</a><span class="sep">/</span><a href="/learn/">learn</a><span class="sep">/</span>${esc(m.crumbTail)}</p>
    <h1>${esc(m.h1)}</h1>
    <p class="updated">Updated <b>${esc(monthYear())}</b> · the ${esc(cluster)} guide</p>

    <div class="answer">
      <p>${esc(m.answer)}</p>
    </div>

    <h2>Every ${esc(cluster)} fix</h2>
    <p>Each guide answers one question and gives you a 2-minute drill. They're ordered by how common the problem is, so start at the top:</p>
    <ul class="articles">
${cards}
    </ul>

    <h2>The ${m.fundamentals.length} ${esc(cluster)} fundamentals</h2>
    <ol>
${m.fundamentals.map((f) => `      <li><strong>${esc(f.lead)}.</strong> ${esc(f.text)}</li>`).join("\n")}
    </ol>

    <h2>Check your ${esc(cluster)} in 10 seconds</h2>
    <p>Not sure which one is you? Film a 10-second shadow swing and the free <a href="/">Pickleball Swing Check</a> watches your whole motion and gives you the single thing to work on.</p>
    <p><a class="cta-tool" href="/">Check my ${esc(cluster)} →</a></p>

    <h2>Questions</h2>
${m.faq.map((f) => `    <p><strong>${esc(f.q)}</strong><br />${esc(f.a)}</p>`).join("\n")}

    <hr />
    <p class="soon"><a href="/learn/">← all guides</a></p>
${footer}
  </main>

${ld(breadcrumb)}
${ld(collection)}
${ld(faq)}
</body>
</html>
`;
}

// ---- render: hub ----
function renderHub(q) {
  const url = `${BASE}/learn/`;
  const pubs = published(q).filter((t) => !Object.values(PILLARS).includes(t.slug));
  // newest first by published date
  const byProblem = [...pubs].sort((a, b) => String(b.published).localeCompare(String(a.published)));
  const pillarCards = Object.entries(PILLARS).map(([cluster, slug]) => {
    const m = PILLAR_META[cluster];
    return `      <li>
        <a href="/learn/${slug}.html">${esc(m.h1)}</a>
        <div class="tip">The full ${esc(cluster)} guide — the common faults, the one fix for each, and the fundamentals.</div>
      </li>`;
  }).join("\n");
  const problemCards = byProblem.map((t) => {
    const a = t._meta || "";
    return `      <li>
        <a href="/learn/${t.slug}.html">${esc(t.title)}</a>
        <div class="tip">${esc(t.anchor)}</div>
      </li>`;
  }).join("\n");
  const breadcrumb = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Pickleball Swing Check", item: `${BASE}/` },
    { "@type": "ListItem", position: 2, name: "Learn", item: url } ] };
  const collection = { "@context": "https://schema.org", "@type": "CollectionPage", name: "Learn — Pickleball swing fixes & drills", url, description: "Short, honest guides to fixing your pickleball swing at home.",
    mainEntity: { "@type": "ItemList", itemListElement: byProblem.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${BASE}/learn/${t.slug}.html`, name: t.title })) } };
  return `<!DOCTYPE html>
<html lang="en">
${head("Learn — Pickleball swing fixes & drills", "Short, honest guides to fixing your pickleball swing at home — body rotation, contact point, follow-through, and solo drills. No fluff.", url, "website")}
<body>
  <a class="skip" href="#main">skip to content</a>
  <main id="main">
    <p class="crumb"><a href="/">pickleball swing check</a><span class="sep">/</span>learn</p>
    <h1>Learn</h1>
    <p>Short, honest guides to fixing your pickleball swing at home — no fluff, no 2,000-word intros. Each one answers a single question and gives you a drill.</p>

    <hr />
    <p class="soon" style="margin-bottom:14px;">Start here</p>
    <ul class="articles">
${pillarCards}
    </ul>
    <p class="soon" style="margin:22px 0 14px;">By problem</p>
    <ul class="articles">
${problemCards}
    </ul>

    <hr />
    <p><a class="cta-tool" href="/">Check your swing →</a></p>

${footer}
  </main>

${ld(breadcrumb)}
${ld(collection)}
</body>
</html>
`;
}

// ---- render: sitemap ----
function renderSitemap(q) {
  const u = (loc, lastmod, freq, pri) => `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${freq}</changefreq>\n    <priority>${pri}</priority>\n  </url>`;
  const t = today();
  const urls = [
    u(`${BASE}/`, t, "weekly", "1.0"),
    u(`${BASE}/learn/`, t, "weekly", "0.8"),
  ];
  for (const slug of Object.values(PILLARS)) urls.push(u(`${BASE}/learn/${slug}.html`, t, "monthly", "0.7"));
  for (const a of published(q)) urls.push(u(`${BASE}/learn/${a.slug}.html`, a.published || t, "monthly", "0.6"));
  urls.push(u(`${BASE}/privacy.html`, t, "yearly", "0.3"));
  urls.push(u(`${BASE}/terms.html`, t, "yearly", "0.3"));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

module.exports = {
  BASE, PILLARS, PILLAR_META, esc, today,
  store, getQueue, setQueue, getBody, setBody,
  published, siblingsFor, renderArticle, renderPillar, renderHub, renderSitemap,
};
