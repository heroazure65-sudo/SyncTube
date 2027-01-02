"use strict";

const { createHash, randomUUID } = require("node:crypto");
const ALLOWED_HOSTNAME = "synctube-preview-git-git-experience-uns-e24308-heroazure65-7335.vercel.app";
const WATCHDOG_REPOSITORY = "heroazure65-sudo/SyncTube-Watchdog";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const REPORT_WINDOW_MS = 6 * 60 * 60 * 1000;
const MAX_REPORTS_PER_WINDOW = 12;
const rateBuckets = new Map();
const ALLOWED_STATUSES = new Set(["ok", "warning", "critical", "not_checked"]);
const CHECK_NAMES = ["website", "player", "firebase", "performance", "pwa", "security"];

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

function clampCount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(999, Math.round(number))) : 0;
}

function normalizeCheck(value) {
  const source = value && typeof value === "object" ? value : {};
  const status = ALLOWED_STATUSES.has(source.status) ? source.status : "not_checked";
  const codes = Array.isArray(source.codes)
    ? [...new Set(source.codes
        .filter((code) => typeof code === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(code))
        .slice(0, 12))]
    : [];
  const result = { status, count: clampCount(source.count), codes };
  if (Number.isFinite(Number(source.durationMs))) {
    result.durationMs = Math.max(0, Math.min(120000, Math.round(Number(source.durationMs))));
  }
  return result;
}

function normalizeReport(input) {
  if (!input || typeof input !== "object" || input.schemaVersion !== "1.0") return null;
  const generatedAt = typeof input.generatedAt === "string" ? input.generatedAt : "";
  const generatedTime = Date.parse(generatedAt);
  if (!Number.isFinite(generatedTime) || Math.abs(Date.now() - generatedTime) > 24 * 60 * 60 * 1000) return null;

  const app = input.app && typeof input.app === "object" ? input.app : {};
  const version = typeof app.version === "string" ? app.version.slice(0, 32) : "web";
  const build = typeof app.build === "string" ? app.build.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 48) : "unknown";
  const sourceChecks = input.checks && typeof input.checks === "object" ? input.checks : {};
  const checks = {};
  for (const name of CHECK_NAMES) checks[name] = normalizeCheck(sourceChecks[name]);

  const issueCount = CHECK_NAMES.reduce((total, name) => {
    const item = checks[name];
    return total + (item.status === "warning" || item.status === "critical" ? item.count : 0);
  }, 0);
  const hasCritical = CHECK_NAMES.some((name) => checks[name].status === "critical");
  const hasWarning = CHECK_NAMES.some((name) => checks[name].status === "warning");

  return {
    schemaVersion: "1.0",
    generatedAt: new Date(generatedTime).toISOString(),
    app: { environment: "preview", version, build },
    checks,
    summary: {
      status: hasCritical ? "critical" : hasWarning ? "warning" : "ok",
      issueCount: clampCount(issueCount)
    }
  };
}

function allowRate(req) {
  const direct = String(req.headers["x-real-ip"] || "").trim();
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim();
  const address = direct || forwarded || "unknown";
  const key = createHash("sha256").update(address).digest("hex").slice(0, 20);
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.startedAt >= REPORT_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (rateBuckets.size > 1000) {
    for (const [entryKey, entry] of rateBuckets) {
      if (now - entry.startedAt >= REPORT_WINDOW_MS) rateBuckets.delete(entryKey);
    }
  }
  return bucket.count <= MAX_REPORTS_PER_WINDOW;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { success: false, error: "method_not_allowed" });
  }

  const origin = req.headers.origin;
  let originUrl;
  try { originUrl = new URL(origin); } catch {
    return respond(res, 403, { success: false, error: "origin_not_allowed" });
  }
  if (
    originUrl.protocol !== "https:" ||
    originUrl.origin !== origin ||
    originUrl.hostname !== ALLOWED_HOSTNAME
  ) {
    return respond(res, 403, { success: false, error: "origin_not_allowed" });
  }

  const token = process.env.WATCHDOG_GITHUB_TOKEN;
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (!turnstileSecret) return respond(res, 503, { success: false, error: "report_protection_not_configured" });
  if (!token) return respond(res, 503, { success: false, error: "report_storage_not_configured" });

  const body = parseBody(req.body);
  let bodySize = 0;
  try { bodySize = Buffer.byteLength(JSON.stringify(body || {}), "utf8"); } catch {}
  if (!body || bodySize > 8192) return respond(res, 400, { success: false, error: "invalid_report" });

  const report = normalizeReport(body);
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  if (!report || !turnstileToken || turnstileToken.length > 2048) {
    return respond(res, 400, { success: false, error: "invalid_report_or_proof" });
  }
  if (!allowRate(req)) return respond(res, 429, { success: false, error: "rate_limited" });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const verificationResponse = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: turnstileSecret,
        response: turnstileToken,
        idempotency_key: randomUUID(),
        ...(typeof req.headers["x-real-ip"] === "string" ? { remoteip: req.headers["x-real-ip"] } : {})
      }),
      signal: controller.signal
    });
    if (!verificationResponse.ok) {
      return respond(res, 502, { success: false, error: "report_protection_unavailable" });
    }
    const verification = await verificationResponse.json();
    if (
      verification?.success !== true ||
      verification?.hostname !== ALLOWED_HOSTNAME ||
      verification?.action !== "synctube_watchdog"
    ) {
      return respond(res, 403, { success: false, error: "report_protection_failed" });
    }

    const filename = "report-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID().slice(0, 8) + ".json";
    const content = Buffer.from(JSON.stringify(report, null, 2) + "\n", "utf8").toString("base64");
    const githubResponse = await fetch(
      "https://api.github.com/repos/" + WATCHDOG_REPOSITORY + "/contents/reports/" + filename,
      {
        method: "PUT",
        headers: {
          "Accept": "application/vnd.github+json",
          "Authorization": "Bearer " + token,
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
          "User-Agent": "SyncTube-Watchdog-Reporter"
        },
        body: JSON.stringify({
          message: "Add automated SyncTube preview health report",
          content,
          branch: "main"
        }),
        signal: controller.signal
      }
    );
    if (!githubResponse.ok) return respond(res, 502, { success: false, error: "report_storage_failed" });
    return respond(res, 201, { success: true });
  } catch {
    return respond(res, 502, { success: false, error: "report_storage_unavailable" });
  } finally {
    clearTimeout(timeout);
  }
};
