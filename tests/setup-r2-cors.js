// One-time: allow browser PUT uploads to the R2 bucket from our origins.
// Safely MERGES with any existing CORS rules (won't clobber other sites).
// Run: node tests/setup-r2-cors.js   (reads creds from ../.env.master)
const fs = require("fs");
const path = require("path");
const { S3Client, GetBucketCorsCommand, PutBucketCorsCommand } = require("@aws-sdk/client-s3");

const master = path.join(__dirname, "..", "..", ".env.master");
for (const line of fs.readFileSync(master, "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}

const BUCKET = process.env.R2_BUCKET || "withmagic";
const ORIGINS = ["https://pickleball.withmagic.ai", "http://localhost:8899"];

const client = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
});

const ourRule = { AllowedOrigins: ORIGINS, AllowedMethods: ["PUT", "GET"], AllowedHeaders: ["*"], MaxAgeSeconds: 3600 };

(async () => {
  let rules = [];
  try {
    const cur = await client.send(new GetBucketCorsCommand({ Bucket: BUCKET }));
    rules = cur.CORSRules || [];
    console.log(`Existing CORS rules: ${rules.length}`);
  } catch (e) {
    if (e.name !== "NoSuchCORSConfiguration") console.log("(no existing CORS or:", e.name + ")");
  }
  // drop any prior rule that already targets our origin, then add ours
  rules = rules.filter((r) => !(r.AllowedOrigins || []).some((o) => ORIGINS.includes(o)));
  rules.push(ourRule);
  await client.send(new PutBucketCorsCommand({ Bucket: BUCKET, CORSConfiguration: { CORSRules: rules } }));
  console.log(`✔ CORS set. Total rules now: ${rules.length}. Our origins:`, ORIGINS.join(", "));
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
