// Scheduled auto-publisher. Netlify cron Mon + Thu 16:00 UTC (9am PT).
// Picks the next queued topic, asks Gemini for an on-voice body, writes it to
// Blobs, marks it published in the queue, and emails Raj the link. The serve
// function renders it live — no deploy needed. Cross-links + pillars update
// automatically because they're computed from the queue at render time.
const { schedule } = require("@netlify/functions");
const C = require("./_content.js");

const MODEL = "gemini-2.5-flash";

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
  if (!key) throw new Error("Missing GEMINI_API_KEY");
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt(topic) }] }], generationConfig: { temperature: 0.5, responseMimeType: "application/json" } }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(out?.error?.message || "Gemini error");
  const text = out?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  let a; try { a = JSON.parse(text); } catch (_) { const m = text.match(/\{[\s\S]*\}/); a = m ? JSON.parse(m[0]) : null; }
  if (!a || !a.answer || !Array.isArray(a.theFix)) throw new Error("Bad article JSON");
  return a;
}

// Self-review: a 2nd pass that polishes the draft against the quality rules and
// flags anything a human should double-check. Lenient — keeps good content.
async function review(topic, draft) {
  const key = process.env.GEMINI_API_KEY;
  const p = `You are a strict editor for short pickleball coaching guides. Here is a DRAFT body (JSON) for the guide "${topic.title}". Return a POLISHED version that fixes any problems, and flag anything a human should double-check.

Enforce: simple plain words; the "answer" answers the title in the first 2-3 sentences AND states the fix; NO AI-slop ("unlock","elevate","in today's fast-paced","dive in","game-changer"); no fluff or filler; factually sound pickleball advice; on-voice (a coach who says LESS); tight field lengths. If a field is already good, KEEP it — do not over-edit or change correct content.

DRAFT:
${JSON.stringify(draft)}

Respond with ONLY JSON, same shape as DRAFT wrapped as: {"body": { ... }, "flags": ["short concern for a human", ...]}  (flags = [] if all good).`;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: p }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(out?.error?.message || "review error");
  const text = out?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  let parsed; try { parsed = JSON.parse(text); } catch (_) { const m = text.match(/\{[\s\S]*\}/); parsed = m ? JSON.parse(m[0]) : null; }
  return parsed;
}

async function notify(topic, flags) {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key) return;
    const flagText = (flags && flags.length)
      ? `\n\n⚠ Self-review flagged (worth a look):\n- ${flags.join("\n- ")}`
      : `\n\n✓ Self-review: no issues flagged.`;
    await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || "Pickleball Swing Check <onboarding@resend.dev>",
        to: ["rajanlakhani@gmail.com"],
        subject: `📝 New guide published: ${topic.title}`,
        text: `Auto-published to /learn:\n${C.BASE}/learn/${topic.slug}.html${flagText}\n\nVeto or edit any time — just tell Claude "unpublish ${topic.slug}".`,
      }),
    });
  } catch (_) {}
}

const handler = async () => {
  let s;
  try { s = await C.store(); } catch (e) { console.log("Blobs unavailable:", e.message); return { statusCode: 500 }; }
  const q = await C.getQueue(s);
  const topic = q.find((t) => t.status === "queued");
  if (!topic) { console.log("PUBLISH: queue empty"); return { statusCode: 200, body: "queue empty" }; }

  let a;
  try { a = await ask(topic); } catch (e) { console.log("PUBLISH gemini fail:", e.message); return { statusCode: 502, body: e.message }; }

  await C.setBody(s, topic.slug, a);
  topic.status = "published";
  topic.published = C.today();
  await C.setQueue(s, q);
  await notify(topic);
  console.log(`PUBLISH ok: ${topic.slug}`);
  return { statusCode: 200, body: `published ${topic.slug}` };
};

exports.handler = schedule("0 16 * * 1,4", handler);
exports.runPublish = handler; // for manual trigger (scripts/publish-next-blob.js)
