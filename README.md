# SyncTube

SyncTube is a mobile-first social watch-party app. Friends can discover public rooms, join private rooms by invitation, watch supported media together, chat, and see who is present.

This README describes the **integrated account-and-rooms feature branch**. It is not a statement that these changes are already live in production.

## Current project

- Production website: https://synctube.pntr.dev/
- GitHub repository: https://github.com/heroazure65-sudo/SyncTube
- Firebase project: `schoolfriends-dev`
- Realtime Database: `https://schoolfriends-dev-default-rtdb.asia-southeast1.firebasedatabase.app`
- Client: static HTML, CSS and JavaScript ES modules
- Authentication and data: Firebase Authentication and Realtime Database
- Video: official YouTube IFrame Player API; Instagram content is embed-only

The existing application is being upgraded in place. Do not replace it with a new framework or a fresh app without an explicit project decision.

## Release safety

The integrated work is developed on `feature/integrated-account-rooms-2026-12-02` and reviewed through draft PR #14.

- The production website is not changed by this branch.
- The Firebase Realtime Database rules in this repository have **not** been published to the live Firebase project.
- Do not manually paste or publish the branch's rules until the release has been reviewed and explicitly approved.
- Do not merge PR #14 or deploy to production without explicit owner approval.
- A green emulator test run validates the tested rules and code checks; it does not replace authenticated browser and multi-device testing.

## Account access and approval

All room access is gated by account approval.

1. A person signs in with Google.
2. A first-time account chooses and saves the display name friends will see.
3. The person explicitly presses **Request account approval**.
4. The owner receives an in-app approval request. This is an app notification, not a paid SMS or carrier text message.
5. The owner approves or declines the account in the separate owner administration workspace.
6. Once approved, the account can enter SyncTube without needing a sign-out/sign-in cycle.

Approval is account-level, not room-by-room. A declined account does not receive active membership. The user can submit a new request where the app allows it.

The owner role is privileged and must never be self-assigned by an ordinary client. Preserve the established owner account and its Firebase UID when testing or releasing.

## Rooms

### Public rooms

- Public rooms appear in **New Rooms** for approved accounts.
- The public directory uses a separate, minimal `publicRooms/{roomId}` summary index.
- Public summaries must not expose private room data, participant details, chat, or playback state.
- Joining a public room still requires active account approval.

### Private rooms

- Private rooms do not appear in public discovery.
- A private room can be entered by its owner and accounts explicitly invited to that room.
- Invitation management is restricted to the room owner.
- Only already-approved accounts may be invited.
- Private room metadata and invite lists must remain unreadable to non-invitees.

### Legacy room compatibility

The old room-code join path is retained during the transition so existing rooms are not abruptly stranded. Legacy compatibility must be reviewed carefully before release: a room without a `visibility` field may follow legacy access behavior. Do not remove the old join path until the replacement has been tested against existing production data and a migration plan is approved.

## Navigation and interface

The approved product structure is:

- **Home:** a focused entry point with room creation, discovery, and a current-room shortcut.
- **Rooms:** public discovery and the member's own rooms/invitations. When a room is joined, this destination becomes the **Watch** workspace.
- **Create:** the central room-creation action, available from the desktop rail and mobile bottom navigation.
- **Messages:** private conversations between approved members.
- **People:** room participants and live presence, available from the room context navigation.
- **Profile:** account details, display name, appearance settings, and sign-out.
- **Owner administration:** a separate owner-only workspace for approval requests and member administration.
- **Appearance:** members can choose dark, light, or system-matched theme; the preference is stored locally on their device and does not write to Firebase.

Inside a joined room, **Watch** contains the shared player and two focused panels: **Room chat** and **Queue**. **People** remains a separate room-context destination. Keep these areas distinct rather than stacking every feature into one page. The interface is mobile-first, with a compact five-slot bottom navigation and a desktop navigation rail.

Design direction: clean dark interface, restrained lavender accent, accessible contrast and controls, reduced-motion support, and no unnecessary duplicate actions. Preserve the existing SyncTube logo.

## Playback and media

### YouTube

- Uses the official YouTube IFrame Player API.
- The room host controls shared playback and queue changes.
- Members follow the shared playback state and approximate position.
- Synchronization is not frame-accurate; buffering and network latency can cause small differences.
- Browser autoplay restrictions may require a viewer to tap once to start playback.
- SyncTube does not host or re-stream video and does not remove YouTube ads or bypass YouTube restrictions.

### Instagram

- Public supported Instagram Reel/post URLs may be embedded where Instagram permits it.
- Instagram embeds are **embed-only**. SyncTube does not claim synchronized playback controls for Instagram.
- Validate Instagram hostnames and supported URL paths before embedding.
- Availability depends on Instagram's own embed policies and the post's visibility.

## Presence and room lifecycle

- Presence is tracked per browser tab/session so closing one tab does not incorrectly mark another tab for the same account offline.
- Leaving a room removes the current session and updates room membership indexes.
- If the final participant leaves, the client attempts to close the room and clean its indexes.
- If the owner goes offline while others remain, the app displays a ten-second grace period and then attempts closure.
- Firebase `onDisconnect` can perform configured database writes/removals; it cannot run arbitrary cleanup code. If every browser disappears at once, no client remains to execute delayed cleanup. Guaranteed cleanup in that scenario requires a trusted backend or a later stale-room sweep. This remains a known limitation.

Avoid per-second presence writes. Keep the owner-offline grace-period flow within the agreed low-write budget.

## Database layout (high level)

The current rules and client code use paths including:

- `members/{uid}` — approved account membership and role
- `approvalRequests/{uid}` — account approval request and status
- `rooms/{roomId}` — room data and access controls
- `rooms/{roomId}/access/{uid}` — private-room invitations
- `publicRooms/{roomId}` — minimal public directory summary
- `memberRooms/{uid}/{roomId}` — per-account room index

The room data also contains playback, queue, chat, and presence data. Consult `database.rules.json` for the exact current schema and access conditions. Never weaken the root default-deny rules to make a test pass.

## Security and testing

The feature branch includes Realtime Database security rules and an emulator test suite. The successful GitHub Actions run associated with commit `c6e57aeee8206340f604033a48edab676aecb7fb` completed the static checks and database rules tests.

The suite covers account-gated discovery, approval request ownership, public and private room access, invitation-list permissions, playback permissions, Instagram embed state, chat identity protection, and room closure/presence guards.

Before release, continue testing:

1. Legacy rooms that do not have a `visibility` value.
2. Private invitations for active approved accounts only.
3. Room creation rollback if any index write fails.
4. Room switching, leaving, sign-out, and listener cleanup.
5. Two or more tabs using the same account.
6. Owner online/offline behavior and the ten-second grace period.
7. Google sign-in, approval request, owner approval, and access transition in real browsers.
8. Two-device YouTube synchronization and Instagram embed-only behavior.
9. Public directory privacy and private-room non-disclosure.

Emulator tests do not prove Google OAuth works in a real browser. Real Google sign-in and multi-device checks are still required before release.

## Development

This is a static ES-module application. Serve the repository over HTTP(S); opening `index.html` directly as a local file will not work correctly with browser modules and Firebase.

For example:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`. Local authentication testing requires the appropriate Firebase authorized domain and an enabled Google sign-in provider.

The repository's GitHub Actions workflow runs syntax checks, duplicate HTML ID checks, onboarding wiring checks, database rules validation, and Realtime Database emulator tests.

## Firebase release checklist

Before any production release:

- Confirm the target Firebase project is `schoolfriends-dev`.
- Review the complete database rules diff against the currently published rules.
- Confirm the existing owner UID and owner access are preserved.
- Export/backup the current database data and rules.
- Test rules in the emulator and test the app against a safe staging dataset.
- Confirm the exact production domain and Firebase authorized domains.
- Publish rules only after explicit approval.
- Deploy website code only after rules and code are compatible.
- Keep a tested rollback copy of the previous website and rules.

Never publish Firebase Admin service-account credentials, private keys, or database secrets. The Firebase web configuration is client-side configuration; database security must come from Authentication and Realtime Database rules.

## Android app status

The main app at the repository root is the web/PWA application. A separate editable Android TWA/Gradle project is preserved on branch `android/ghost-app-preview` and in the uploaded `SyncTube-Android-Ghost-App-Preview-Project(1).zip` archive. The shared APK is a packaged launcher, not editable source. The uploaded Dec 2 APK was byte-identical to the earlier uploaded APK; it has not been verified as a build of that exact Gradle branch.

Before producing a replacement APK, verify that the Gradle source builds reproducibly, identify the matching application ID/version and signing configuration, and confirm access to the original signing key. WebView/TWA Google login persistence, app lifecycle, share intents, landscape playback and YouTube playback still need device-level testing. Do not change the package identity or signing key casually, because that can prevent updates from installing over the existing app.

## Cost policy

Keep the project free-first. Do not add paid SMS, paid hosting, paid APIs, or automatic billing fallbacks without explicit approval. Firebase and YouTube free tiers still have quotas and usage limits; free does not mean unlimited.


## Sakura garden visual assets

The preview branch uses a full-viewport Three.js garden scene. The 3D models and HDR sky are loaded from pinned v1 asset URLs rather than copied into this repository. Their publisher lists each asset as **CC0 1.0**; links are retained here for provenance and licence review.

- Cherry Blossom Tree: https://tevy.dev/models/cherry-blossom-tree — 25,042-triangle desktop LOD, with 6,780- and 1,920-triangle lower-detail versions; includes wind vertex data.
- Bright overcast HDR sky: https://tevy.dev/skies/overcast
- Snow-Viewing Stone Lantern: https://tevy.dev/models/snow-viewing-stone-lantern
- Mossy Granite Rocks: https://tevy.dev/models/mossy-rocks
- Moss Tufts: https://tevy.dev/models/moss-tufts
- Granite Stepping Stone 3: https://tevy.dev/models/granite-stepping-stone-3
- Runtime: Three.js 0.186.1, GLTFLoader, KTX2Loader, MeshoptDecoder and UltraHDRLoader.

The scene selects the lowest tree LOD on phones, skips decorative prop models and real-time shadows on mobile, caps the background animation to 24 FPS on mobile, pauses while the page is hidden and respects reduced-motion preferences. If WebGL or model loading fails, the page retains a lightweight static tree-preview background. Model files are fetched from Tevy and Three.js plus its texture transcoder are fetched from jsDelivr, so the 3D scene requires network access; core SyncTube features do not depend on it.
