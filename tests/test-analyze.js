// Smoke test for the analyze function: feeds real JPEG frames to the live
// Claude Vision call and prints the structured fix. Proves the AI pipeline
// works end-to-end (browser frame-extraction is tested separately in-browser).
//
// Usage: node tests/test-analyze.js  (reads ANTHROPIC_API_KEY from .env)

const fs = require("fs");
const path = require("path");

// load .env (simple parse)
const envPath = path.join(__dirname, "..", ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) process.env[m[1]] = m[2].trim();
  }
}

const { handler } = require("../netlify/functions/analyze.js");

(async () => {
  const framesPath = path.join(__dirname, "frames.json");
  if (!fs.existsSync(framesPath)) {
    console.error("Missing tests/frames.json — run the frame generator first.");
    process.exit(1);
  }
  const frames = JSON.parse(fs.readFileSync(framesPath, "utf8"));
  console.log(`Sending ${frames.length} frame(s) to Claude…`);

  const res = await handler({
    httpMethod: "POST",
    body: JSON.stringify({ frames }),
  });

  console.log("HTTP", res.statusCode);
  const body = JSON.parse(res.body);
  console.log(JSON.stringify(body, null, 2));

  if (res.statusCode === 200 && typeof body.fix === "string") {
    console.log("\nPASS — pipeline returned a structured fix.");
  } else {
    console.log("\nFAIL — unexpected response.");
    process.exit(1);
  }
})();
