import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { get, ref, remove, set } from "firebase/database";

const projectId = "demo-synctube-security-lab";
const roomCode = "ABCDEFGH";
let testEnv;

function room(visibility = "public", overrides = {}) {
  return {
    ownerUid: "owner",
    ownerName: "Owner",
    name: "Test room",
    createdAt: Date.now(),
    visibility,
    status: "active",
    ...overrides
  };
}

async function seed(data) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await set(ref(context.database(), "/"), data);
  });
}

function userDb(uid, claims = {}) {
  return testEnv.authenticatedContext(uid, claims).database();
}

before(async () => {
  const rules = await readFile(new URL("./database.rules.json", import.meta.url), "utf8");
  testEnv = await initializeTestEnvironment({ projectId, database: { rules } });
});

beforeEach(async () => {
  await testEnv.clearDatabase();
});

after(async () => {
  await testEnv?.cleanup();
});

test("pending account cannot read room metadata or create participation", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      pending: { active: false, role: "member", displayName: "Pending" }
    },
    rooms: { [roomCode]: { meta: room() } }
  });
  const db = userDb("pending");
  await assertFails(get(ref(db, `rooms/${roomCode}/meta`)));
  await assertFails(set(ref(db, `rooms/${roomCode}/participants/pending`), true));
});

test("approval request requires a verified matching email claim", async () => {
  await seed({
    members: {
      pending: { active: false, role: "member", displayName: "Pending" }
    }
  });
  const payload = {
    uid: "pending",
    displayName: "Pending",
    email: "pending@example.test",
    status: "pending",
    createdAt: Date.now()
  };
  const unverifiedDb = userDb("pending", { email: "pending@example.test", email_verified: false });
  await assertFails(set(ref(unverifiedDb, "approvalRequests/pending"), payload));

  const mismatchedDb = userDb("pending", { email: "different@example.test", email_verified: true });
  await assertFails(set(ref(mismatchedDb, "approvalRequests/pending"), payload));

  const verifiedDb = userDb("pending", { email: "pending@example.test", email_verified: true });
  await assertSucceeds(set(ref(verifiedDb, "approvalRequests/pending"), payload));
});

test("ordinary member cannot read another member's private membership record", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    }
  });
  const db = userDb("alice");
  await assertSucceeds(get(ref(db, "members/alice")));
  await assertFails(get(ref(db, "members/owner")));
});

test("legacy room without visibility cannot be read or joined through a fallback", async () => {
  const legacyMeta = {
    ownerUid: "owner",
    ownerName: "Owner",
    name: "Old room",
    createdAt: Date.now(),
    status: "active"
  };
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    },
    rooms: { [roomCode]: { meta: legacyMeta } }
  });
  const db = userDb("alice");
  await assertFails(get(ref(db, `rooms/${roomCode}/meta`)));
  await assertFails(set(ref(db, `rooms/${roomCode}/participants/alice`), true));
});

test("approved member can join a public room, but not a private room without access", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    },
    rooms: {
      [roomCode]: { meta: room("public") },
      ZYXWVU23: { meta: room("private") }
    }
  });
  const db = userDb("alice");
  await assertSucceeds(set(ref(db, `rooms/${roomCode}/participants/alice`), true));
  await assertFails(set(ref(db, "rooms/ZYXWVU23/participants/alice"), true));
});

test("invited approved member can read and join a private room", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    },
    rooms: {
      [roomCode]: { meta: room("private"), access: { alice: true } }
    }
  });
  const db = userDb("alice");
  await assertSucceeds(get(ref(db, `rooms/${roomCode}/meta`)));
  await assertSucceeds(set(ref(db, `rooms/${roomCode}/participants/alice`), true));
});

test("revoking an invitation removes access even while an old participant flag remains", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    },
    rooms: {
      [roomCode]: {
        meta: room("private"),
        participants: { alice: true },
        playback: {
          provider: "youtube", videoId: "abcdefghijk", videoTitle: "Test", channelTitle: "Channel",
          playlistId: "", queueIds: "", playlistIndex: 0, state: "paused",
          positionSec: 0, updatedAt: Date.now(), updatedBy: "owner"
        }
      }
    }
  });
  const db = userDb("alice");
  await assertFails(get(ref(db, `rooms/${roomCode}/meta`)));
  await assertFails(get(ref(db, `rooms/${roomCode}/playback`)));
  await assertFails(get(ref(db, `rooms/${roomCode}/chat`)));
  await assertFails(set(ref(db, `rooms/${roomCode}/presence/alice/99999999999999999999`), {
    name: "Alice", online: true, seenAt: Date.now()
  }));
  await assertFails(set(ref(db, `rooms/${roomCode}/meta/ownerOfflineAt`), Date.now()));
});

test("owner can grant member access but cannot create or promote another owner", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    }
  });
  const db = userDb("owner");
  await assertSucceeds(set(ref(db, "members/bob"), {
    active: true, role: "member", displayName: "Bob", addedBy: "owner", createdAt: Date.now()
  }));
  await assertFails(set(ref(db, "members/alice"), {
    active: true, role: "owner", displayName: "Alice", addedBy: "owner", createdAt: Date.now()
  }));
  await assertFails(set(ref(db, "members/alice/role"), "owner"));
  await assertFails(set(ref(db, "members/owner/role"), "member"));
});

test("member can update only their own canonical display name, not role or active status", async () => {
  await seed({
    members: {
      owner: { active: true, role: "owner", displayName: "Owner" },
      alice: { active: true, role: "member", displayName: "Alice" }
    }
  });
  const db = userDb("alice");
  await assertSucceeds(set(ref(db, "members/alice/displayName"), "Alice New"));
  await assertFails(set(ref(db, "members/alice/role"), "owner"));
  await assertFails(set(ref(db, "members/alice/active"), false));
});

test("chat cannot be written directly by a browser client", async () => {
  await seed({
    members: { alice: { active: true, role: "member", displayName: "Alice" } },
    rooms: { [roomCode]: { meta: room(), participants: { alice: true } } }
  });
  const db = userDb("alice");
  await assertFails(set(ref(db, `rooms/${roomCode}/chat/message1`), {
    uid: "alice", name: "Alice", text: "Hello", createdAt: Date.now()
  }));
});

test("presence is name-bound and capped at eight sessions per account", async () => {
  const sessions = {};
  for (let i = 0; i < 8; i += 1) {
    const id = String(i).padStart(20, "0");
    sessions[id] = { name: "Alice", online: true, seenAt: Date.now() };
  }
  await seed({
    members: { alice: { active: true, role: "member", displayName: "Alice" } },
    rooms: { [roomCode]: { meta: room(), participants: { alice: true }, presence: { alice: sessions } } }
  });
  const db = userDb("alice");
  await assertFails(set(ref(db, `rooms/${roomCode}/presence/alice/99999999999999999999`), {
    name: "Alice", online: true, seenAt: Date.now()
  }));
  const firstSessionId = "00000000000000000000";
  await assertSucceeds(remove(ref(db, `rooms/${roomCode}/presence/alice/${firstSessionId}`)));
  await assertFails(set(ref(db, `rooms/${roomCode}/presence/alice/88888888888888888888`), {
    name: "Someone Else", online: true, seenAt: Date.now()
  }));
});

test("member directory cannot publish a name different from canonical membership", async () => {
  await seed({
    members: { alice: { active: true, role: "member", displayName: "Alice" } }
  });
  const db = userDb("alice");
  await assertFails(set(ref(db, "memberDirectory/alice"), {
    displayName: "Owner", updatedAt: Date.now()
  }));
  await assertSucceeds(set(ref(db, "memberDirectory/alice"), {
    displayName: "Alice", updatedAt: Date.now()
  }));
});
