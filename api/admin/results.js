const {
  CANDIDATES,
  ensureSchema,
  sendJson,
  verifyAdminToken,
} = require("../_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  if (!verifyAdminToken(req)) {
    return sendJson(res, 401, { error: "Admin authentication required." });
  }

  try {
    const db = await ensureSchema();

    const [countsRes, votersRes] = await Promise.all([
      db.query("SELECT category_id, candidate_id, votes FROM vote_counts;"),
      db.query(
        `SELECT voter_name, phone_display, phone_norm, voted_at
         FROM voters
         ORDER BY id ASC;`
      ),
    ]);

    const votes = { cat1: {}, cat2: {} };
    CANDIDATES.cat1.forEach((id) => { votes.cat1[id] = 0; });
    CANDIDATES.cat2.forEach((id) => { votes.cat2[id] = 0; });

    for (const row of countsRes.rows) {
      if (votes[row.category_id] && row.candidate_id in votes[row.category_id]) {
        votes[row.category_id][row.candidate_id] = Number(row.votes) || 0;
      }
    }

    const voters = votersRes.rows.map((row, idx) => ({
      serial: idx + 1,
      name: row.voter_name,
      phone: row.phone_display,
      phoneNorm: row.phone_norm,
      timestamp: row.voted_at,
    }));

    return sendJson(res, 200, {
      totalBallots: voters.length,
      votes,
      voters,
    });
  } catch (err) {
    console.error("admin results error:", err.message);
    return sendJson(res, err.statusCode || 500, {
      error: "Failed to load election results from database.",
    });
  }
};
