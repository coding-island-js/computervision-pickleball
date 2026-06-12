// Pickleball Form Check — production flow.
// Record (preview only while filming) or upload -> analyze automatically ->
// show ONE fix at the top of the page. True Video first, Frames fallback.
const $ = (id) => document.getElementById(id);
const fileInput = $("fileInput"), chooser = $("chooser"), stage = $("stage"), tool = $("tool");
const recordBtn = $("recordBtn"), uploadBtn = $("uploadBtn");
const preview = $("preview"), overlay = $("overlay");
const result = $("result"), capture = $("capture");

const NUM_FRAMES = 16, RECORD_SECONDS = 10;
let stream = null, recorder = null;

uploadBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => { const f = fileInput.files[0]; if (f) analyze(f); });
recordBtn.addEventListener("click", startRecording);

// ---- lightweight analytics + per-device daily rate limit ----
// deviceId is a random token in localStorage (no PII). Visits are counted;
// analyses are rate-limited per device per day server-side.
function deviceId() {
  let id = localStorage.getItem("psc_device");
  if (!id) {
    id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
       : "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("psc_device", id);
  }
  return id;
}
// Exclude your own devices (private): visit /?owner=r4j-2026 once per device.
// Not linked anywhere; only this exact token toggles it. /?owner=off re-enables.
(function () {
  const v = new URLSearchParams(location.search).get("owner");
  if (v === "r4j-2026") localStorage.setItem("psc_notrack", "1");
  else if (v === "off") localStorage.removeItem("psc_notrack");
})();
// Capture UTM tags once on first landing so source survives later navigation.
function utmParams() {
  try {
    const q = new URLSearchParams(location.search);
    const u = {};
    if (q.get("utm_source")) u.source = q.get("utm_source").slice(0, 60);
    if (q.get("utm_medium")) u.medium = q.get("utm_medium").slice(0, 60);
    return Object.keys(u).length ? u : undefined;
  } catch (_) { return undefined; }
}
function track(eventName) {
  if (localStorage.getItem("psc_notrack")) return Promise.resolve(null); // your device — not counted
  return fetch("/.netlify/functions/track", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: eventName,
      deviceId: deviceId(),
      ref: document.referrer || "",
      path: location.pathname,
      utm: utmParams(),
    }),
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}
track("visit"); // fire-and-forget page visit

async function startRecording() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
  } catch (e) {
    alert("Couldn't open the camera. Tap 'upload a clip' instead.\n\n(" + e.message + ")");
    return;
  }
  chooser.hidden = true; stage.hidden = false;
  preview.srcObject = stream; preview.muted = true;
  await preview.play().catch(() => {});

  overlay.hidden = false;
  for (let n = 3; n > 0; n--) { overlay.innerHTML = `<div class="count">${n}</div>`; await wait(1000); }

  const mime = pickMime();
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: mime || "video/webm" });
    overlay.hidden = true; preview.srcObject = null;
    analyze(blob); // straight to analysis — no replay
  };
  recorder.start();
  for (let s = RECORD_SECONDS; s > 0; s--) {
    overlay.innerHTML = `<div class="rec"><span class="dot"></span>REC 0:${String(s).padStart(2, "0")}</div>`;
    await wait(1000);
  }
  if (recorder.state !== "inactive") recorder.stop();
}

async function analyze(file) {
  // collapse the tool, push the result to the very top (above the fold)
  if (tool) tool.hidden = true;
  capture.hidden = true;
  result.hidden = false;
  window.scrollTo({ top: 0 });

  // daily free-use cap (server-enforced per device). Degraded/local -> allowed.
  const gate = await track("analyze");
  if (gate && gate.allowed === false) {
    result.innerHTML = `<p class="error">You've hit today's free limit (${gate.limit} swings). Come back tomorrow — or drop your email below for early access to more.</p><p class="reset" id="againBtn" role="button" tabindex="0">↺ start over</p>`;
    wireAgain();
    showCapture();
    return;
  }

  const timer = startThinking();
  try {
    const frames = await extractFrames(file, NUM_FRAMES);
    let data = await tryVideo(file);
    if (!isUsable(data)) data = await callFrames(frames);
    clearInterval(timer);
    if (!isUsable(data)) throw new Error("Couldn't see a clear swing. Stand side-on, fit your whole body in frame, and try again.");
    render(data);
    showCapture();
  } catch (e) {
    clearInterval(timer);
    result.innerHTML = `<p class="error">${esc(e.message)}</p><p class="reset" id="againBtn" role="button" tabindex="0">↺ start over</p>`;
    wireAgain();
  }
}

function reset() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (recorder && recorder.state !== "inactive") recorder.stop();
  stream = null; recorder = null; fileInput.value = "";
  preview.srcObject = null; overlay.hidden = true;
  stage.hidden = true; chooser.hidden = false; if (tool) tool.hidden = false;
  result.hidden = true; result.innerHTML = ""; capture.hidden = true;
  window.scrollTo({ top: 0 });
}

function wireAgain() {
  const b = $("againBtn");
  if (!b) return;
  b.addEventListener("click", reset);
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); reset(); } });
}

async function tryVideo(file) {
  try {
    const local = ["localhost", "127.0.0.1"].includes(location.hostname);
    const mimeType = file.type || "video/webm";
    let body;
    if (local) {
      body = { videoBase64: await fileToBase64(file), mimeType };
    } else {
      const ext = mimeType.includes("mp4") ? "mp4" : "webm";
      const psr = await fetch("/.netlify/functions/r2-presign", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ext, contentType: mimeType }),
      });
      if (!psr.ok) return null;
      const { uploadUrl, key } = await psr.json();
      const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": mimeType }, body: file });
      if (!put.ok) return null;
      body = { r2Key: key, mimeType };
    }
    const r = await fetch("/.netlify/functions/gemini-video", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; }
}

async function callFrames(frames) {
  try {
    const r = await fetch("/.netlify/functions/gemini-frames", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frames }),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; }
}

function isUsable(d) {
  return d && d.fix && d.focus && (d.cue || "").toLowerCase() !== "no clear swing";
}

function render(d) {
  let html = "";
  if (d.focus) html += `<span class="chip">${esc(d.focus)}</span>`;
  if (d.cue) html += `<h2 class="cue">${esc(d.cue)}</h2>`;
  if (d.fix) html += `<div class="line"><span class="lbl">Fix</span><span>${esc(d.fix)}</span></div>`;
  if (d.why) html += `<p class="whyline">${esc(d.why)}</p>`;
  if (d.drill) html += `<div class="drillbox"><span class="lbl">Drill</span>${esc(d.drill)}</div>`;
  html += `<p class="reset" id="againBtn" role="button" tabindex="0">↺ check another swing</p>`;
  result.innerHTML = html;
  wireAgain();
}

const GLYPHS = ["✦", "✸", "✺", "✷"];
function startThinking() {
  result.innerHTML = `<div class="think"><span class="glyph" id="glyph">✦</span><span class="shimmer">Analyzing your swing</span></div>`;
  let i = 0;
  return setInterval(() => { i = (i + 1) % GLYPHS.length; const g = $("glyph"); if (g) g.textContent = GLYPHS[i]; }, 250);
}

function pickMime() {
  const types = ["video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
}
function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function esc(s) { return (s || "").replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c])); }
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(",")[1]);
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}
function extractFrames(file, count) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "auto"; video.muted = true; video.playsInline = true;
    video.src = URL.createObjectURL(file);
    const frames = [], canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    video.addEventListener("error", () => reject(new Error("Couldn't read that video.")));
    video.addEventListener("loadedmetadata", () => {
      if (video.duration === Infinity || isNaN(video.duration)) {
        const onSeek = () => { video.removeEventListener("timeupdate", onSeek); video.currentTime = 0; begin(video.duration); };
        video.addEventListener("timeupdate", onSeek);
        video.currentTime = 1e101;
      } else { begin(video.duration); }
    });
    function begin(dur) {
      if (!dur || !isFinite(dur)) return reject(new Error("Empty clip."));
      const scale = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const times = [];
      for (let i = 0; i < count; i++) times.push(dur * (0.05 + (0.9 * i) / (count - 1)));
      let idx = 0;
      const grab = () => {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL("image/jpeg", 0.7).split(",")[1]);
        idx++;
        if (idx >= times.length) { URL.revokeObjectURL(video.src); return resolve(frames); }
        video.currentTime = times[idx];
      };
      video.addEventListener("seeked", grab);
      video.currentTime = times[0];
    }
  });
}

// email capture (early-access + founder-discount list)
function alreadySubbed() { return localStorage.getItem("psc_subbed") === "1"; }

// Reveal the capture block, but don't nag someone who's already on the list.
function showCapture() {
  capture.hidden = false;
  if (alreadySubbed()) { $("emailForm").hidden = true; $("captureDone").hidden = false; }
}

$("emailForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("emailInput").value;
  const btn = $("emailForm").querySelector("button");
  if (btn) { btn.disabled = true; btn.textContent = "saving…"; }
  try {
    await fetch("/.netlify/functions/subscribe", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, source: "result", deviceId: deviceId() }),
    });
  } catch (_) {}
  localStorage.setItem("psc_subbed", "1");
  $("emailForm").hidden = true; $("captureDone").hidden = false;
});
