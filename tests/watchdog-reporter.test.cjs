"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const handler = require("../api/watchdog/report.js");

const ORIGIN = "https://synctube-preview-git-git-experience-uns-e24308-heroazure65-7335.vercel.app";

function makePayload(overrides = {}) {
  return {
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    app: { environment: "production", version: "web", build: "watchdog-reporter-v1" },
    checks: {
      website: { status: "warning", count: 2, codes: ["javascript_error", "Bad code!", "asset_load_error"], privateDetail: "must-not-persist" },
      player: { status: "ok", count: 0, codes: [] },
      firebase: { status: "ok", count: 0, codes: [] },
      performance: { status: "ok", count: 0, codes: [], durationMs: 2400 },
      pwa: { status: "not_checked", count: 0, codes: [] },
      security: { status: "not_checked", count: 0, codes: [] }
    },
    summary: { status: "ok", issueCount: 0 },
    userId: "private-user-id",
    chatMessage: "private chat content",
    ...overrides
  };
}

function makeRequest(ip, body = makePayload(), origin = ORIGIN) {
  return { method: "POST", headers: { origin, "x-forwarded-for": ip }, body };
}

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test("stores a sanitized preview report without unapproved fields", async () => {
  const previousToken = process.env.WATCHDOG_GITHUB_TOKEN;
  const previousFetch = global.fetch;
  process.env.WATCHDOG_GITHUB_TOKEN = "test-only-token";
  let savedFile = null;
  global.fetch = async (url, options) => {
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/heroazure65-sudo\/SyncTube-Watchdog\/contents\/reports\//);
    assert.equal(options.method, "PUT");
    assert.equal(options.headers.Authorization, "Bearer test-only-token");
    savedFile = JSON.parse(Buffer.from(JSON.parse(options.body).content, "base64").toString("utf8"));
    return { ok: true, status: 201 };
  };

  try {
    const response = makeResponse();
    await handler(makeRequest("198.51.100.201", makePayload()), response);
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.success, true);
    assert.equal(savedFile.app.environment, "preview");
    assert.deepEqual(savedFile.checks.website.codes, ["javascript_error", "asset_load_error"]);
    assert.equal(savedFile.summary.status, "warning");
    assert.equal("userId" in savedFile, false);
    assert.equal("chatMessage" in savedFile, false);
    assert.equal("privateDetail" in savedFile.checks.website, false);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.WATCHDOG_GITHUB_TOKEN;
    else process.env.WATCHDOG_GITHUB_TOKEN = previousToken;
  }
});

test("rejects requests from origins other than the fixed preview hostname", async () => {
  const previousToken = process.env.WATCHDOG_GITHUB_TOKEN;
  const previousFetch = global.fetch;
  process.env.WATCHDOG_GITHUB_TOKEN = "test-only-token";
  let fetchCalls = 0;
  global.fetch = async () => { fetchCalls += 1; return { ok: true }; };

  try {
    const response = makeResponse();
    await handler(makeRequest("198.51.100.202", makePayload(), "https://attacker.example"), response);
    assert.equal(response.statusCode, 403);
    assert.equal(fetchCalls, 0);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.WATCHDOG_GITHUB_TOKEN;
    else process.env.WATCHDOG_GITHUB_TOKEN = previousToken;
  }
});

test("rejects malformed reports and reports when storage is not configured", async () => {
  const previousToken = process.env.WATCHDOG_GITHUB_TOKEN;
  const previousFetch = global.fetch;
  global.fetch = async () => { throw new Error("GitHub should not be called"); };

  try {
    process.env.WATCHDOG_GITHUB_TOKEN = "test-only-token";
    const invalid = makeResponse();
    await handler(makeRequest("198.51.100.203", { schemaVersion: "bad" }), invalid);
    assert.equal(invalid.statusCode, 400);

    delete process.env.WATCHDOG_GITHUB_TOKEN;
    const unconfigured = makeResponse();
    await handler(makeRequest("198.51.100.204"), unconfigured);
    assert.equal(unconfigured.statusCode, 503);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.WATCHDOG_GITHUB_TOKEN;
    else process.env.WATCHDOG_GITHUB_TOKEN = previousToken;
  }
});

test("applies a best-effort per-IP burst limit", async () => {
  const previousToken = process.env.WATCHDOG_GITHUB_TOKEN;
  const previousFetch = global.fetch;
  process.env.WATCHDOG_GITHUB_TOKEN = "test-only-token";
  global.fetch = async () => ({ ok: true, status: 201 });

  try {
    for (let index = 0; index < 12; index += 1) {
      const response = makeResponse();
      await handler(makeRequest("198.51.100.205", makePayload()), response);
      assert.equal(response.statusCode, 201);
    }
    const limited = makeResponse();
    await handler(makeRequest("198.51.100.205", makePayload()), limited);
    assert.equal(limited.statusCode, 429);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.WATCHDOG_GITHUB_TOKEN;
    else process.env.WATCHDOG_GITHUB_TOKEN = previousToken;
  }
});

test("rejects reports outside the allowed timestamp window", async () => {
  const previousToken = process.env.WATCHDOG_GITHUB_TOKEN;
  const previousFetch = global.fetch;
  process.env.WATCHDOG_GITHUB_TOKEN = "test-only-token";
  global.fetch = async () => { throw new Error("GitHub should not be called"); };

  try {
    const stale = makePayload();
    stale.generatedAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const response = makeResponse();
    await handler(makeRequest("198.51.100.206", stale), response);
    assert.equal(response.statusCode, 400);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.WATCHDOG_GITHUB_TOKEN;
    else process.env.WATCHDOG_GITHUB_TOKEN = previousToken;
  }
});
