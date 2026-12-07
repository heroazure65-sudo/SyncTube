import { getFirebaseAdmin } from "../lib/firebase-admin.js";

const ROOM_CODE_PATTERN = /^(?:[A-Z0-9]{6}|[A-Z0-9]{8})$/;
const MAX_MESSAGE_LENGTH = 240;
const CHAT_COOLDOWN_MS = 1200;

function respond(res, status, payload) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.status(status).json(payload);
}

function cleanDisplayName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 32) || "Member";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { error: "Method not allowed." });
  }

  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > 4096) return respond(res, 413, { error: "Request is too large." });
  if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) {
    return respond(res, 415, { error: "Send a JSON request." });
  }

  const authorization = String(req.headers.authorization || "");
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return respond(res, 401, { error: "Sign in again before sending a message." });

  const body = req.body && typeof req.body === "object" ? req.body : {};
  let serializedBody = "";
  try { serializedBody = JSON.stringify(body); } catch { return respond(res, 400, { error: "Invalid request body." }); }
  if (Buffer.byteLength(serializedBody || "", "utf8") > 4096) {
    return respond(res, 413, { error: "Request is too large." });
  }
  const roomCode = String(body.roomCode || "").trim().toUpperCase();
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!ROOM_CODE_PATTERN.test(roomCode)) return respond(res, 400, { error: "The room identifier is invalid." });
  if (!text || text.length > MAX_MESSAGE_LENGTH) {
    return respond(res, 400, { error: `Messages must contain 1–${MAX_MESSAGE_LENGTH} characters.` });
  }

  try {
    const { auth, database } = getFirebaseAdmin();
    const decoded = await auth.verifyIdToken(tokenMatch[1], true);

    if (decoded.email_verified !== true) {
      return respond(res, 403, { error: "Verify your account email before chatting." });
    }

    const uid = decoded.uid;
    const root = database.ref();
    const [memberSnapshot, participantSnapshot, metaSnapshot, accessSnapshot] = await Promise.all([
      root.child(`members/${uid}`).get(),
      root.child(`rooms/${roomCode}/participants/${uid}`).get(),
      root.child(`rooms/${roomCode}/meta`).get(),
      root.child(`rooms/${roomCode}/access/${uid}`).get()
    ]);

    const member = memberSnapshot.val();
    const meta = metaSnapshot.val();
    if (!member || member.active !== true) {
      return respond(res, 403, { error: "Your SyncTube account is not approved or is currently paused." });
    }
    if (participantSnapshot.val() !== true || !meta || meta.status !== "active" ||
        !["public", "private"].includes(meta.visibility)) {
      return respond(res, 403, { error: "Join an active room before sending messages." });
    }
    if (meta.visibility === "private" && meta.ownerUid !== uid && accessSnapshot.val() !== true) {
      return respond(res, 403, { error: "Your invitation to this private room has been removed." });
    }

    let displayName = cleanDisplayName(member.displayName || decoded.name || decoded.email?.split("@")[0]);
    if (member.displayName !== displayName) {
      await root.child(`members/${uid}/displayName`).set(displayName);
    }

    // The timestamp is stored in a server-only path. The browser cannot advance,
    // reset, or delete it because database.rules.json denies all client access.
    const limiterRef = root.child(`chatRateLimits/${uid}`);
    const now = Date.now();
    const transaction = await limiterRef.transaction((current) => {
      const previous = Number(typeof current === "number" ? current : current?.lastSentAt);
      if (Number.isFinite(previous) && previous > 0 && now - previous < CHAT_COOLDOWN_MS) return;
      return { lastSentAt: now };
    }, undefined, false);

    if (!transaction.committed) {
      const previous = Number(transaction.snapshot.val()?.lastSentAt) || now;
      return respond(res, 429, {
        error: "Please wait before sending another message.",
        retryAfterMs: Math.max(100, CHAT_COOLDOWN_MS - (now - previous))
      });
    }

    const role = member.role === "owner" ? "owner" : "member";
    const messageRef = root.child(`rooms/${roomCode}/chat`).push();
    await messageRef.set({
      uid,
      name: displayName,
      role,
      text,
      createdAt: now
    });

    return respond(res, 200, { ok: true, id: messageRef.key, createdAt: now });
  } catch (error) {
    if (error?.code === "auth/id-token-expired" || error?.code === "auth/argument-error" ||
        error?.code === "auth/invalid-id-token" || error?.code === "auth/id-token-revoked") {
      return respond(res, 401, { error: "Your sign-in session expired. Sign in again." });
    }
    if (error?.code === "LAB_PROJECT_MISMATCH" || error?.code === "ADMIN_CREDENTIALS_MISSING" ||
        error?.code === "ADMIN_CREDENTIALS_INVALID" || error?.code === "ADMIN_CREDENTIALS_WRONG_PROJECT") {
      console.error("SyncTube lab chat service configuration error:", error.code);
      return respond(res, 503, { error: "The secure chat service has not been configured for this lab preview yet." });
    }
    console.error("SyncTube chat API request failed:", error);
    return respond(res, 500, { error: "The message could not be sent. Please try again." });
  }
}
