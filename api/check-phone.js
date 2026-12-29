const {
  ensureSchema,
  normalizePhone,
  parseBody,
  sendJson,
} = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    const body = parseBody(req);
    const phoneNorm = normalizePhone(body.phone);

    if (phoneNorm.length < 10 || phoneNorm.length > 15) {
      return sendJson(res, 400, {
        error: "Please enter a valid phone number (at least 10 digits).",
      });
    }

    const db = await ensureSchema();
    const result = await db.query(
      "SELECT 1 FROM voters WHERE phone_norm = $1 LIMIT 1;",
      [phoneNorm]
    );

    // Privacy: only return boolean status, never expose another voter's name/time
    return sendJson(res, 200, { alreadyVoted: result.rowCount > 0 });
  } catch (err) {
    console.error("check-phone error:", err.code, err.message);
    return sendJson(res, err.statusCode || 500, {
      error: "Unable to verify phone number right now. Please try again.",
      code: err.code || "DB_ERROR",
    });
  }
};
