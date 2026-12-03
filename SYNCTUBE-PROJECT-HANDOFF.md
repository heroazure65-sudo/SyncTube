# SyncTube — Master Project Handoff
**Updated:** 2 December 2026  
**Purpose:** Durable product, architecture, design, and delivery record. This consolidates decisions recoverable from the retained project history and inspected repository. It is not a verbatim transcript of every chat.

---

## 1. Product north star

SyncTube is a social watch-party space. Approved members discover public rooms, create private rooms for selected accounts, watch shared media together, chat, manage queues, and stay connected through the website or Android app.

**This is the existing SyncTube being finished—not a new app being rebuilt from zero.** Preserve the working video experience, Firebase identity system, established brand, production domain, and current Android app while replacing the parts of room creation and access that no longer fit the vision.

**Product promise:** one shared moment, with the right people, without room codes or confusing access steps.

### Non-negotiable decisions
- Keep the production website and identity. Do not casually replace the hosting setup or change the domain.
- Production: https://synctube.pntr.dev/
- Preserve the existing SyncTube logo. The axolotl is the mascot/companion, not a reason to redraw the established logo.
- Google sign-in remains the primary account path.
- Manual owner approval is mandatory before an account can use SyncTube rooms.
- Public rooms are discoverable only to approved SyncTube members.
- Private rooms are hidden from public discovery and accessible only to invited, approved accounts and the owner.
- Remove human-facing room codes, copy-code controls, code-based join forms, and code-sharing instructions.
- Keep the service free-first. No SMS provider, paid messaging vendor, auto-upgrade, surprise usage charge, or paid AI fallback.
- Do not publish Firebase rules or touch production deployment without explicit user approval.
- A preview deployment marked READY proves build completion, not sign-in, room permissions, or device playback.
- Do not rewrite stable YouTube playback code when a focused fix or UI refactor will do.

---

## 2. Recovered project history

The retained history spans the early watch-party prototype, SchoolFriends/Firebase reuse, brand and Android work, deployment troubleshooting, media bugs, and the recent room-system redesign. This is the useful decision history in order.

### A. Original watch-party foundation
- SyncTube began as a private invite-room watch party.
- Core behavior: one shared YouTube playback state per room. The host selects media, manages the shared queue, and controls play/pause/seek/episode changes. Other members follow the host.
- Each viewer's browser loads media from YouTube using the official YouTube IFrame Player API. SyncTube does not host or re-stream video bytes.
- Firebase Realtime Database stores room metadata, membership, presence, chat, and compact playback state.
- The latest desired behavior keeps a shared queue and one shared playback model. Do not reintroduce independent playback modes unless explicitly requested.

### B. Account access and Firebase
- Google sign-in is the intended primary login.
- The current Firebase project is schoolfriends-dev, reused after issues with the older SyncTube Firebase setup.
- Authentication domain: schoolfriends-dev.firebaseapp.com
- Realtime Database: https://schoolfriends-dev-default-rtdb.asia-southeast1.firebasedatabase.app
- The owner membership record gates approval and room creation. Regular members must be approved before entering any room.
- The previous flow asked new users to save a display name and share their Firebase UID manually. Replace that with a first-class approval request and owner inbox.
- Google authentication verifies the Google account, not a person's real-world/legal identity.

### C. Brand and Android experience
- The user chose an axolotl as SyncTube's mascot and explicitly preferred it over an owl.
- The brand should feel welcoming and lively, not childish or noisy.
- The user wants an installable Android experience without browser chrome, awkward URL bars, zoom/popup issues, and with a landscape watch screen.
- YouTube's Android Share action should send a video or playlist into SyncTube where supported by the installed app/share target.
- Current build to preserve: SyncTube-Axolotl-Intro(1).apk. It is a Trusted Web Activity-style launcher for the production website, with a native launcher activity and bundled intro/mascot assets. It is not evidence of a separate fully native SyncTube client.
- The backup ZIP contains older APK outputs, not an editable Android Studio/Gradle project. An APK alone is a built artifact, not a maintainable source project.

### D. Deployment and recovery
- Keep production URL https://synctube.pntr.dev/.
- Vercel is an isolated preview/testing environment, not a reason to replace the production host.
- Previous recovery/build regressions left visible-but-unclickable controls and login failures. Preserve working snapshots and validate the complete app after changes.
- The user wants backups and a careful security/glitch/UI-side-effect review before production uploads.
- The user previously said not to use Cloudflare for this project unless they explicitly ask again.

### E. Latest startup and playback findings
- A malformed regular expression in extractInstagramUrl() stopped the ES module parsing, so startup and event handlers did not run. The regex has been corrected on the current fix branch.
- Google sign-in is now wired through defensive event binding. Preview build is READY, but real sign-in and playback still require device testing.
- Recent screenshots show PERMISSION_DENIED when sharing Instagram content and updating room playback.
- A key cause is that the live rules supplied by the user were stricter than the old branch rules and rejected the added provider and instagramUrl playback fields; the old $other deny-by-default validation blocked those fields. The playback state also needed to accept embedded for Instagram embeds.
- Fix rules and client payload together. Do not hide the error toast or pretend Instagram supports synchronized YouTube-style transport.

### F. Recent room redesign decisions
The user requested:
1. Every room has Public or Private visibility.
2. Public rooms appear in a New Rooms discovery area.
3. Only approved SyncTube members can see and join public rooms.
4. Private rooms are absent from public discovery. The owner invites specific, already-approved accounts.
5. Remove room-code sharing and code-based joining.
6. When the owner goes offline, current members see a departure message and the URL of the media that was playing. A ten-second grace period follows, then the room should close.
7. When everyone leaves, including the owner, the room should shut down.
8. Avoid polling or Firebase writes every second. The user asked for no more than three extra Firebase calls during the ten-second grace period.

Notification clarification: by “SMS” the user meant app-style push notifications like Instagram, not real SMS. The admin's SyncTube Android app should receive an alert only when a new account submits an approval request—not on every repeat login. No paid SMS service.

---

## 3. Current repository and development state

### Canonical locations
- GitHub repo: heroazure65-sudo/SyncTube
- Production: https://synctube.pntr.dev/
- Firebase project: schoolfriends-dev
- Auth domain: schoolfriends-dev.firebaseapp.com
- RTDB: https://schoolfriends-dev-default-rtdb.asia-southeast1.firebasedatabase.app

### Startup/playback fix
- Branch: fix/google-login-module-parse-2026-12-02
- Latest verified commit: 01f36c3746b3d3b266a89670073576d620e4f712
- Preview alias: https://synctube-preview-git.vercel.app/
- Vercel reports the preview deployment READY. This verifies build completion only—not sign-in, Firebase rules, playback, or room authorization on the owner's phone.
- Draft PR #11 contains startup/Google sign-in work. Keep it separate from the larger room redesign until integration is understood.

### Final experience design concept
- Branch: design/final-room-experience-2026-12-02
- Base: fix commit 01f36c3746b3d3b266a89670073576d620e4f712
- This branch contains a standalone final-design-preview.html prototype. It is for visual review and interaction exploration only; it is not connected to Firebase and does not replace index.html or app.js.
- Do not merge the concept branch to production simply to inspect it.

### Existing app files
- index.html: app shell, auth screens, navigation, room modal, player, settings sheets.
- styles.css: responsive design system and layout.
- app.js: ES-module logic, Firebase Auth/RTDB, screens, rooms, media parsing, YouTube IFrame API, Instagram embed, chat, queue, presence.
- firebase-config.js: public Firebase Web configuration.
- database.rules.json: repository copy of RTDB rules; not guaranteed to match the currently published live rules.
- sw.js: PWA service worker for app-shell caching and share-target behavior. It currently has no Firebase Messaging registration or push/notificationclick handlers.
- manifest.webmanifest: PWA manifest with a share target for URLs/text/title.

---

## 4. Final product information architecture

Keep navigation small and distinct. Global navigation should not repeat room-only functions.

### Global navigation
1. **Home** — personal watch space, current/recent rooms, one clear Create Room action, and a small preview of public rooms.
2. **New Rooms** — public room discovery. Only Public rooms appear here, and only approved members may read the directory.
3. **My Rooms** — rooms created by the member, joined rooms, and private invitations addressed to that member's account.
4. **Profile** — account details, appearance, notification preferences, sign out.
5. **Create** — prominent action available from Home and mobile navigation.

### Contextual room navigation
When inside a room, show room-scoped tabs:
- **Watch** — shared player and current media.
- **Queue / Library** — room playlist/queue and adding media.
- **Chat** — this room's conversation.
- **People** — participants, presence, and owner-only invitation/member actions.

Do not expose Watch, Queue, Chat, and People as duplicate global destinations in a crowded mobile nav. They are parts of the current room.

### Owner tools
- Put approval requests and room-management tools in an owner-only area, accessible from a notification bell/inbox and owner menu.
- Do not show owner controls as fake actions to normal members.
- New approvals should be countable without forcing the owner to search through a guest list.

### Mobile navigation
Preferred five-slot navigation:
**Home | New Rooms | Create (center action) | My Rooms | Profile**

The room's Watch/Queue/Chat/People tabs appear inside the room view. Desktop can use a sidebar with the same global destinations and a contextual current-room section.

---

## 5. Final visual direction

### Principles
- Mobile-first, fast to understand, comfortable on a small phone.
- Dark charcoal/navy surfaces by default, with readable text and quiet borders.
- One restrained violet/lavender primary accent. Green is for online/success; red for destructive/error states; amber for warnings.
- Keep surfaces solid. Avoid generic purple-to-cyan gradients, excessive glows, glassmorphism, and decorative visual noise.
- Preserve the existing logo and axolotl identity. The mascot can appear in the intro, empty states, and small brand moments; it must not displace the main product content.
- Clear hierarchy, compact cards, sensible whitespace, readable tap targets, keyboard/focus support, and reduced-motion support.
- Never put every feature on one page. Each important action has one obvious home.
- Avoid repeating the same action across several cards and navigation areas.

### Screen intent
- **Sign-in:** one primary Google sign-in action; explain that first-time accounts require owner approval.
- **Pending approval:** display name/profile summary, Request Approval action/status, sign-out. Do not ask users to copy/share UIDs manually.
- **Home:** active room/continue watching, create room, public room previews, pending private invitations, recent rooms.
- **New Rooms:** live public room list; name, host, current media, member count, category/tags when real, and Join action. No private-room metadata.
- **My Rooms:** Created / Joined / Invitations.
- **Create Room:** name and Public/Private selector. Public: appears in New Rooms and any approved member may join. Private: hidden; only selected approved accounts may join. Show account picker only for Private.
- **Watch:** room name and visibility, host/member identity, one responsive player, host-only transport controls, small presence preview, clear Queue/Chat/People navigation. Support landscape fullscreen on mobile.
- **Queue:** one shared source of truth; host manages queue; viewers inspect it. Distinguish YouTube media from Instagram embed-only media.
- **Chat:** room conversation and clear composer.
- **People:** online/present members and owner-only invitation management.
- **Approval inbox:** name, Google email, avatar when available, request time, Approve/Reject. Do not expose request details to other members.
- **Profile:** identity, theme (System/Dark/Light), push preference, sign out.

### Axolotl intro
Preserve the current intro concept and mascot assets. Keep it brief and lightweight; logo stays unchanged. A short connected/ready state is fine. Do not autoplay audio unexpectedly; provide mute. Haptics only after a valid user gesture and where supported.

---

## 6. Approval and notification flow

### Access lifecycle
1. User taps Continue with Google.
2. Firebase Auth signs the user in.
3. If members/{uid} is active, enter SyncTube normally.
4. Otherwise show pending access and let the user submit an approval request.
5. Create one approvalRequests/{uid} record with status pending, display name, authenticated email, requested time, and optional public profile photo URL.
6. Only the owner can read the complete pending inbox and approve/reject.
7. On approval, owner creates/updates members/{uid} as active member and marks the request approved.
8. The requester sees the updated status. Rejection never grants room permission.
9. Notify the admin only when a new request is created. Do not notify on every login.

### Security invariants
- The client can request membership but cannot approve itself.
- A user reads only their own request/status.
- Only owner reads all requests and changes approval status.
- Never trust a client-supplied role, active, or approval flag.
- Validate request UID against auth.uid; bound all string fields.
- Prevent duplicate requests and alerts. Repeat sign-in must not spam the admin.

### Push notification constraints
- The desired alert is a SyncTube Android app push notification, not SMS.
- Firebase Cloud Messaging is a no-cost Firebase product. However, sending a push from a trusted server normally requires backend code. Cloud Functions are a separate billing/plan consideration. Do not claim no-cost with no conditions if the selected design requires Blaze or a billing account.
- Never put service-account credentials or FCM server credentials in app.js, index.html, a service worker, or the public repository.
- The current APK is TWA-style and the repository service worker has no FCM logic. Android's TrustedWebActivityService is the supported mechanism for attributing notifications from an associated web scope to the installed TWA app, but the current APK's configuration must be checked before promising notification-shade behavior.
- Preferred investigation: Web Push/FCM in the PWA service worker plus correct TWA notification association, retaining the existing Android wrapper if supported. Native APK changes may be required if the current TWA setup does not support app-attributed notifications.
- Build the approval inbox/realtime status separately from background push so approval still works while the app is open. Background push must not be faked by a toast.
- No paid SMS and no automatic billing consent.

---

## 7. Public/private room architecture

### Logical data model
- members/{uid} — approved account membership and role.
- approvalRequests/{uid} — pending/approved/rejected membership requests.
- publicRooms/{roomId} — sanitized directory summary for active Public rooms only.
- rooms/{roomId}/meta — authoritative room name, owner UID, visibility, lifecycle/status, timestamps.
- rooms/{roomId}/participants/{uid} — actual room membership.
- rooms/{roomId}/invites/{uid} — private room invitation addressed to an approved account.
- rooms/{roomId}/playback — shared media/provider/queue/player state.
- rooms/{roomId}/chat/{messageId} — room messages.
- rooms/{roomId}/presence/{uid}/{sessionId} — one presence record per account/device-tab session.
- notifications/{adminUid}/{notificationId} — trusted notification inbox data, if used.
- pushTokens/{uid}/{tokenId} — device/web-push registration data, with scoped writes and revocation.

### Public room rules
- Active approved members may read the public directory.
- Pending users cannot read it.
- Directory records contain only display-safe summary information. Never put private invitation data in the public index.
- Self-join is allowed only while a room is public and active and the user is approved.
- Remove/close the directory entry when the room closes.

### Private room rules
- Private rooms never appear in publicRooms.
- Only the owner, an existing participant, or the specifically invited account can read allowed room metadata.
- Only the owner creates/revokes invites.
- Invite target must already be an approved member.
- Invite target may join only when a valid invite exists.
- A room code, secret URL, client-side hidden button, or guessed database key is not authorization.
- Firebase Security Rules—not just UI hiding—must enforce privacy.

### Internal room ID
A random database key is fine. It is an internal identifier, not a human-facing room code. Never display, copy, or treat it as a shareable credential.

---

## 8. Room lifecycle and Firebase call budget

### Desired behavior
- When owner disconnects, current clients receive the lifecycle event, show an owner-departed dialog, and display the URL of media that was playing.
- Start one local ten-second grace timer. Do not write a countdown to Firebase every second.
- If owner reconnects within grace, cancel timer and resume if that is the chosen behavior.
- At timeout, close the room and remove its public listing atomically where possible.
- When the last participant leaves, close the room; do not leave a dead public room in discovery.

### Media URL in departure dialog
- YouTube video: https://www.youtube.com/watch?v={videoId}
- YouTube playlist: include playlist ID and current video where available.
- Instagram: use the normalized instagramUrl.
- No media playing: clearly state there was no current media link.
- Dialog should let members copy/open the final URL. Do not imply Instagram has YouTube-style synchronized controls.

### Event-driven call budget
- Register a server-side onDisconnect operation before marking a session online.
- Listen to lifecycle/presence events rather than polling.
- Run a local timer per connected client.
- Use a transaction/claim only if required to stop competing clients closing at once.
- Use one multi-location update for closure and public index removal where rules allow.
- Instrument the implementation and verify no more than the requested three extra Firebase operations are performed over the ten-second grace period. Clarify whether the count includes writes, transactions, and listener traffic before measuring.

### Critical platform limitation
Realtime Database onDisconnect can write/remove data after a client disconnects, but it does not run arbitrary cleanup code. If every client disappears at once, no browser remains to run the ten-second timer. RTDB does not automatically delete arbitrary room trees after a TTL. Guaranteed closure after all devices vanish requires trusted server-side cleanup or a later stale-room sweep. Do not promise impossible client-only behavior.
- Free-first client behavior can close while at least one client remains connected and mark stale rooms for cleanup on a later app/directory visit.
- Guaranteed server-side delayed cleanup is a separate design requiring backend deployment and billing/plan review.

---

## 9. Media behavior

### YouTube
- Use the official YouTube IFrame Player API.
- One shared playback state per room.
- Host controls play/pause/seek/next/previous and queue mutations.
- Viewers follow shared state. Small drift from buffering and latency is expected; do not claim frame-perfect synchronization.
- Some browsers require a user gesture before playback.
- Do not bypass ads, embedding restrictions, copyright controls, or access restrictions.

### Instagram
- Parse and normalize public Reel/post URLs.
- Use supported Instagram embeds.
- Instagram embeds do not expose the same synchronized transport controls as the YouTube player. Show an honest embedded-media state and do not show fake play/pause sync controls.
- Store/validate provider=instagram, instagramUrl, and embedded state.
- Validate the Instagram hostname/path; do not accept arbitrary URLs.
- Keep YouTube and Instagram capabilities distinct.

### Queue/Library
- Keep existing queue/media parsing logic where valid; redesign the screen.
- Host-only add/remove/reorder/select operations.
- Shared queue changes are authorized only for room host.
- Avoid giant empty placeholder blocks and duplicate import forms.

---

## 10. Android/PWA plan

- Preserve the current APK as baseline until a replacement passes device tests.
- Current app is a TWA-style shell pointing to the production website, not proof of a full native client.
- Current sw.js handles app-shell caching and PWA share behavior. It currently has no Firebase Messaging registration, push handler, or notification-click routing.
- PWA manifest already supports a share target for title/text/URL from Android share flows.
- Check whether the TWA Android manifest includes the notification service association needed for app-attributed notifications. Do not assume the current APK has it.
- If native source changes are necessary, obtain/recover the Android Studio/Gradle project. An APK alone is not editable source.
- Test persistent login, notification permissions, background push, opening the approval page from a notification, share-to-SyncTube, portrait navigation, and landscape watch mode on the actual Android device.
- Preserve intro/mascot assets and app identity. Do not introduce Chrome URL bar or different branding.

---

## 11. Rules implementation requirements

The current repository rules file is not guaranteed to match the live rules. Treat live rules supplied by the owner as the comparison baseline and create a complete new rules file for the new data model.

Before publication:
1. Model every read/write for owner, approved member, invited member, pending user, and unauthenticated user.
2. Keep root access denied.
3. Pending users create/read only their own request, never membership.
4. Only owner approves/rejects, invites, and changes membership.
5. Public discovery is readable only by approved members.
6. Private room metadata/content is not readable by unrelated approved members.
7. Invite checks are enforced at participant creation.
8. Host-only playback/queue writes include provider-specific payload validation.
9. Presence is limited to a participant's own sessions; onDisconnect cleanup remains possible.
10. Validate chat length, provider, YouTube IDs, Instagram canonical URL, state, timestamps, and allowed fields.
11. Check parent read/write inheritance carefully; broad parent permissions can override child expectations.
12. Test with Firebase Emulator / RTDB rules tests using representative identities.

Never publish the new rules to the live database without explicit owner approval.

---

## 12. Quality gates and acceptance tests

### Authentication
- New Google account signs in and submits exactly one approval request.
- Owner receives one new-request event, not one per repeat login.
- User cannot self-approve or set own role/active.
- Owner sees request in the inbox.
- Approve grants member access; reject denies room access.
- Existing approved members can sign in repeatedly without returning to pending.
- Popup/mobile sign-in works and errors are visible and useful.

### Public/private rooms
- Approved member creates Public room; it appears in New Rooms.
- Pending user cannot read New Rooms.
- Approved unrelated member can discover and join a Public room.
- Private room is absent from directory.
- Invited approved account can see and join Private room.
- Uninvited approved account cannot read private metadata, playback, chat, presence, or participants.
- Revoked invite stops future joining; removal of already joined members is handled by explicit policy.
- No user-facing room code remains anywhere.

### Playback and permissions
- Host loads YouTube video/playlist and manages shared queue.
- Members see shared playback and can use the one-tap autoplay overlay where needed.
- Host shares Instagram URL; room stores valid provider metadata and embed URL.
- Instagram does not falsely expose YouTube sync transport.
- No PERMISSION_DENIED in valid approved scenarios.
- Unauthorized access is blocked by rules, not just hidden UI.

### Presence and shutdown
- Multiple tabs/devices under one UID remain present correctly.
- Normal leave cleans only that session and removes membership presence when the last session exits.
- Owner-offline event shows media URL and ten-second grace to connected members.
- Reconnect behavior is deterministic.
- At timeout, one close operation wins and the public listing disappears.
- Last participant departure closes room while a client remains available.
- Abrupt all-device shutdown is documented and covered by backend/stale-sweep strategy.
- No per-second Firebase polling or countdown writes; measure against the requested call budget.

### UI and Android
- Layout works on common phone widths and desktop.
- No duplicated actions or single-page feature dumping.
- Dark is default; System/Light remain options.
- Reduced motion and keyboard/focus accessibility work.
- Android player supports fullscreen/landscape sensibly.
- Current APK opens the canonical website.
- Push/share behavior is tested on the installed app, not just desktop browser.

### Release discipline
- Create a working branch from the last known-good commit.
- Preserve backups before refactors.
- Use Vercel preview, not production.
- Test build, auth, room access, player, chat, rules, and device behavior.
- Keep build READY and functional test status separate.
- Open a draft PR for review.
- Merge/publish Firebase rules/production only after explicit owner approval.

---

## 13. Deferred work

### SyncGPT
- Desired assistant behavior is mention-only; it responds when mentioned, not as an unsolicited room participant.
- Provider strategy is free-first, with no automatic paid fallback or auto-charge.
- Providers previously considered: Inception, Gemini, Groq, Cloudflare. Prioritize free volume/tokens/availability, not a paid “maximum” setting.
- Do not start until core auth/room/video is reliable.

### Firebase A/B/C failover
- User proposed A for authentication, B for main rooms/video state, C for backup/fallback. The refined plan is C→B and C also backing up A; user selected both backup and failover approaches.
- This is not a simple client-side URL swap. UID identity, membership authorization, sessions, room writes, replication freshness, and conflict handling require a deliberate design.
- Defer until the single-project core model is stable.

---

## 14. Next implementation sequence

1. Review the isolated final-design-preview.html and freeze the visual information architecture.
2. Preserve existing YouTube playback code; create a separate room-model feature branch.
3. Implement approval requests and owner inbox, removing manual UID sharing.
4. Create the new RTDB schema and complete rules. Test in emulator before live publication.
5. Implement Public/Private room creation, public discovery, account invitations, and remove room-code UX.
6. Implement presence/lifecycle and the ten-second owner-departure flow within the Firebase call budget. Document all-clients-disconnected limitations.
7. Redesign actual app screens incrementally: Home, New Rooms, My Rooms, Create Room, contextual room tabs, approvals, profile.
8. Fix rules for YouTube and Instagram payloads and repeat device tests.
9. Implement free-first push after validating TWA notification association and trusted sender architecture.
10. Test Android login persistence, push, share target, fullscreen/landscape. Rebuild APK only if necessary and only from a source project.
11. After core is stable, revisit SyncGPT and A/B/C failover.

**Working rule:** ship one coherent, testable slice at a time. Never trade the working app for an unverified full rewrite.
