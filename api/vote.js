const {
  CANDIDATES,
  ensureSchema,
  normalizePhone,
  formatDisplayPhone,
  cleanName,
  parseBody,
  sendJson,
} = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const body = parseBody(req);
  const voterName = cleanName(body.name);
  const phoneNorm = normalizePhone(body.phone);
  const cat1 = String(body.cat1 || "");
  const cat2 = String(body.cat2 || "");

  if (voterName.length < 2) {
    return sendJson(res, 400, { error: "Please enter a valid full name." });
  }
  if (phoneNorm.length < 10 || phoneNorm.length > 15) {
    return sendJson(res, 400, {
      error: "Please enter a valid phone number (at least 10 digits).",
    });
  }
  if (!CANDIDATES.cat1.includes(cat1) || !CANDIDATES.cat2.includes(cat2)) {
    return sendJson(res, 400, { error: "Invalid candidate selection." });
  }

  let client;
  try {
    const db = await ensureSchema();
    client = await db.connect();

    await client.query("BEGIN");

    // Insert voter record with UNIQUE phone_norm constraint (secret ballot: no candidate stored here)
    await client.query(
      `INSERT INTO voters (voter_name, phone_display, phone_norm)
       VALUES ($1, $2, $3);`,
      [voterName, formatDisplayPhone(phoneNorm), phoneNorm]
    );

    // Increment both candidate totals atomically
    await client.query(
      `UPDATE vote_counts
       SET votes = votes + 1
       WHERE (category_id = 'cat1' AND candidate_id = $1)
          OR (category_id = 'cat2' AND candidate_id = $2);`,
      [cat1, cat2]
    );

    await client.query("COMMIT");

    return sendJson(res, 200, { ok: true });
  } catch (err) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore rollback failure
      }
    }

    // Postgres unique violation on phone_norm -> duplicate vote blocked atomically
    if (err && err.code === "23505") {
      return sendJson(res, 409, {
        error: "This phone number has already cast a vote. Multiple votes are not allowed.",
      });
    }

    console.error("vote error:", err.message);
    return sendJson(res, err.statusCode || 500, {
      error: "Could not record your vote right now. Please try again.",
    });
  } finally {
    if (client) client.release();
  }
};
