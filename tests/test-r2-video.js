// Repro the live R2 -> gemini-video crash locally with full error visibility.
const fs = require("fs");
for (const line of fs.readFileSync("C:/Users/raj/Projects/.env.master", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}
process.env.R2_BUCKET = process.env.R2_BUCKET || "withmagic";

const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const { handler } = require("../netlify/functions/gemini-video.js");

(async () => {
  const key = "pickleball-swings/_repro-test.webm";
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
  });
  await client.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key, Body: Buffer.from("dummy"), ContentType: "video/webm" }));
  console.log("uploaded dummy to R2:", key);

  const res = await handler({ httpMethod: "POST", body: JSON.stringify({ r2Key: key, mimeType: "video/webm" }) });
  console.log("handler HTTP", res.statusCode);
  console.log("body:", res.body);
})().catch((e) => { console.error("THREW:", e); });
