// SyncTube Watchdog client reporter.
// Preview-only, aggregate diagnostics. Never collect account IDs, chat text,
// video IDs, page URLs, stack traces, or credentials.
const PREVIEW_HOSTS = new Set([
  "synctube-preview-git-git-experience-uns-e24308-heroazure65-7335.vercel.app"
]);
const REPORT_ENDPOINT = "/api/watchdog/report";
const REPORT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 15 * 60 * 1000;
const STORAGE_KEY = "synctube.watchdog.lastReportAt.v1";

const counts = { website: 0, player: 0, firebase: 0 };
const codes = { website: new Set(), player: new Set(), firebase: new Set() };
let firebaseState = "not_checked";
let started = false;
let lastAttemptAt = 0;

function safeCode(value) {
  return String(value || "event").toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 64) || "event";
}

export function recordWatchdogEvent(category, code = "event") {
  if (!Object.prototype.hasOwnProperty.call(counts, category)) return;
  counts[category] = Math.min(999, counts[category] + 1);
  if (codes[category].size < 12) codes[category].add(safeCode(code));
}

export function setWatchdogFirebaseState(connected) {
  const nextState = connected === true ? "connected" : "disconnected";
  if (firebaseState === nextState) return;
  if (nextState === "disconnected") recordWatchdogEvent("firebase", "firebase_disconnected");
  if (firebaseState === "disconnected" && nextState === "connected") {
    recordWatchdogEvent("firebase", "firebase_reconnected");
  }
  firebaseState = nextState;
}

function getLastSentAt() {
  try { return Number(window.localStorage.getItem(STORAGE_KEY) || 0) || 0; }
  catch { return 0; }
}

function setLastSentAt(value) {
  try { window.localStorage.setItem(STORAGE_KEY, String(value)); } catch {}
}

function check(status, count = 0, eventCodes = [], durationMs) {
  const result = { status, count: Math.max(0, Math.min(999, Math.round(count))), codes: eventCodes.slice(0, 12) };
  if (Number.isFinite(durationMs)) result.durationMs = Math.max(0, Math.min(120000, Math.round(durationMs)));
  return result;
}

function makeReport() {
  const navigation = performance.getEntriesByType?.("navigation")?.[0];
  const loadDuration = Math.round(
    Number(navigation?.loadEventEnd || navigation?.domContentLoadedEventEnd || performance.now())
  );
  const slowLoad = loadDuration > 8000;
  const websiteCodes = [...codes.website];
  if (slowLoad) websiteCodes.push("slow_page_load");

  const pwaStatus = !("serviceWorker" in navigator)
    ? "not_checked"
    : navigator.serviceWorker.controller
      ? "ok"
      : "not_checked";

  const checks = {
    website: check(counts.website > 0 ? "warning" : "ok", counts.website, websiteCodes),
    player: check(counts.player > 0 ? "warning" : "ok", counts.player, [...codes.player]),
    firebase: check(
      firebaseState === "disconnected" ? "warning" : firebaseState === "connected" ? "ok" : "not_checked",
      counts.firebase,
      [...codes.firebase]
    ),
    performance: check(slowLoad ? "warning" : "ok", slowLoad ? 1 : 0, slowLoad ? ["slow_page_load"] : [], loadDuration),
    pwa: check(pwaStatus, 0, []),
    security: check("not_checked", 0, [])
  };

  const issueCount = Object.values(checks).reduce(
    (sum, item) => sum + (item.status === "warning" || item.status === "critical" ? item.count : 0),
    0
  );
  return {
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    app: { environment: "preview", version: "web", build: "watchdog-reporter-v1" },
    checks,
    summary: { status: issueCount > 0 ? "warning" : "ok", issueCount }
  };
}

async function sendIfDue() {
  if (!PREVIEW_HOSTS.has(location.hostname) || !navigator.onLine || document.visibilityState === "hidden") return;
  const now = Date.now();
  if (now - getLastSentAt() < REPORT_INTERVAL_MS) return;
  if (now - lastAttemptAt < RETRY_INTERVAL_MS) return;
  lastAttemptAt = now;

  try {
    const response = await fetch(REPORT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(makeReport()),
      cache: "no-store",
      credentials: "same-origin"
    });
    if (response.ok) setLastSentAt(Date.now());
  } catch {
    // Deliberately do not log endpoint details or response bodies.
  }
}

export function startWatchdog() {
  if (started || !PREVIEW_HOSTS.has(location.hostname)) return;
  started = true;

  window.addEventListener("error", (event) => {
    if (event.target && event.target !== window) recordWatchdogEvent("website", "asset_load_error");
    else recordWatchdogEvent("website", "javascript_error");
  }, true);
  window.addEventListener("unhandledrejection", () => {
    recordWatchdogEvent("website", "unhandled_promise_rejection");
  });
  window.addEventListener("offline", () => recordWatchdogEvent("website", "browser_offline"));

  window.setTimeout(sendIfDue, 90000);
  window.setInterval(sendIfDue, RETRY_INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sendIfDue();
  });
}
