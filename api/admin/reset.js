const {
  ensureSchema,
  sendJson,
  verifyAdminToken,
} = require("../_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  if (!verifyAdminToken(req)) {
    return sendJson(res, 401, { error: "Admin authentication required." });
  }

  let client;
  try {
    const db = await ensureSchema();
    client = await db.connect();

    await client.query("BEGIN");
    await client.query("TRUNCATE TABLE voters RESTART IDENTITY;");
    await client.query("UPDATE vote_counts SET votes = 0;");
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
    console.error("admin reset error:", err.message);
    return sendJson(res, err.statusCode || 500, {
      error: "Failed to reset election data.",
    });
  } finally {
    if (client) client.release();
  }
};
