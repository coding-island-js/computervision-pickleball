// Serves /llms.txt (the emerging "robots.txt for AI" — a curated content map for
// LLM crawlers). Generated live from the queue so it's always current.
const C = require("./_content.js");

exports.handler = async () => {
  let s;
  try { s = await C.store(); } catch (e) { return { statusCode: 500, body: "" }; }
  const q = await C.getQueue(s);
  const pub = q.filter((t) => t.status === "published");

  const lines = [
    "# Pickleball Swing Check",
    "",
    "> Free AI tool: film a 10-second pickleball shadow swing and get the one most important fix, plus a 2-minute drill. No signup, no court, no ball needed.",
    "",
    "## Tool",
    `- [Pickleball Swing Check](${C.BASE}/): record or upload a swing; an AI coach returns one prioritized fix and a drill.`,
    "",
    "## Guides",
    `- [Learn hub](${C.BASE}/learn/): short, answer-first guides to fixing your pickleball swing at home.`,
  ];
  for (const slug of Object.values(C.PILLARS)) {
    lines.push(`- [Forehand guide](${C.BASE}/learn/${slug}.html): pillar covering the common forehand faults and the one fix for each.`);
  }
  for (const t of pub) {
    lines.push(`- [${t.title}](${C.BASE}/learn/${t.slug}.html): ${t.anchor}`);
  }
  lines.push("", "## About", "- Built by Coding Raj (https://codingraj.withmagic.ai). Your clip is deleted right after analysis.");

  return {
    statusCode: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Netlify-CDN-Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" },
    body: lines.join("\n") + "\n",
  };
};
