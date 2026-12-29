const crypto = require("crypto");
const { Pool } = require("pg");

const CANDIDATES = {
  cat1: ["seheer", "abid", "manikandan", "arjun_pp"],
  cat2: ["pranav", "anas", "vishnu", "arun_e"],
};

const ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

let pool = null;
let schemaReadyPromise = null;

function getPool() {
  if (!process.env.DATABASE_URL) {
    const err = new Error("DATABASE_URL environment variable is not configured.");
    err.statusCode = 500;
    throw err;
  }

  if (!pool) {
    const rawUrl = process.env.DATABASE_URL.trim();
    const isLocal = rawUrl.includes("localhost") || rawUrl.includes("127.0.0.1");

    // Strip sslmode / pgbouncer query params so pg's ssl option below takes effect cleanly
    // (avoids SELF_SIGNED_CERT_IN_CHAIN errors on Supabase Pooler / Neon)
    let cleanUrl = rawUrl;
    try {
      const parsed = new URL(rawUrl);
      parsed.searchParams.delete("sslmode");
      parsed.searchParams.delete("pgbouncer");
      cleanUrl = parsed.toString();
    } catch {
      // Leave rawUrl as-is if URL parsing fails so the real error surfaces
    }

    pool = new Pool({
      connectionString: cleanUrl,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 10000,
    });
  }

  return pool;
}

async function ensureSchema() {
  const db = getPool();
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await db.query(`
        CREATE TABLE IF NOT EXISTS voters (
          id BIGSERIAL PRIMARY KEY,
          voter_name TEXT NOT NULL,
          phone_display TEXT NOT NULL,
          phone_norm TEXT NOT NULL UNIQUE,
          voted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await db.query(`
        CREATE TABLE IF NOT EXISTS vote_counts (
          category_id TEXT NOT NULL,
          candidate_id TEXT NOT NULL,
          votes INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (category_id, candidate_id)
        );
      `);

      const values = [];
      const params = [];
      let p = 1;
      for (const [catId, list] of Object.entries(CANDIDATES)) {
        for (const candId of list) {
          values.push(`($${p++}, $${p++}, 0)`);
          params.push(catId, candId);
        }
      }

      await db.query(
        `INSERT INTO vote_counts (category_id, candidate_id, votes)
         VALUES ${values.join(", ")}
         ON CONFLICT (category_id, candidate_id) DO NOTHING;`,
        params
      );
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
  return db;
}

function normalizePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

function formatDisplayPhone(normDigits) {
  if (normDigits.length === 10) {
    return `${normDigits.slice(0, 5)} ${normDigits.slice(5)}`;
  }
  return normDigits;
}

function cleanName(raw) {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "object") return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return {};
  }
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function safeEqualStrings(a, b) {
  const hashA = crypto.createHash("sha256").update(String(a)).digest();
  const hashB = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getSigningSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length > 0) {
    return process.env.SESSION_SECRET.trim();
  }
  const adminPw = process.env.ADMIN_PASSWORD || "";
  if (!adminPw) {
    const err = new Error("ADMIN_PASSWORD environment variable is not configured.");
    err.statusCode = 500;
    throw err;
  }
  return crypto.createHash("sha256").update(`club-election-admin-v1:${adminPw}`).digest("hex");
}

function signAdminToken() {
  const secret = getSigningSecret();
  const payloadObj = { role: "admin", exp: Date.now() + ADMIN_TOKEN_TTL_MS };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

function verifyAdminToken(req) {
  const header = req.headers.authorization || req.headers.Authorization || "";
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return false;
  }
  const token = header.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [payloadB64, sigB64] = parts;
  let secret;
  try {
    secret = getSigningSecret();
  } catch {
    return false;
  }

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");

  if (!safeEqualStrings(sigB64, expectedSig)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    return payload && payload.role === "admin" && typeof payload.exp === "number" && payload.exp > Date.now();
  } catch {
    return false;
  }
}

module.exports = {
  CANDIDATES,
  ensureSchema,
  normalizePhone,
  formatDisplayPhone,
  cleanName,
  parseBody,
  sendJson,
  safeEqualStrings,
  signAdminToken,
  verifyAdminToken,
};
