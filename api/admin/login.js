const {
  parseBody,
  sendJson,
  safeEqualStrings,
  signAdminToken,
} = require("../_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!adminPassword || adminPassword.trim().length === 0) {
      return sendJson(res, 500, {
        error: "Admin login is not configured on the server (set ADMIN_PASSWORD).",
      });
    }

    const body = parseBody(req);
    const supplied = typeof body.password === "string" ? body.password : "";

    if (!supplied || !safeEqualStrings(supplied, adminPassword)) {
      return sendJson(res, 401, { error: "Incorrect admin password." });
    }

    const token = signAdminToken();
    return sendJson(res, 200, { ok: true, token });
  } catch (err) {
    console.error("admin login error:", err.message);
    return sendJson(res, 500, { error: "Unable to sign in right now." });
  }
};
