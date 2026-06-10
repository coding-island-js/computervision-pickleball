// FRAMES engine: takes base64 JPEG frames, sends them to Gemini 2.5 Flash,
// returns the one form fix. Cheap + works behind any 6MB upload limit.

const MODEL = "gemini-2.5-flash";
const API = "https://generativelanguage.googleapis.com";

const PROMPT = `You are a top pickleball coach who teaches by saying LESS. Short, punchy cues. No lectures, no filler, no padding.

The images are evenly-spaced frames of a FOREHAND shadow swing (no ball/court). Read them in order as one motion: ready -> backswing -> contact -> follow-through.

Give the ONE most important fix. Be specific to what you actually see. Keep every field tight — a busy player should get it in 5 seconds.

Respond with ONLY this JSON:
{
 "focus": "1-2 words naming the area, e.g. 'Shoulder turn'",
 "cue": "a memorable 2-5 word cue, e.g. 'Turn, dont reach'",
 "fix": "<=12 words: the correction",
 "why": "<=14 words: plain why it matters",
 "drill": "<=22 words: one at-home drill"
}
If no clear swing: focus '', cue 'No clear swing', fix a short friendly note, why '', drill ''.`;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return json(500, { error: "Server missing GEMINI_API_KEY." });

  let frames;
  try { ({ frames } = JSON.parse(event.body || "{}")); }
  catch (_) { return json(400, { error: "Bad request." }); }
  if (!Array.isArray(frames) || frames.length === 0) return json(400, { error: "No frames received." });

  const parts = [{ text: PROMPT }];
  for (const b64 of frames.slice(0, 16)) {
    parts.push({ inline_data: { mime_type: "image/jpeg", data: b64 } });
  }

  try {
    const resp = await fetch(`${API}/v1beta/models/${MODEL}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.4, responseMimeType: "application/json" },
      }),
    });
    const out = await resp.json();
    if (!resp.ok) return json(502, { error: out?.error?.message || "Gemini error." });
    const text = out?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = safeParse(text);
    if (!parsed) return json(502, { error: "Couldn't read the analysis." });
    return json(200, { engine: "frames", focus: parsed.focus || "", cue: parsed.cue || "", fix: parsed.fix || "", why: parsed.why || "", drill: parsed.drill || "" });
  } catch (err) {
    return json(500, { error: "Frames analysis failed: " + (err.message || "unknown") });
  }
};

function safeParse(t) {
  try { return JSON.parse(t); } catch (_) {}
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}
function json(status, body) {
  return { statusCode: status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
