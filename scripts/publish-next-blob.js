#!/usr/bin/env node
// Manual trigger for the dynamic publisher — runs the SAME logic as the Mon/Thu
// Netlify cron, but on demand from your machine. Use to catch a missed slot or
// to publish now. Writes to Netlify Blobs (served live by learn-serve).
//   node scripts/publish-next-blob.js
const fs = require("fs");
const path = require("path");

function loadEnv(p) {
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
loadEnv(path.join(__dirname, "..", ".env"));
loadEnv(path.join(__dirname, "..", "..", ".env.master"));
if (!process.env.NETLIFY_API_TOKEN && process.env.NETLIFY_AUTH_TOKEN) {
  process.env.NETLIFY_API_TOKEN = process.env.NETLIFY_AUTH_TOKEN;
}

const { runPublish } = require("../netlify/functions/publish-article.js");
runPublish()
  .then((r) => console.log("result:", r && r.body))
  .catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
