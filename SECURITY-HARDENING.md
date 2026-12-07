# SyncTube security hardening — isolated lab

This branch is intentionally locked to the **SyncTube-Security-Lab** Firebase project. The Admin SDK helper refuses any other project ID or database URL so that the lab API cannot accidentally be pointed at production.

## Changes in this branch

- Room metadata without an explicit `visibility` value is no longer readable through a compatibility fallback. Joining requires an active room with an explicit `public` or `private` visibility. Private-room entry requires an invitation record.
- Browser clients can no longer create or promote owner records. Existing owners can retain their own owner role, but cannot change their own active state or alter another owner's role. Ordinary member approval remains available from the owner console.
- Members can set only their own canonical display name after approval. Chat and presence names are checked against that profile. Removing a private-room invitation revokes reads of metadata, participants, playback, chat, and presence even when a stale participant flag remains.
- Browser clients cannot write chat messages or manipulate the chat limiter. Chat messages now go through `/api/chat-message`, which verifies the Firebase ID token, verified email, active membership, room participation, room status, and display name.
- The API uses an RTDB transaction at `/chatRateLimits/{uid}` to apply a server-side 1.2-second cooldown across rooms. It re-checks the current invitation for private rooms, so stale participant records do not retain chat access.
- Presence uses Firebase push IDs and is capped at eight sessions per account per room.
- Owner approval now writes membership and request status in one atomic multi-location update.
- Vercel security headers are added. A strict Content Security Policy is deliberately not included yet because the app embeds Google sign-in, YouTube, and Instagram; CSP needs a separate report-only rollout and browser validation.

## Required lab-only Vercel environment variables

Configure these as **Preview** environment variables for the isolated lab deployment only:

- `FIREBASE_PROJECT_ID` = `synctube-security-lab`
- `FIREBASE_DATABASE_URL` = `https://synctube-security-lab-default-rtdb.asia-southeast1.firebasedatabase.app`
- `FIREBASE_SERVICE_ACCOUNT_JSON` = the complete service-account JSON for the isolated lab project, stored as a secret

The service account must belong to `synctube-security-lab` and have only the privileges needed to verify Firebase ID tokens and write/read the lab Realtime Database. The API and local owner-grant helper both refuse a production project or database URL. Do not use a production service account. Do not put the JSON key in Git, the browser bundle, chat, or a public issue.

Until these Preview variables are configured, the API intentionally returns HTTP 503 and chat sending remains unavailable in the lab preview. Direct browser writes remain denied. This is fail-closed behavior.

## First owner and later owner grants

The Firebase Console bootstrap remains the safe first-owner path: sign in to the lab app, copy the UID, and create `/members/{uid}` using the trusted Firebase Console. The in-app owner console can approve ordinary members, but cannot grant an owner role.

For a later owner grant, use the Admin SDK only from a trusted local machine. The guarded helper is:

```sh
FIREBASE_PROJECT_ID=synctube-security-lab \
FIREBASE_DATABASE_URL=https://synctube-security-lab-default-rtdb.asia-southeast1.firebasedatabase.app \
FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account", "...":"..."}' \
npm run grant-owner -- <FIREBASE_UID> synctube-security-lab
```

Keep the service-account JSON out of shell history where possible; prefer an environment manager or a protected local `.env` file that is never committed. Verify the target UID and project before running the command.

## Tests

Use Node.js 22 or newer (Firebase Admin Node SDK 14 requires Node.js 22+). The repository pins compatible version ranges for Firebase Admin 14.5.1, Rules Unit Testing 6.0.0, and Firebase CLI 15.38.1. Install dependencies, then run:

```sh
npm install
npm run test:rules
```

The test command starts the Realtime Database Emulator and checks pending-user denial, legacy-room denial, public/private joining, owner promotion denial, self-profile boundaries, direct chat denial, presence session limits, and directory name integrity.

## Deployment boundary

This branch targets the lab preview only. Do not copy these rules or deploy this branch to the production Firebase project until its project-specific configuration, existing legacy room records, service-account setup, and full regression results have been reviewed separately.
