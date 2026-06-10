// TRUE VIDEO engine: uploads the actual clip to the Gemini Files API, waits for
// it to be processed, then asks Gemini 2.5 Flash to watch the motion and return
// the one form fix. Portable: runs locally (dev-server) or on Railway/any server.
// NOT for Netlify Functions (6MB body limit) — that's what R2 presign is for.

const { S3Client, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");

const MODEL = "gemini-2.5-flash";
const API = "https://generativelanguage.googleapis.com";
const R2_BUCKET = process.env.R2_BUCKET || "withmagic";

function r2() {
  return new S3Client({
    region: "auto",
    endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
  });
}

const PROMPT = `You are a top pickleball coach who teaches by saying LESS. Short, punchy cues. No lectures, no filler, no padding.

This is a 5-10 second video of a FOREHAND shadow swing (no ball/court). Watch the whole motion — tempo, sequencing, weight transfer, the chain from legs to paddle.

Give the ONE most important fix, using motion you can only judge from video (timing of the unit turn, when the paddle accelerates, balance through contact). Keep every field tight — a busy player should get it in 5 seconds.

Respond with ONLY this JSON:
{
 "focus": "1-2 words naming the area, e.g. 'Shoulder turn'",
 "cue": "a memorable 2-5 word cue, e.g. 'Turn, dont reach'",
 "fix": "<=12 words: the correction",
 "why": "<=14 words: plain why it matters",
 "drill": "<=22 words: one at-home drill"
}
If no clear swing: focus '', cue 'No clear swing', fix a short friendly note, why '', drill ''.`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return json(500, { error: "Server missing GEMINI_API_KEY." });

  let videoBase64, mimeType, r2Key;
  try { ({ videoBase64, mimeType, r2Key } = JSON.parse(event.body || "{}")); }
  catch (_) { return json(400, { error: "Bad request." }); }
  mimeType = mimeType || "video/mp4";

  // Source the bytes: either inline base64 (local) or pulled from R2 (live).
  let bytes;
  try {
    if (r2Key) {
      const obj = await r2().send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: r2Key }));
      bytes = Buffer.from(await obj.Body.transformToByteArray());
      if (obj.ContentType) mimeType = obj.ContentType;
      // delete the stored clip immediately — we have the bytes in memory now
      r2().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: r2Key })).catch(() => {});
    } else if (videoBase64) {
      bytes = Buffer.from(videoBase64, "base64");
    } else {
      return json(400, { error: "No video received." });
    }
  } catch (err) {
    return json(502, { error: "Couldn't read the uploaded video: " + (err.message || "unknown") });
  }

  try {
    // 1. start a resumable upload
    const start = await fetch(`${API}/upload/v1beta/files?key=${key}`, {
      method: "POST",
      headers: {
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(bytes.length),
        "X-Goog-Upload-Header-Content-Type": mimeType,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: "swing" } }),
    });
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!uploadUrl) return json(502, { error: "Files API didn't return an upload URL." });

    // 2. upload the bytes and finalize
    const up = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Length": String(bytes.length),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: bytes,
    });
    const upJson = await up.json();
    let file = upJson.file;
    if (!file?.name) return json(502, { error: upJson?.error?.message || "Upload failed." });

    // 3. poll until the video is ACTIVE (Gemini transcodes first)
    let tries = 0;
    while (file.state === "PROCESSING" && tries < 30) {
      await sleep(1000);
      const st = await fetch(`${API}/v1beta/${file.name}?key=${key}`);
      file = await st.json();
      tries++;
    }
    if (file.state !== "ACTIVE") return json(502, { error: `Video not ready (state: ${file.state}).` });

    // 4. analyze
    const gen = await fetch(`${API}/v1beta/models/${MODEL}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { fileData: { mimeType: file.mimeType || mimeType, fileUri: file.uri } }] }],
        generationConfig: { temperature: 0.4, responseMimeType: "application/json" },
      }),
    });
    const out = await gen.json();

    // 5. tidy up (best effort) — remove the Gemini-side file (R2 already deleted above)
    fetch(`${API}/v1beta/${file.name}?key=${key}`, { method: "DELETE" }).catch(() => {});

    if (!gen.ok) return json(502, { error: out?.error?.message || "Gemini error." });
    const text = out?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = safeParse(text);
    if (!parsed) return json(502, { error: "Couldn't read the analysis." });
    return json(200, { engine: "video", focus: parsed.focus || "", cue: parsed.cue || "", fix: parsed.fix || "", why: parsed.why || "", drill: parsed.drill || "" });
  } catch (err) {
    return json(500, { error: "Video analysis failed: " + (err.message || "unknown") });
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
