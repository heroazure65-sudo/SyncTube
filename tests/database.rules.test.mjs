import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from "@firebase/rules-unit-testing";
import {
  get,
  push,
  ref,
  remove,
  set,
  update,
  serverTimestamp
} from "firebase/database";

const PROJECT_ID = "demo-synctube";
let environment;

const now = Date.now();
const member = (role = "member", active = true) => ({ active, role, displayName: role === "owner" ? "Room Owner" : "Approved Member", addedBy: "owner-user-2026", createdAt: now });
const meta = (ownerUid, visibility) => ({
  ownerUid,
  ownerName: "Room Owner",
  name: visibility === "public" ? "Public watch party" : "Private watch party",
  createdAt: now,
  visibility,
  status: "active"
});
const playback = () => ({
  provider: "youtube",
  videoId: "abcdefghijk",
  videoTitle: "Test video",
  channelTitle: "Test channel",
  playlistId: "",
  queueIds: "",
  playlistIndex: 0,
  state: "paused",
  positionSec: 0,
  updatedAt: now,
  updatedBy: "owner-user-2026"
});
const directoryEntry = (roomId, visibility) => ({
  roomId,
  name: visibility === "public" ? "Public watch party" : "Private watch party",
  ownerUid: "owner-user-2026",
  ownerName: "Room Owner",
  createdAt: now,
  visibility
});

function databaseFor(uid) {
  return environment.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: true }).database();
}
function pathFor(uid, path) {
  return ref(databaseFor(uid), path);
}

async function assertAllowedStep(label, operation) {
  try {
    await assertSucceeds(operation);
  } catch (error) {
    throw new Error(label + ": " + (error?.message || String(error)));
  }
}
function requestFor(uid) {
  return {
    uid,
    displayName: "Waiting Member",
    email: `${uid}@example.test`,
    status: "pending",
    createdAt: serverTimestamp()
  };
}

before(async () => {
  const rules = await readFile(new URL("../database.rules.json", import.meta.url), "utf8");
  environment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: {
      host: "127.0.0.1",
      port: 9000,
      rules
    }
  });

  await environment.withSecurityRulesDisabled(async (context) => {
    const root = ref(context.database());
    await set(root, {
      members: {
        "owner-user-2026": member("owner", true),
        "member-user-2026": member("member", true),
        "invited-user-2026": member("member", true),
        "outsider-user-26": member("member", true),
        "deactivation-user-2026": member("member", true),
        "paused-user-2026": member("member", false)
      },
      memberDirectory: {
        "owner-user-2026": { displayName: "Room Owner", updatedAt: now },
        "member-user-2026": { displayName: "Member One", updatedAt: now },
        "invited-user-2026": { displayName: "Invited Member", updatedAt: now },
        "outsider-user-26": { displayName: "Outside Member", updatedAt: now }
      },
      publicRooms: {
        PUBLIC01: directoryEntry("PUBLIC01", "public")
      },
      memberRooms: {
        "owner-user-2026": {
          PRIVATE1: directoryEntry("PRIVATE1", "private"),
          PUBLIC01: directoryEntry("PUBLIC01", "public")
        },
        "invited-user-2026": {
          PRIVATE1: directoryEntry("PRIVATE1", "private")
        }
      },
      rooms: {
        PUBLIC01: {
          meta: meta("owner-user-2026", "public"),
          participants: {
            "owner-user-2026": true,
            "member-user-2026": true
          },
          playback: playback()
        },
        PRIVATE1: {
          meta: meta("owner-user-2026", "private"),
          access: { "invited-user-2026": true },
          participants: { "owner-user-2026": true },
          playback: playback()
        },
        OFFLINE1: {
          meta: meta("owner-user-2026", "private"),
          participants: { "member-user-2026": true },
          presence: {
            "member-user-2026": {
              memberTab: { name: "Member One", online: true, seenAt: now }
            }
          },
          playback: playback()
        },
        OFFLINE2: {
          meta: meta("owner-user-2026", "private"),
          participants: { "member-user-2026": true },
          presence: {
            "member-user-2026": {
              memberTab: { name: "Member One", online: true, seenAt: now }
            }
          },
          playback: playback()
        },
        OFFLINE3: {
          meta: meta("owner-user-2026", "private"),
          participants: { "member-user-2026": true },
          presence: {
            "member-user-2026": {
              memberTab: { name: "Member One", online: true, seenAt: now }
            }
          },
          playback: playback()
        },
        LASTLEFT: {
          meta: meta("owner-user-2026", "private"),
          participants: { "member-user-2026": true },
          presence: {
            "member-user-2026": {
              finalTab: { name: "Member One", online: true, seenAt: now }
            }
          },
          playback: playback()
        },
        LEGACY01: {
          meta: {
            ownerUid: "owner-user-2026",
            ownerName: "Room Owner",
            name: "Older room without visibility",
            createdAt: now,
            status: "active"
          },
          participants: {
            "owner-user-2026": true,
            "member-user-2026": true
          },
          playback: playback()
        },
        REVOKE01: {
          meta: meta("owner-user-2026", "private"),
          access: { "invited-user-2026": true },
          participants: {
            "owner-user-2026": true,
            "invited-user-2026": true
          },
          presence: {
            "invited-user-2026": {
              invitedTab: { name: "Invited Member", online: true, seenAt: now }
            }
          },
          playback: playback(),
          chat: {
            msgOne: { uid: "invited-user-2026", name: "Invited Member", text: "Hello", createdAt: now }
          }
        },
        CLOSED01: {
          meta: { ...meta("owner-user-2026", "private"), status: "closed", closedAt: now },
          access: { "invited-user-2026": true },
          participants: {
            "owner-user-2026": true,
            "invited-user-2026": true
          },
          presence: {
            "invited-user-2026": {
              invitedTab: { name: "Invited Member", online: true, seenAt: now }
            }
          },
          ownerPresence: {
            ownerTab: { online: true, seenAt: now }
          },
          playback: playback(),
          chat: {
            msgOne: { uid: "invited-user-2026", name: "Invited Member", text: "Old message", createdAt: now }
          }
        },
        RECONN01: {
          meta: { ...meta("owner-user-2026", "private"), ownerOfflineAt: now - 60000 },
          participants: {
            "owner-user-2026": true,
            "member-user-2026": true
          },
          ownerPresence: {
            ownerTab: { online: true, seenAt: now }
          },
          playback: playback()
        },
        OWNERON1: {
          meta: meta("owner-user-2026", "private"),
          participants: {
            "owner-user-2026": true,
            "member-user-2026": true
          },
          presence: {
            "member-user-2026": {
              memberTab: { name: "Member One", online: true, seenAt: now }
            }
          },
          ownerPresence: {
            ownerTab: { online: true, seenAt: now }
          },
          playback: playback()
        },

      },
      directMessages: {
          "invited-user-2026": {
            "member-user-2026": {
              messages: {
                seedMessage: {
                  uid: "invited-user-2026",
                  name: "Invited Member",
                  text: "Existing conversation",
                  createdAt: now
                }
              }
            }
          }
        }
    });
    const seededThread = await get(ref(context.database(), "directMessages/invited-user-2026/member-user-2026/messages"));
    assert.equal(seededThread.exists(), true, "Direct-message fixture should be present at the canonical root path.");
  });
});

after(async () => {
  if (environment) await environment.cleanup();
});

test("public discovery and approved-member directory require approval", async () => {
  const anonymous = environment.unauthenticatedContext().database();
  await assertFails(get(ref(anonymous, "publicRooms")));
  await assertFails(get(pathFor("paused-user-2026", "publicRooms")));
  await assertSucceeds(get(pathFor("member-user-2026", "publicRooms")));

  await assertFails(get(pathFor("paused-user-2026", "memberDirectory")));
  await assertSucceeds(get(pathFor("member-user-2026", "memberDirectory")));
});

test("approved accounts can update only their own member-directory profile", async () => {
  await assertSucceeds(set(pathFor("member-user-2026", "memberDirectory/member-user-2026"), {
    displayName: "Updated Member",
    updatedAt: serverTimestamp()
  }));
  await assertFails(set(pathFor("member-user-2026", "memberDirectory/invited-user-2026"), {
    displayName: "Impersonated Member",
    updatedAt: serverTimestamp()
  }));
  await assertFails(set(pathFor("pending-user-2026", "memberDirectory/pending-user-2026"), {
    displayName: "Pending Member",
    updatedAt: serverTimestamp()
  }));
});

test("a new account can submit only its own approval request", async () => {
  const pendingUid = "pending-user-2026";
  await assertSucceeds(set(pathFor(pendingUid, `approvalRequests/${pendingUid}`), requestFor(pendingUid)));
  await assertSucceeds(get(pathFor(pendingUid, `approvalRequests/${pendingUid}`)));
  await assertFails(get(pathFor(pendingUid, "approvalRequests")));
  await assertSucceeds(get(pathFor("owner-user-2026", "approvalRequests")));
});

test("only the owner can approve a request and create active membership", async () => {
  const pendingUid = "review-pending-2026";
  await set(pathFor(pendingUid, `approvalRequests/${pendingUid}`), requestFor(pendingUid));

  await assertFails(update(pathFor(pendingUid, `approvalRequests/${pendingUid}`), {
    status: "approved",
    reviewedAt: now,
    reviewedBy: pendingUid
  }));
  await assertFails(set(pathFor(pendingUid, `members/${pendingUid}`), member("member", true)));

  await assertSucceeds(update(pathFor("owner-user-2026", `approvalRequests/${pendingUid}`), {
    status: "approved",
    reviewedAt: serverTimestamp(),
    reviewedBy: "owner-user-2026"
  }));
  await assertSucceeds(set(pathFor("owner-user-2026", `members/${pendingUid}`), {
    active: true,
    role: "member",
    displayName: "Waiting Member",
    addedBy: "owner-user-2026",
    createdAt: serverTimestamp()
  }));
  await assertSucceeds(get(pathFor(pendingUid, `members/${pendingUid}`)));
  await assertFails(set(pathFor(pendingUid, `members/${pendingUid}`), member("owner", true)));
});

test("the exact public room creation sequence is permitted for an approved owner", async () => {
  const owner = "owner-user-2026";
  const roomId = "CRPUB001";
  const entry = {
    roomId,
    name: "Fresh public room",
    ownerUid: owner,
    ownerName: "Room Owner",
    createdAt: now,
    visibility: "public"
  };

  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/meta`), {
    ownerUid: owner,
    ownerName: "Room Owner",
    name: "Fresh public room",
    createdAt: now,
    visibility: "public",
    status: "active"
  }));
  await assertSucceeds(set(pathFor(owner, `memberRooms/${owner}/${roomId}`), entry));
  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/participants/${owner}`), true));
  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/playback`), playback()));
  await assertSucceeds(set(pathFor(owner, `publicRooms/${roomId}`), entry));
});

test("the exact private room creation sequence permits only approved invitees", async () => {
  const owner = "owner-user-2026";
  const invitee = "invited-user-2026";
  const roomId = "CRPRIV01";
  const entry = {
    roomId,
    name: "Fresh private room",
    ownerUid: owner,
    ownerName: "Room Owner",
    createdAt: now,
    visibility: "private"
  };

  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/meta`), {
    ownerUid: owner,
    ownerName: "Room Owner",
    name: "Fresh private room",
    createdAt: now,
    visibility: "private",
    status: "active"
  }));
  await assertSucceeds(set(pathFor(owner, `memberRooms/${owner}/${roomId}`), entry));
  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/access/${invitee}`), true));
  await assertSucceeds(set(pathFor(owner, `memberRooms/${invitee}/${roomId}`), entry));
  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/participants/${owner}`), true));
  await assertSucceeds(set(pathFor(owner, `rooms/${roomId}/playback`), playback()));
  await assertFails(set(pathFor("outsider-user-26", `rooms/${roomId}/participants/outsider-user-26`), true));
});

test("public rooms can be read and joined only by approved accounts", async () => {
  await assertSucceeds(get(pathFor("member-user-2026", "rooms/PUBLIC01/meta")));
  await assertSucceeds(set(pathFor("member-user-2026", "rooms/PUBLIC01/participants/member-user-2026"), true));
  await assertFails(set(pathFor("paused-user-2026", "rooms/PUBLIC01/participants/paused-user-2026"), true));
});

test("private room metadata and joining are limited to invited approved accounts", async () => {
  await assertSucceeds(get(pathFor("invited-user-2026", "rooms/PRIVATE1/meta")));
  await assertFails(get(pathFor("outsider-user-26", "rooms/PRIVATE1/meta")));
  await assertFails(set(pathFor("outsider-user-26", "rooms/PRIVATE1/participants/outsider-user-26"), true));
  await assertSucceeds(set(pathFor("invited-user-2026", "rooms/PRIVATE1/participants/invited-user-2026"), true));
  await assertFails(get(pathFor("paused-user-2026", "rooms/PRIVATE1/meta")));
});

test("legacy rooms without visibility stay private to their existing participants", async () => {
  // The owner and already-joined members retain access to their existing room.
  await assertSucceeds(get(pathFor("owner-user-2026", "rooms/LEGACY01/meta")));
  await assertSucceeds(get(pathFor("member-user-2026", "rooms/LEGACY01/meta")));

  // An existing participant can reassert their membership and reconnect a fresh tab.
  await assertSucceeds(set(pathFor("member-user-2026", "rooms/LEGACY01/participants/member-user-2026"), true));
  await assertSucceeds(set(pathFor("member-user-2026", "rooms/LEGACY01/presence/member-user-2026/legacyTab"), {
    name: "Updated Member", online: true, seenAt: now
  }));
  await assertSucceeds(set(pathFor("member-user-2026", "rooms/LEGACY01/chat/legacyMessage"), {
    uid: "member-user-2026", name: "Updated Member", text: "Existing participant reconnect", createdAt: now
  }));
  await assertSucceeds(update(pathFor("member-user-2026", "rooms/LEGACY01/meta"), { ownerOfflineAt: now }));

  // Missing visibility must never make an old room public or admit a new participant.
  await assertFails(get(pathFor("outsider-user-26", "rooms/LEGACY01/meta")));
  await assertFails(set(pathFor("outsider-user-26", "rooms/LEGACY01/participants/outsider-user-26"), true));
  await assertFails(set(pathFor("outsider-user-26", "rooms/LEGACY01/presence/outsider-user-26/newTab"), {
    name: "Outside Member", online: true, seenAt: now
  }));
  await assertFails(set(pathFor("outsider-user-26", "rooms/LEGACY01/chat/outsideMessage"), {
    uid: "outsider-user-26", name: "Outside Member", text: "Should not join", createdAt: now
  }));
  await assertFails(get(pathFor("paused-user-2026", "rooms/LEGACY01/meta")));
});

test("private invitation lists are room-owner-only while invitees can read their own entry", async () => {
  await assertSucceeds(get(pathFor("owner-user-2026", "rooms/PRIVATE1/access")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/PRIVATE1/access")));
  await assertSucceeds(get(pathFor("invited-user-2026", "rooms/PRIVATE1/access/invited-user-2026")));
  await assertFails(set(pathFor("owner-user-2026", "rooms/PRIVATE1/access/paused-user-2026"), true));
  await assertSucceeds(set(pathFor("owner-user-2026", "rooms/PRIVATE1/access/outsider-user-26"), true));
});
test("room roots are not broad read surfaces", async () => {
  await assertFails(get(pathFor("member-user-2026", "rooms/PUBLIC01")));
  await assertSucceeds(get(pathFor("member-user-2026", "rooms/PUBLIC01/meta")));
  await assertSucceeds(get(pathFor("member-user-2026", "rooms/PUBLIC01/playback")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/PRIVATE1")));
  await assertSucceeds(get(pathFor("invited-user-2026", "rooms/PRIVATE1/meta")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/PRIVATE1/access")));
  await assertSucceeds(get(pathFor("invited-user-2026", "rooms/PRIVATE1/access/invited-user-2026")));
});

test("member room indexes are private to each approved account", async () => {
  await assertSucceeds(get(pathFor("invited-user-2026", "memberRooms/invited-user-2026")));
  await assertFails(get(pathFor("invited-user-2026", "memberRooms/owner-user-2026")));
  await assertSucceeds(get(pathFor("owner-user-2026", "memberRooms/owner-user-2026")));
});

test("only the room host can publish playback, including valid Instagram embeds", async () => {
  const memberPlayback = { ...playback(), updatedBy: "member-user-2026" };
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/playback"), memberPlayback));

  await assertAllowedStep("host publishes valid YouTube playback", set(pathFor("owner-user-2026", "rooms/PUBLIC01/playback"), playback()));
  const instagram = {
    ...playback(),
    provider: "instagram",
    videoId: "",
    videoTitle: "Instagram video",
    channelTitle: "Instagram · Public post",
    playlistId: "",
    queueIds: "",
    playlistIndex: 0,
    positionSec: 0,
    state: "embedded",
    instagramUrl: "https://www.instagram.com/reel/ABC123xyz_/",
    updatedBy: "owner-user-2026"
  };
  await assertAllowedStep("host switches to canonical Instagram playback", set(pathFor("owner-user-2026", "rooms/PUBLIC01/playback"), instagram));
});

test("a member may send a new message but cannot impersonate another account", async () => {
  const database = databaseFor("member-user-2026");
  const good = push(ref(database, "rooms/PUBLIC01/chat"));
  await assertAllowedStep("valid room chat message", set(good, {
    uid: "member-user-2026",
    name: "Updated Member",
    text: "Hello!",
    createdAt: now
  }));

  const forged = push(ref(database, "rooms/PUBLIC01/chat"));
  await assertFails(set(forged, {
    uid: "owner-user-2026",
    name: "Room Owner",
    text: "Forged message",
    createdAt: now
  }));
});

test("room participants can remove stale sessions but cannot remove fresh sessions", async () => {
  const seededAt = Date.now();
  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.database();
    await set(ref(database, "rooms/PUBLIC01/presence/owner-user-2026/staleTab"), {
      name: "Room Owner", online: true, seenAt: seededAt - 181000
    });
    await set(ref(database, "rooms/PUBLIC01/presence/owner-user-2026/freshTab"), {
      name: "Room Owner", online: true, seenAt: seededAt
    });
    await set(ref(database, "rooms/PUBLIC01/ownerPresence/staleOwnerTab"), {
      online: true, seenAt: seededAt - 181000
    });
    await set(ref(database, "rooms/PUBLIC01/ownerPresence/freshOwnerTab"), {
      online: true, seenAt: seededAt
    });
    await set(ref(database, "rooms/PUBLIC01/presence/outsider-user-26"), {
      name: "Outside Member", online: true, seenAt: seededAt - 181000
    });
  });

  await assertSucceeds(remove(pathFor("member-user-2026", "rooms/PUBLIC01/presence/owner-user-2026/staleTab")));
  await assertFails(remove(pathFor("member-user-2026", "rooms/PUBLIC01/presence/owner-user-2026/freshTab")));
  await assertSucceeds(remove(pathFor("member-user-2026", "rooms/PUBLIC01/ownerPresence/staleOwnerTab")));
  await assertFails(remove(pathFor("member-user-2026", "rooms/PUBLIC01/ownerPresence/freshOwnerTab")));
  // Legacy flat presence records can also be pruned when their heartbeat is stale.
  await assertSucceeds(remove(pathFor("member-user-2026", "rooms/PUBLIC01/presence/outsider-user-26")));
});

test("an active participant can start the ten-second owner-offline marker", async () => {
  await assertSucceeds(update(pathFor("member-user-2026", "rooms/OFFLINE1/meta"), {
    ownerOfflineAt: Date.now()
  }));
  await assertFails(update(pathFor("member-user-2026", "rooms/OWNERON1/meta"), {
    ownerOfflineAt: Date.now()
  }));
});

test("the owner-offline close is rejected before ten seconds and allowed afterwards", async () => {
  const metaRef = pathFor("member-user-2026", "rooms/OFFLINE3/meta");
  const marker = Date.now();
  await assertSucceeds(update(metaRef, { ownerOfflineAt: marker }));
  await assertFails(update(metaRef, { status: "closed", closedAt: Date.now() }));
  await new Promise((resolve) => setTimeout(resolve, 10100));
  await assertSucceeds(update(metaRef, { status: "closed", closedAt: Date.now() }));
});

test("a participant cannot close a room while the owner still has a presence session", async () => {
  const session = ref(databaseFor("member-user-2026"), "rooms/OWNERON1/presence/member-user-2026/memberTab");
  await assertSucceeds(remove(session));
  await assertFails(update(pathFor("member-user-2026", "rooms/OWNERON1/meta"), {
    status: "closed",
    closedAt: Date.now()
  }));
});

test("the final participant can close an empty room after removing its last presence session", async () => {
  const session = ref(databaseFor("member-user-2026"), "rooms/LASTLEFT/presence/member-user-2026/finalTab");
  await assertSucceeds(remove(session));
  await assertSucceeds(update(pathFor("member-user-2026", "rooms/LASTLEFT/meta"), {
    status: "closed",
    closedAt: Date.now()
  }));
});


test("room directory rows must exactly mirror canonical metadata", async () => {
  const owner = "owner-user-2026";
  const publicId = "CRPUB002";
  const privateId = "CRPRIV02";
  const publicMeta = {
    ownerUid: owner, ownerName: "Room Owner", name: "Canonical public room",
    createdAt: now, visibility: "public", status: "active"
  };
  const privateMeta = {
    ownerUid: owner, ownerName: "Room Owner", name: "Canonical private room",
    createdAt: now, visibility: "private", status: "active"
  };
  const publicEntry = {
    roomId: publicId, name: publicMeta.name, ownerUid: owner,
    ownerName: publicMeta.ownerName, createdAt: now, visibility: "public"
  };
  const privateEntry = {
    roomId: privateId, name: privateMeta.name, ownerUid: owner,
    ownerName: privateMeta.ownerName, createdAt: now, visibility: "private"
  };

  await assertSucceeds(set(pathFor(owner, `rooms/${publicId}/meta`), publicMeta));
  await assertSucceeds(set(pathFor(owner, `publicRooms/${publicId}`), publicEntry));
  await assertFails(set(pathFor(owner, `publicRooms/${publicId}`), { ...publicEntry, name: "Fake public room" }));
  await assertFails(set(pathFor(owner, `publicRooms/${publicId}`), { ...publicEntry, ownerUid: "outsider-user-26" }));

  await assertSucceeds(set(pathFor(owner, `rooms/${privateId}/meta`), privateMeta));
  await assertSucceeds(set(pathFor(owner, `rooms/${privateId}/access/invited-user-2026`), true));
  await assertSucceeds(set(pathFor(owner, `memberRooms/invited-user-2026/${privateId}`), privateEntry));
  await assertFails(set(pathFor(owner, `memberRooms/outsider-user-26/${privateId}`), privateEntry));
  await assertFails(set(pathFor(owner, `memberRooms/invited-user-2026/${privateId}`), { ...privateEntry, ownerName: "Pretend Owner" }));
  await assertFails(set(pathFor(owner, `memberRooms/invited-user-2026/${publicId}`), publicEntry));
});

test("the owner can remove orphaned public and member directory entries after metadata deletion", async () => {
  const roomId = "ORPHAN01";
  await assertSucceeds(set(pathFor("owner-user-2026", `rooms/${roomId}/meta`), {
    ownerUid: "owner-user-2026", ownerName: "Room Owner", name: "Temporary public room",
    createdAt: now, visibility: "public", status: "active"
  }));
  const entry = {
    roomId, name: "Temporary public room", ownerUid: "owner-user-2026",
    ownerName: "Room Owner", createdAt: now, visibility: "public"
  };
  await assertSucceeds(set(pathFor("owner-user-2026", `publicRooms/${roomId}`), entry));
  await assertSucceeds(set(pathFor("owner-user-2026", `memberRooms/owner-user-2026/${roomId}`), entry));
  await assertSucceeds(remove(pathFor("owner-user-2026", `rooms/${roomId}/meta`)));
  await assertSucceeds(remove(pathFor("member-user-2026", `publicRooms/${roomId}`)));
  await assertSucceeds(remove(pathFor("owner-user-2026", `memberRooms/owner-user-2026/${roomId}`)));
});

test("revoking a private invitation removes access even if the participant bit is stale", async () => {
  await assertSucceeds(get(pathFor("invited-user-2026", "rooms/REVOKE01/meta")));
  await assertSucceeds(get(pathFor("invited-user-2026", "rooms/REVOKE01/playback")));
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/REVOKE01/access/invited-user-2026")));

  await assertFails(get(pathFor("invited-user-2026", "rooms/REVOKE01/meta")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/REVOKE01/playback")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/REVOKE01/chat")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/REVOKE01/presence")));
  await assertFails(get(pathFor("invited-user-2026", "rooms/REVOKE01/participants")));

  // The room owner can clean up the stale participant and presence records.
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/REVOKE01/participants/invited-user-2026")));
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/REVOKE01/presence/invited-user-2026/invitedTab")));
});

test("room visibility cannot be flipped without rebuilding its discovery indexes", async () => {
  await assertFails(update(pathFor("owner-user-2026", "rooms/REVOKE01/meta"), { visibility: "public" }));
  // An owner can still clean a leftover invitation without changing room visibility.
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/REVOKE01/access/invited-user-2026")));
});

test("closed rooms reject new actions but permit owner and session cleanup", async () => {
  const owner = "owner-user-2026";
  await assertFails(set(pathFor(owner, "rooms/CLOSED01/chat/newAfterClose"), {
    uid: owner, name: "Room Owner", text: "Should be blocked", createdAt: now
  }));
  await assertFails(set(pathFor(owner, "rooms/CLOSED01/playback"), playback()));
  await assertFails(set(pathFor(owner, "rooms/CLOSED01/presence/owner-user-2026/newTab"), {
    name: "Room Owner", online: true, seenAt: now
  }));
  await assertFails(set(pathFor(owner, "rooms/CLOSED01/ownerPresence/newOwnerTab"), {
    online: true, seenAt: now
  }));
  await assertSucceeds(remove(pathFor(owner, "rooms/CLOSED01/presence/invited-user-2026/invitedTab")));
  await assertSucceeds(remove(pathFor(owner, "rooms/CLOSED01/ownerPresence/ownerTab")));
  await assertSucceeds(remove(pathFor(owner, "rooms/CLOSED01/chat/msgOne")));
});

test("the owner can clear playback even after their participant record is removed", async () => {
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/PUBLIC01/participants/owner-user-2026")));
  await assertAllowedStep("host publishes valid YouTube playback", set(pathFor("owner-user-2026", "rooms/PUBLIC01/playback"), playback()));
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/PUBLIC01/playback")));
});

test("participants cannot inject closure timestamps or change an existing offline marker", async () => {
  const metaRef = pathFor("member-user-2026", "rooms/OFFLINE2/meta");
  const marker = Date.now();
  await assertSucceeds(update(metaRef, { ownerOfflineAt: marker }));
  await assertFails(update(metaRef, { ownerOfflineAt: marker + 1, closedAt: marker + 1 }));
  await assertFails(update(metaRef, { closedAt: -1 }));
  await assertFails(update(metaRef, { closedAt: Date.now() + 86400000 }));
  await assertFails(update(metaRef, { status: "closed", ownerOfflineAt: marker + 1, closedAt: Date.now() }));
});

test("owner reconnect clears the stale marker while live owner presence blocks participant closure", async () => {
  const ownerMeta = pathFor("owner-user-2026", "rooms/RECONN01/meta");
  const memberMeta = pathFor("member-user-2026", "rooms/RECONN01/meta");
  await assertFails(update(memberMeta, { status: "closed", closedAt: Date.now() }));
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/RECONN01/meta/ownerOfflineAt")));
  await assertFails(update(memberMeta, { ownerOfflineAt: Date.now() }));
  await assertSucceeds(remove(pathFor("owner-user-2026", "rooms/RECONN01/ownerPresence/ownerTab")));
  await assertSucceeds(update(memberMeta, { ownerOfflineAt: Date.now() }));
});

test("approval request resubmission cannot forge review fields and owner cannot alter applicant identity", async () => {
  const pendingUid = "resubmit-user-2026";
  const requestRef = `approvalRequests/${pendingUid}`;
  await assertAllowedStep("applicant creates initial approval request", set(pathFor(pendingUid, requestRef), requestFor(pendingUid)));
  await assertAllowedStep("owner rejects pending approval request", update(pathFor("owner-user-2026", requestRef), {
    status: "rejected", reviewedAt: serverTimestamp(), reviewedBy: "owner-user-2026"
  }));

  await assertFails(set(pathFor(pendingUid, requestRef), {
    ...requestFor(pendingUid), reviewedAt: now, reviewedBy: "owner-user-2026"
  }));
  await assertAllowedStep("applicant resubmits rejected request", set(pathFor(pendingUid, requestRef), requestFor(pendingUid)));

  await assertFails(update(pathFor("owner-user-2026", requestRef), {
    displayName: "Changed by owner", status: "approved",
    reviewedAt: serverTimestamp(), reviewedBy: "owner-user-2026"
  }));
  await assertFails(update(pathFor("owner-user-2026", requestRef), {
    status: "approved", reviewedAt: serverTimestamp(), reviewedBy: "member-user-2026"
  }));
  await assertAllowedStep("owner approves unchanged resubmitted request", update(pathFor("owner-user-2026", requestRef), {
    status: "approved", reviewedAt: serverTimestamp(), reviewedBy: "owner-user-2026"
  }));
});

test("the active owner cannot deactivate, demote or delete their own owner membership", async () => {
  await assertFails(update(pathFor("owner-user-2026", "members/owner-user-2026"), { active: false }));
  await assertFails(update(pathFor("owner-user-2026", "members/owner-user-2026"), { role: "member" }));
  await assertFails(remove(pathFor("owner-user-2026", "members/owner-user-2026")));
  await assertSucceeds(update(pathFor("owner-user-2026", "members/deactivation-user-2026"), { active: false }));
});

test("chat, presence and direct messages use the sender's current display name", async () => {
  const memberChat = push(ref(databaseFor("member-user-2026"), "rooms/PUBLIC01/chat"));
  await assertFails(set(memberChat, {
    uid: "member-user-2026", name: "Room Owner", text: "Name spoof", createdAt: now
  }));
  const memberPresence = ref(databaseFor("member-user-2026"), "rooms/PUBLIC01/presence/member-user-2026/freshTab");
  await assertFails(set(memberPresence, {
    name: "Room Owner", online: true, seenAt: now
  }));

  await assertAllowedStep("read canonical DM path", get(pathFor("member-user-2026", "directMessages/invited-user-2026/member-user-2026/messages")));
  // Reading an empty reversed path discloses no messages; writes remain canonical-only.
  await assertFails(get(pathFor("outsider-user-26", "directMessages/invited-user-2026/member-user-2026/messages")));
  const canonicalDm = push(ref(databaseFor("member-user-2026"), "directMessages/invited-user-2026/member-user-2026/messages"));
  await assertAllowedStep("canonical direct message", set(canonicalDm, {
    uid: "member-user-2026", name: "Updated Member", text: "Hello privately", createdAt: now
  }));
  const reversedDm = push(ref(databaseFor("member-user-2026"), "directMessages/member-user-2026/invited-user-2026/messages"));
  await assertFails(set(reversedDm, {
    uid: "member-user-2026", name: "Updated Member", text: "Split thread", createdAt: now
  }));
  const selfDm = push(ref(databaseFor("member-user-2026"), "directMessages/member-user-2026/member-user-2026/messages"));
  await assertFails(set(selfDm, {
    uid: "member-user-2026", name: "Updated Member", text: "To myself", createdAt: now
  }));
});

test("whitespace-only strings are rejected from user-visible text fields", async () => {
  await assertFails(set(pathFor("member-user-2026", "memberDirectory/member-user-2026"), {
    displayName: "   ", updatedAt: serverTimestamp()
  }));
  await assertFails(set(pathFor("member-user-2026", "memberDirectory/member-user-2026"), {
    displayName: "Updated\nMember", updatedAt: serverTimestamp()
  }));
  await assertFails(set(pathFor("member-user-2026", "memberDirectory/member-user-2026"), {
    displayName: "Member\tTwo", updatedAt: serverTimestamp()
  }));


  await assertFails(set(pathFor("owner-user-2026", "rooms/BLANK001/meta"), {
    ownerUid: "owner-user-2026", ownerName: "Room Owner", name: "   ",
    createdAt: now, visibility: "public", status: "active"
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/chat/blankMessage"), {
    uid: "member-user-2026", name: "Updated Member", text: "   ", createdAt: now
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/chat/controlMessage"), {
    uid: "member-user-2026", name: "Updated Member", text: "   ", createdAt: now
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/chat/carriageMessage"), {
    uid: "member-user-2026", name: "Updated Member", text: "   ", createdAt: now
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/presence/member-user-2026/blankTab"), {
    name: "   ", online: true, seenAt: serverTimestamp()
  }));
  const dm = push(ref(databaseFor("member-user-2026"), "directMessages/invited-user-2026/member-user-2026/messages"));
  await assertFails(set(dm, {
    uid: "member-user-2026", name: "Updated Member", text: "   ", createdAt: now
  }));
});

test("approval requests require a plausible email address", async () => {
  const uid = "bad-email-user-2026";
  await assertFails(set(pathFor(uid, `approvalRequests/${uid}`), {
    uid, displayName: "New Member", email: "not-an-email",
    status: "pending", createdAt: now
  }));
});

test("playback rejects fractional queue indexes and stale Instagram metadata", async () => {
  const owner = "owner-user-2026";
  await assertFails(set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), queueIds: "abcdefghijk,lmnopqrstuv", playlistIndex: 1.5
  }));
  await assertFails(set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), positionSec: 604801
  }));
  await assertAllowedStep("host publishes an in-range fractional playback position", set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), positionSec: 604799.5
  }));

  await assertFails(set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), provider: "instagram", state: "embedded",
    instagramUrl: "https://www.instagram.com/reel/Abc123/",
    videoId: "abcdefghijk", videoTitle: "Old YouTube title",
    channelTitle: "Old YouTube channel"
  }));
  await assertAllowedStep("host publishes canonical Instagram playback", set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), provider: "instagram", state: "embedded",
    instagramUrl: "https://www.instagram.com/reel/Abc123/",
    videoId: "", videoTitle: "Instagram video",
    channelTitle: "Instagram · Public post",
    playlistId: "", queueIds: "", playlistIndex: 0, positionSec: 0
  }));
});

test("Instagram share URL variants remain safe and accepted", async () => {
  const owner = "owner-user-2026";
  await assertAllowedStep("host publishes a normalized Instagram share URL", set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), provider: "instagram", state: "embedded",
    instagramUrl: "https://instagram.com/reel/Abc123/?igsh=abc_123",
    videoId: "", videoTitle: "Instagram video",
    channelTitle: "Instagram · Public post",
    playlistId: "", queueIds: "", playlistIndex: 0, positionSec: 0
  }));
  await assertFails(set(pathFor(owner, "rooms/PUBLIC01/playback"), {
    ...playback(), provider: "instagram", state: "embedded",
    instagramUrl: "https://evilinstagram.com/reel/Abc123/?igsh=abc_123",
    videoId: "", videoTitle: "Instagram video",
    channelTitle: "Instagram · Public post",
    playlistId: "", queueIds: "", playlistIndex: 0, positionSec: 0
  }));
});

test("timestamps are integers and room close markers match lifecycle state", async () => {
  await assertFails(set(pathFor("owner-user-2026", "rooms/FRACT001/meta"), {
    ownerUid: "owner-user-2026", ownerName: "Room Owner", name: "Fractional timestamp",
    createdAt: now + 0.5, visibility: "private", status: "active"
  }));
  await assertFails(set(pathFor("owner-user-2026", "rooms/STATE001/meta"), {
    ownerUid: "owner-user-2026", ownerName: "Room Owner", name: "Active with closed marker",
    createdAt: now, visibility: "private", status: "active", closedAt: now
  }));
  await assertFails(set(pathFor("owner-user-2026", "rooms/STATE002/meta"), {
    ownerUid: "owner-user-2026", ownerName: "Room Owner", name: "Closed without marker",
    createdAt: now, visibility: "private", status: "closed"
  }));

  await assertFails(update(pathFor("member-user-2026", "memberDirectory/member-user-2026"), {
    updatedAt: Date.now() + 0.5
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/presence/member-user-2026/fractionalTab"), {
    name: "Updated Member", online: true, seenAt: Date.now() + 0.5
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/chat/fractionalTimestamp"), {
    uid: "member-user-2026", name: "Updated Member", text: "Fractional timestamp", createdAt: now + 0.5
  }));
  await assertFails(set(pathFor("owner-user-2026", "rooms/PUBLIC01/playback"), {
    ...playback(), updatedAt: now + 0.5
  }));
  await assertFails(update(pathFor("member-user-2026", "rooms/OFFLINE2/meta"), {
    ownerOfflineAt: now + 0.5
  }));
});

test("timestamp fields reject negative and implausibly future values", async () => {
  await assertFails(set(pathFor("member-user-2026", "memberDirectory/member-user-2026"), {
    displayName: "Member One", updatedAt: Date.now() + 86400000
  }));
  await assertFails(set(pathFor("member-user-2026", "rooms/PUBLIC01/presence/member-user-2026/futureTab"), {
    name: "Member One", online: true, seenAt: -1
  }));
  const futureChat = push(ref(databaseFor("member-user-2026"), "rooms/PUBLIC01/chat"));
  await assertFails(set(futureChat, {
    uid: "member-user-2026", name: "Member One", text: "Future timestamp", createdAt: Date.now() + 86400000
  }));
});
