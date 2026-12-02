"use strict";

const admin = require("firebase-admin");
const { onValueDeleted } = require("firebase-functions/v2/database");
const { logger } = require("firebase-functions");

admin.initializeApp({
  databaseURL: "https://schoolfriends-dev-default-rtdb.asia-southeast1.firebasedatabase.app"
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs only when the final owner-presence session disappears.
 * It waits ten seconds without polling Firebase. The transaction then checks
 * the room's current ownerPresence atomically; a returning owner cancels closure.
 *
 * The complete lifecycle uses at most three RTDB operations:
 *   1) one metadata update to publish ownerOfflineAt;
 *   2) one atomic transaction to close the room after ten seconds;
 *   3) one multi-location update to remove public/private directory entries.
 */
exports.closeRoomAfterOwnerLeaves = onValueDeleted(
  {
    ref: "/rooms/{roomId}/ownerPresence",
    instance: "schoolfriends-dev-default-rtdb",
    region: "asia-southeast1",
    retry: true,
    maxInstances: 3,
    timeoutSeconds: 60
  },
  async (event) => {
    const roomId = event.params.roomId;
    if (!roomId || !/^[A-Z0-9]{6,16}$/.test(roomId)) return;

    const db = admin.database();
    // One RTDB write starts the shared countdown for every current/new room viewer.
    await db.ref(`rooms/${roomId}/meta`).update({ ownerOfflineAt: Date.now() });

    await wait(10_000);

    const roomRef = db.ref(`rooms/${roomId}`);
    let roomBeforeClose = null;

    const result = await roomRef.transaction((room) => {
      if (!room || !room.meta || room.meta.status !== "active") return;

      const ownerSessions = room.ownerPresence || {};
      const ownerStillOnline = Object.values(ownerSessions).some(
        (session) => session && session.online === true
      );

      // A session may have been recreated during the grace period.
      if (ownerStillOnline) return;

      roomBeforeClose = room;
      return null;
    }, undefined, false);

    // If the transaction observed a live owner, leave the room untouched.
    // A missing room is treated as already closed, so directory cleanup can retry.
    const roomStillExists = result.snapshot.exists();
    if (roomStillExists) return;

    const cleanup = roomBeforeClose || {};
    const userIds = new Set([
      cleanup.meta?.ownerUid,
      ...Object.keys(cleanup.participants || {}),
      ...Object.keys(cleanup.access || {})
    ].filter(Boolean));

    const updates = {
      [`publicRooms/${roomId}`]: null
    };
    for (const uid of userIds) {
      updates[`memberRooms/${uid}/${roomId}`] = null;
    }

    await db.ref().update(updates);
    logger.info("Closed SyncTube room after owner-offline grace period", {
      roomId,
      ownerUid: cleanup.meta?.ownerUid || null,
      transactionCommitted: result.committed,
      directoryEntriesRemoved: userIds.size + 1
    });
  }
);
