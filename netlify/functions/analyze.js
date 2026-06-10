// Receives base64 JPEG frames of a pickleball forehand shadow swing,
// asks Claude Vision for the single most important form fix, returns JSON.

const MODEL = "claude-sonnet-4-6";

const PROMPT = `You are an encouraging, expert pickleball coach.
The images are evenly-spaced frames from a 5-10 second video of a player doing a FOREHAND shadow swing at home (no ball, no court). Read them in order as one motion: ready position -> backswing -> contact zone -> follow-through.

Pick the SINGLE most important form correction — the one fix that would help most. Do not list several. Be specific to what you actually see (e.g. paddle face angle, wrist stability, shoulder rotation, weight transfer, contact point out front, low-to-high path, follow-through).

If the frames clearly do NOT show a pickleball/tennis-style forehand swing, set "fix" to a short friendly note that you couldn't see a clear swing, and leave why and drill as empty strings.

Respond with ONLY a JSON object, no markdown fences, in exactly this shape:
{"fix": "one clear sentence — the correction", "why": "one sentence on why it matters", "drill": "one short at-home drill to fix it"}`;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(500, { error: "Server missing ANTHROPIC_API_KEY." });

  let frames;
  try {
    ({ frames } = JSON.parse(event.body || "{}"));
  } catch (_) {
    return json(400, { error: "Bad request." });
  }
  if (!Array.isArray(frames) || frames.length === 0) {
    return json(400, { error: "No frames received." });
  }

  const content = [{ type: "text", text: PROMPT }];
  for (const b64 of frames.slice(0, 10)) {
    content.push({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: b64 },
    });
  }

  try {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 400,
        temperature: 0.4,
        messages: [{ role: "user", content }],
      }),
    });

    const out = await resp.json();
    if (!resp.ok) {
      return json(502, { error: out?.error?.message || "Vision model error." });
    }

    const text = out?.content?.[0]?.text || "";
    const parsed = safeParse(text);
    if (!parsed) return json(502, { error: "Couldn't read the analysis. Try again." });

    return json(200, {
      fix: parsed.fix || "",
      why: parsed.why || "",
      drill: parsed.drill || "",
    });
  } catch (err) {
    return json(500, { error: "Analysis failed: " + (err.message || "unknown") });
  }
};

function safeParse(text) {
  try { return JSON.parse(text); } catch (_) {}
  const m = text.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
  return null;
}

function json(status, body) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
