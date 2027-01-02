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
        "staff-user-2026": member("staff", true),
        "outsider-user-26": member("member", true),
        "paused-user-2026": member("member", false)
      },
      memberDirectory: {
        "owner-user-2026": { displayName: "Room Owner", updatedAt: now },
        "member-user-2026": { displayName: "Member One", updatedAt: now },
        "invited-user-2026": { displayName: "Invited Member", updatedAt: now },
        "staff-user-2026": { displayName: "Staff Member", updatedAt: now },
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
        }
      }
    });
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
    updatedAt: serverTimestamp(),
    nameChangedAt: serverTimestamp()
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
    createdAt: serverTimestamp(),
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
    createdAt: serverTimestamp(),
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

  await assertSucceeds(set(pathFor("owner-user-2026", "rooms/PUBLIC01/playback"), playback()));
  const instagram = {
    ...playback(),
    provider: "instagram",
    videoId: "",
    videoTitle: "Instagram Reel",
    channelTitle: "Instagram",
    state: "embedded",
    instagramUrl: "https://www.instagram.com/reel/ABC123xyz_/",
    updatedBy: "owner-user-2026"
  };
  await assertSucceeds(set(pathFor("owner-user-2026", "rooms/PUBLIC01/playback"), instagram));
});

test("a member may send a new message but cannot impersonate another account", async () => {
  const database = databaseFor("member-user-2026");
  const good = push(ref(database, "rooms/PUBLIC01/chat"));
  await assertSucceeds(set(good, {
    uid: "member-user-2026",
    name: "Member One",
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

test("an active participant can start the ten-second owner-offline marker", async () => {
  await assertSucceeds(update(pathFor("member-user-2026", "rooms/OFFLINE1/meta"), {
    ownerOfflineAt: Date.now()
  }));
  await assertFails(update(pathFor("member-user-2026", "rooms/OWNERON1/meta"), {
    ownerOfflineAt: Date.now()
  }));
});

test("the owner-offline close is rejected before ten seconds and allowed afterwards", async () => {
  const metaRef = pathFor("member-user-2026", "rooms/OFFLINE2/meta");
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

test("regular account can reserve three fixed room slots but no fourth slot", async () => {
  const uid="member-user-2026";
  await assertSucceeds(set(pathFor(uid,`ownedRooms/${uid}/slot1`),"ROOMONE1"));
  await assertSucceeds(set(pathFor(uid,`ownedRooms/${uid}/slot2`),"ROOMTWO2"));
  await assertSucceeds(set(pathFor(uid,`ownedRooms/${uid}/slot3`),"ROOMTHRE3"));
  await assertFails(set(pathFor(uid,`ownedRooms/${uid}/slot4`),"ROOMFOUR4"));
  await assertFails(set(pathFor(uid,`ownedRooms/${uid}/extra_ROOMFOUR4`),"ROOMFOUR4"));
});

test("owner may create a scheduled room and approved members can discover its metadata", async () => {
  const owner="owner-user-2026",roomId="SCHED001",scheduledAt=Date.now()+3600000;
  await assertSucceeds(set(pathFor(owner,`rooms/${roomId}/meta`),{
    ownerUid:owner,ownerName:"Room Owner",name:"Scheduled Room",createdAt:serverTimestamp(),
    visibility:"public",status:"scheduled",roomType:"scheduled",scheduledAt
  }));
  await assertSucceeds(set(pathFor(owner,`publicRooms/${roomId}`),{
    roomId,name:"Scheduled Room",ownerUid:owner,ownerName:"Room Owner",createdAt:now,
    visibility:"public",status:"scheduled",roomType:"scheduled",scheduledAt
  }));
  await assertSucceeds(get(pathFor("member-user-2026",`rooms/${roomId}/meta`)));
});

test("only the owner may manually close a scheduled room", async () => {
  const owner="owner-user-2026",roomId="SCHED002",scheduledAt=Date.now()+3600000;
  await assertSucceeds(set(pathFor(owner,`rooms/${roomId}/meta`),{
    ownerUid:owner,ownerName:"Room Owner",name:"Scheduled Room",createdAt:serverTimestamp(),
    visibility:"private",status:"scheduled",roomType:"scheduled",scheduledAt
  }));
  await assertFails(update(pathFor("invited-user-2026",`rooms/${roomId}/meta`),{
    status:"closed",closedAt:Date.now()
  }));
});

test("regular members must reserve an ownership slot before creating room metadata", async () => {
  const uid="invited-user-2026",roomId="MEMBR001";
  await assertFails(set(pathFor(uid,`rooms/${roomId}/meta`),{
    ownerUid:uid,ownerName:"Member One",name:"Member Room",createdAt:serverTimestamp(),
    visibility:"public",status:"active",roomType:"live",ownedSlot:"slot1"
  }));
  await assertSucceeds(set(pathFor(uid,`ownedRooms/${uid}/slot1`),roomId));
  await assertSucceeds(set(pathFor(uid,`rooms/${roomId}/meta`),{
    ownerUid:uid,ownerName:"Member One",name:"Member Room",createdAt:serverTimestamp(),
    visibility:"public",status:"active",roomType:"live",ownedSlot:"slot1"
  }));
});

test("scheduled rooms allow only their owner into the pre-start lobby", async () => {
  const uid="owner-user-2026",roomId="SCHED003",scheduledAt=Date.now()+3600000;
  await assertSucceeds(set(pathFor(uid,`rooms/${roomId}/meta`),{
    ownerUid:uid,ownerName:"Room Owner",name:"Scheduled Lobby",createdAt:serverTimestamp(),
    visibility:"public",status:"scheduled",roomType:"scheduled",scheduledAt
  }));
  await assertSucceeds(set(pathFor(uid,`rooms/${roomId}/participants/${uid}`),true));
  await assertFails(set(pathFor("member-user-2026",`rooms/${roomId}/participants/member-user-2026`),true));
});

test("staff may close a scheduled room but cannot change its owner", async () => {
  const owner="owner-user-2026",staff="staff-user-2026",roomId="SCHED004",scheduledAt=Date.now()+3600000;
  await assertSucceeds(set(pathFor(owner,`rooms/${roomId}/meta`),{
    ownerUid:owner,ownerName:"Room Owner",name:"Scheduled Staff Test",createdAt:serverTimestamp(),
    visibility:"public",status:"scheduled",roomType:"scheduled",scheduledAt
  }));
  await assertSucceeds(update(pathFor(staff,`rooms/${roomId}/meta`),{
    status:"closed",closedAt:Date.now()
  }));
  await assertFails(update(pathFor(staff,`rooms/${roomId}/meta`),{
    ownerUid:staff,status:"closed",closedAt:Date.now()
  }));
});
