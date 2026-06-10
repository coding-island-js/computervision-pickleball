// Zero-dependency local dev server: serves public/ and routes the two
// /.netlify/functions/* endpoints to their handlers. For local preview only;
// production uses Netlify Functions. Run: node dev-server.js
const http = require("http");
const fs = require("fs");
const path = require("path");

const PUB = path.join(__dirname, "public");
const PORT = 8899;

// load .env
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) process.env[m[1]] = m[2].trim();
  }
}

const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".txt": "text/plain" };

const fnRoutes = {
  "/.netlify/functions/analyze": require("./netlify/functions/analyze.js").handler,
  "/.netlify/functions/subscribe": require("./netlify/functions/subscribe.js").handler,
  "/.netlify/functions/gemini-frames": require("./netlify/functions/gemini-frames.js").handler,
  "/.netlify/functions/gemini-video": require("./netlify/functions/gemini-video.js").handler,
  "/.netlify/functions/r2-presign": require("./netlify/functions/r2-presign.js").handler,
  "/.netlify/functions/track": require("./netlify/functions/track.js").handler,
  "/.netlify/functions/stats": require("./netlify/functions/stats.js").handler,
  "/.netlify/functions/forget": require("./netlify/functions/forget.js").handler,
};

http.createServer(async (req, res) => {
  const url = req.url.split("?")[0];

  if (fnRoutes[url]) {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      try {
        const result = await fnRoutes[url]({ httpMethod: req.method, body });
        res.writeHead(result.statusCode, result.headers || { "Content-Type": "application/json" });
        res.end(result.body);
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
    return;
  }

  let file = url === "/" ? "index.html" : url.replace(/^\//, "");
  let fp = path.join(PUB, file);
  // serve index.html for directory paths (mirrors Netlify), e.g. /learn/
  if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, "index.html");
  if (!fp.startsWith(PUB) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    res.writeHead(404); res.end("Not found"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(fp)] || "application/octet-stream" });
  fs.createReadStream(fp).pipe(res);
}).listen(PORT, () => console.log(`Dev server on http://localhost:${PORT}`));
