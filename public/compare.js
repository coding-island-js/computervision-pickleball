// Local comparison: RECORD or UPLOAD one swing, run FRAMES + TRUE VIDEO side by side.
const $ = (id) => document.getElementById(id);
const fileInput = $("fileInput"), chooser = $("chooser"), stage = $("stage");
const recordBtn = $("recordBtn"), uploadBtn = $("uploadBtn");
const preview = $("preview"), overlay = $("overlay");
const runBtn = $("runBtn"), resetBtn = $("resetBtn"), cols = $("cols");

const NUM_FRAMES = 16, RECORD_SECONDS = 10;
let currentFile = null, stream = null, recorder = null;

uploadBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const f = fileInput.files[0]; if (!f) return;
  useClip(f);
});

recordBtn.addEventListener("click", startRecording);
resetBtn.addEventListener("click", reset);
runBtn.addEventListener("click", runBoth);

async function startRecording() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
  } catch (e) {
    alert("Couldn't access the camera: " + e.message + "\n\nUse 'upload a clip' instead.");
    return;
  }
  chooser.hidden = true; stage.hidden = false;
  preview.srcObject = stream; preview.muted = true; preview.controls = false;
  await preview.play().catch(() => {});

  // 3-2-1 countdown
  overlay.hidden = false;
  for (let n = 3; n > 0; n--) { overlay.innerHTML = `<div class="count">${n}</div>`; await wait(1000); }

  // record
  const mime = pickMime();
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: mime || "video/webm" });
    overlay.hidden = true;
    preview.srcObject = null; preview.src = URL.createObjectURL(blob);
    preview.controls = true;
    currentFile = blob;
    runBtn.hidden = false; resetBtn.hidden = false;
  };
  recorder.start();

  for (let s = RECORD_SECONDS; s > 0; s--) {
    overlay.innerHTML = `<div class="rec"><span class="dot"></span>REC 0:${String(s).padStart(2, "0")}</div>`;
    await wait(1000);
  }
  if (recorder.state !== "inactive") recorder.stop();
}

function useClip(file) {
  currentFile = file;
  chooser.hidden = true; stage.hidden = false;
  preview.srcObject = null; preview.src = URL.createObjectURL(file);
  preview.controls = true;
  runBtn.hidden = false; resetBtn.hidden = false;
}

function reset() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (recorder && recorder.state !== "inactive") recorder.stop();
  currentFile = null; stream = null; recorder = null;
  fileInput.value = "";
  preview.srcObject = null; preview.removeAttribute("src"); preview.controls = false;
  overlay.hidden = true; stage.hidden = true; chooser.hidden = false;
  runBtn.hidden = true; resetBtn.hidden = true; cols.hidden = true;
}

const THINK_MSGS = [
  "Watching your swing…", "Checking your paddle face…", "Reading your footwork…",
  "Tracking your follow-through…", "Spotting your one fix…",
];
function startThinking(id, first) {
  $(id).innerHTML = `<div class="think"><div class="pball"></div><div class="court"></div><p class="thinkmsg">${first}</p></div>`;
  const msgEl = $(id).querySelector(".thinkmsg");
  let i = 0;
  return setInterval(() => { i = (i + 1) % THINK_MSGS.length; if (msgEl) msgEl.textContent = THINK_MSGS[i]; }, 1600);
}

async function runBoth() {
  if (!currentFile) return;
  runBtn.disabled = true; cols.hidden = false;
  $("framesTime").textContent = ""; $("videoTime").textContent = "";
  runFrames(currentFile);
  runVideo(currentFile);
  runBtn.disabled = false;
}

async function runFrames(file) {
  const t0 = performance.now();
  const timer = startThinking("framesBody", "Extracting frames…");
  try {
    const frames = await extractFrames(file, NUM_FRAMES);
    const r = await fetch("/.netlify/functions/gemini-frames", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frames }),
    });
    const data = await r.json();
    clearInterval(timer);
    if (!r.ok) throw new Error(data.error || "error");
    render("framesBody", data); $("framesTime").textContent = secs(t0);
  } catch (e) { clearInterval(timer); setBody("framesBody", `<p class="err">${e.message}</p>`); $("framesTime").textContent = secs(t0); }
}

async function runVideo(file) {
  const t0 = performance.now();
  const timer = startThinking("videoBody", "Uploading your clip…");
  try {
    const videoBase64 = await fileToBase64(file);
    const r = await fetch("/.netlify/functions/gemini-video", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoBase64, mimeType: file.type || "video/webm" }),
    });
    const data = await r.json();
    clearInterval(timer);
    if (!r.ok) throw new Error(data.error || "error");
    render("videoBody", data); $("videoTime").textContent = secs(t0);
  } catch (e) { clearInterval(timer); setBody("videoBody", `<p class="err">${e.message}</p>`); $("videoTime").textContent = secs(t0); }
}

function pickMime() {
  const types = ["video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
}
function render(id, d) {
  let html = "";
  if (d.focus) html += `<span class="chip">${esc(d.focus)}</span>`;
  if (d.cue) html += `<h2 class="cue">${esc(d.cue)}</h2>`;
  if (d.fix) html += `<div class="line"><span class="lbl">Fix</span><span>${esc(d.fix)}</span></div>`;
  if (d.why) html += `<p class="whyline">${esc(d.why)}</p>`;
  if (d.drill) html += `<div class="drillbox"><span class="lbl">Drill</span>${esc(d.drill)}</div>`;
  if (!html) html = '<p class="err">No result.</p>';
  setBody(id, html);
}
function setBody(id, html) { $(id).innerHTML = html; }
function secs(t0) { return ((performance.now() - t0) / 1000).toFixed(1) + "s"; }
function esc(s) { return (s || "").replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c])); }
function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(",")[1]);
    r.onerror = () => reject(new Error("Couldn't read the file."));
    r.readAsDataURL(file);
  });
}

// Robust frame extraction — handles WebM blobs whose duration reads Infinity.
function extractFrames(file, count) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "auto"; video.muted = true; video.playsInline = true;
    video.src = URL.createObjectURL(file);
    const frames = [], canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    video.addEventListener("error", () => reject(new Error("Couldn't read that video.")));

    video.addEventListener("loadedmetadata", () => {
      if (video.duration === Infinity || isNaN(video.duration)) {
        // force the browser to compute real duration
        const onSeek = () => {
          video.removeEventListener("timeupdate", onSeek);
          video.currentTime = 0;
          begin(video.duration);
        };
        video.addEventListener("timeupdate", onSeek);
        video.currentTime = 1e101;
      } else {
        begin(video.duration);
      }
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
