// Returns a short-lived presigned PUT URL so the browser can upload the swing
// video straight to Cloudflare R2 (bypassing Netlify's 6MB function limit).
const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const crypto = require("crypto");

const BUCKET = process.env.R2_BUCKET || "withmagic";

function client() {
  return new S3Client({
    region: "auto",
    endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  if (!process.env.R2_ACCESS_KEY_ID) return json(500, { error: "R2 not configured." });

  let ext = "webm", contentType = "video/webm";
  try {
    const b = JSON.parse(event.body || "{}");
    if (b.ext) ext = String(b.ext).replace(/[^a-z0-9]/gi, "").slice(0, 5) || "webm";
    if (b.contentType) contentType = String(b.contentType).slice(0, 40);
  } catch (_) {}

  const key = `pickleball-swings/${crypto.randomUUID()}.${ext}`;
  try {
    const uploadUrl = await getSignedUrl(
      client(),
      new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }),
      { expiresIn: 600 }
    );
    return json(200, { uploadUrl, key });
  } catch (err) {
    return json(500, { error: "Presign failed: " + (err.message || "unknown") });
  }
};

function json(status, body) {
  return { statusCode: status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
