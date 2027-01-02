"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const handler = require("../api/watchdog/report.js");

const HOSTNAME = "synctube-preview-git-git-experience-uns-e24308-heroazure65-7335.vercel.app";
const ORIGIN = "https://" + HOSTNAME;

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
    turnstileToken: "single-use-test-proof",
    userId: "private-user-id",
    chatMessage: "private chat content",
    ...overrides
  };
}

function makeRequest(ip, body = makePayload(), origin = ORIGIN) {
  return { method: "POST", headers: { origin, "x-real-ip": ip, "x-forwarded-for": ip }, body };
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

function setSecrets() {
  const previous = {
    github: process.env.WATCHDOG_GITHUB_TOKEN,
    turnstile: process.env.TURNSTILE_SECRET_KEY
  };
  process.env.WATCHDOG_GITHUB_TOKEN = "test-only-github-token";
  process.env.TURNSTILE_SECRET_KEY = "test-only-turnstile-secret";
  return () => {
    if (previous.github === undefined) delete process.env.WATCHDOG_GITHUB_TOKEN;
    else process.env.WATCHDOG_GITHUB_TOKEN = previous.github;
    if (previous.turnstile === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = previous.turnstile;
  };
}

function mockVerifiedFetch(onStored) {
  return async (url, options) => {
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      const sent = JSON.parse(options.body);
      assert.equal(sent.secret, "test-only-turnstile-secret");
      assert.equal(sent.response, "single-use-test-proof");
      return {
        ok: true,
        json: async () => ({ success: true, hostname: HOSTNAME, action: "synctube_watchdog" })
      };
    }
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/heroazure65-sudo\/SyncTube-Watchdog\/contents\/reports\//);
    assert.equal(options.method, "PUT");
    assert.equal(options.headers.Authorization, "Bearer test-only-github-token");
    const stored = JSON.parse(Buffer.from(JSON.parse(options.body).content, "base64").toString("utf8"));
    onStored?.(stored);
    return { ok: true, status: 201 };
  };
}

test("stores a sanitized preview report only after valid Turnstile verification", async () => {
  const restoreSecrets = setSecrets();
  const previousFetch = global.fetch;
  let savedFile = null;
  let calls = 0;
  global.fetch = async (...args) => {
    calls += 1;
    return mockVerifiedFetch((stored) => { savedFile = stored; })(...args);
  };

  try {
    const response = makeResponse();
    await handler(makeRequest("198.51.100.201", makePayload()), response);
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.success, true);
    assert.equal(calls, 2);
    assert.equal(savedFile.app.environment, "preview");
    assert.deepEqual(savedFile.checks.website.codes, ["javascript_error", "asset_load_error"]);
    assert.equal(savedFile.summary.status, "warning");
    assert.equal("userId" in savedFile, false);
    assert.equal("chatMessage" in savedFile, false);
    assert.equal("turnstileToken" in savedFile, false);
    assert.equal("privateDetail" in savedFile.checks.website, false);
  } finally {
    global.fetch = previousFetch;
    restoreSecrets();
  }
});

test("rejects requests from origins other than the fixed preview hostname", async () => {
  const restoreSecrets = setSecrets();
  const previousFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => { fetchCalls += 1; return { ok: true }; };

  try {
    const response = makeResponse();
    await handler(makeRequest("198.51.100.202", makePayload(), "https://attacker.example"), response);
    assert.equal(response.statusCode, 403);
    assert.equal(fetchCalls, 0);
  } finally {
    global.fetch = previousFetch;
    restoreSecrets();
  }
});

test("rejects invalid Turnstile proof without writing to GitHub", async () => {
  const restoreSecrets = setSecrets();
  const previousFetch = global.fetch;
  let githubCalls = 0;
  global.fetch = async (url) => {
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      return { ok: true, json: async () => ({ success: false, hostname: HOSTNAME, action: "synctube_watchdog" }) };
    }
    githubCalls += 1;
    return { ok: true };
  };

  try {
    const response = makeResponse();
    await handler(makeRequest("198.51.100.207"), response);
    assert.equal(response.statusCode, 403);
    assert.equal(githubCalls, 0);
  } finally {
    global.fetch = previousFetch;
    restoreSecrets();
  }
});

test("rejects malformed reports and fails closed when protection or storage is unconfigured", async () => {
  const restoreSecrets = setSecrets();
  const previousFetch = global.fetch;
  global.fetch = async () => { throw new Error("External services should not be called"); };

  try {
    const invalid = makeResponse();
    await handler(makeRequest("198.51.100.203", { schemaVersion: "bad" }), invalid);
    assert.equal(invalid.statusCode, 400);

    delete process.env.TURNSTILE_SECRET_KEY;
    const noProtection = makeResponse();
    await handler(makeRequest("198.51.100.208"), noProtection);
    assert.equal(noProtection.statusCode, 503);

    process.env.TURNSTILE_SECRET_KEY = "test-only-turnstile-secret";
    delete process.env.WATCHDOG_GITHUB_TOKEN;
    const noStorage = makeResponse();
    await handler(makeRequest("198.51.100.204"), noStorage);
    assert.equal(noStorage.statusCode, 503);
  } finally {
    global.fetch = previousFetch;
    restoreSecrets();
  }
});

test("applies a best-effort per-IP burst limit", async () => {
  const restoreSecrets = setSecrets();
  const previousFetch = global.fetch;
  global.fetch = mockVerifiedFetch();

  try {
    for (let index = 0; index < 12; index += 1) {
      const response = makeResponse();
      await handler(makeRequest("198.51.100.205"), response);
      assert.equal(response.statusCode, 201);
    }
    const limited = makeResponse();
    await handler(makeRequest("198.51.100.205"), limited);
    assert.equal(limited.statusCode, 429);
  } finally {
    global.fetch = previousFetch;
    restoreSecrets();
  }
});

test("rejects reports outside the allowed timestamp window", async () => {
  const restoreSecrets = setSecrets();
  const previousFetch = global.fetch;
  global.fetch = async () => { throw new Error("External services should not be called"); };

  try {
    const stale = makePayload();
    stale.generatedAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const response = makeResponse();
    await handler(makeRequest("198.51.100.206", stale), response);
    assert.equal(response.statusCode, 400);
  } finally {
    global.fetch = previousFetch;
    restoreSecrets();
  }
});
