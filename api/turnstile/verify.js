"use strict";

const { randomUUID } = require("node:crypto");

// This API is deliberately limited to the existing SyncTube preview hostname.
// Add production only after a separate production deployment and key setup are approved.
const ALLOWED_HOSTNAMES = new Set([
  "synctube-main-preview-git-sakura-user-a-d1fb13-heroazure65-7335.vercel.app"
]);
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function respond(res, status, body) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  return res.status(status).json(body);
}

function parseBody(body) {
  if (body && typeof body === "object") return body;
  if (typeof body === "string") {
    try { return JSON.parse(body); } catch { return null; }
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { success: false, error: "method_not_allowed" });
  }

  // Reject cross-site submissions; this endpoint is only called by the preview UI.
  const origin = req.headers.origin;
  let originUrl;
  try { originUrl = new URL(origin); } catch {
    return respond(res, 403, { success: false, error: "invalid_origin" });
  }
  if (
    originUrl.protocol !== "https:" ||
    originUrl.origin !== origin ||
    !ALLOWED_HOSTNAMES.has(originUrl.hostname)
  ) {
    return respond(res, 403, { success: false, error: "origin_not_allowed" });
  }

  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return respond(res, 503, { success: false, error: "turnstile_not_configured" });
  }

  const body = parseBody(req.body);
  const token = typeof body?.token === "string" ? body.token : "";
  if (!token || token.length > 2048) {
    return respond(res, 400, { success: false, error: "invalid_token" });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const verificationResponse = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret,
        response: token,
        idempotency_key: randomUUID()
      }),
      signal: controller.signal
    });

    if (!verificationResponse.ok) {
      return respond(res, 502, { success: false, error: "verification_unavailable" });
    }

    const verification = await verificationResponse.json();
    const valid =
      verification?.success === true &&
      verification?.hostname === originUrl.hostname &&
      verification?.action === "synctube_auth";

    if (!valid) {
      return respond(res, 403, { success: false, error: "verification_failed" });
    }

    return respond(res, 200, { success: true });
  } catch {
    return respond(res, 502, { success: false, error: "verification_unavailable" });
  } finally {
    clearTimeout(timeout);
  }
};
