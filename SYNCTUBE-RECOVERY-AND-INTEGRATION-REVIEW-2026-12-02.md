# SyncTube — Recovery, Design and Integration Review
**Review date:** 2 December 2026  
**Purpose:** Preserve the project decisions, inspected asset/version record, integration work and remaining release gates for future SyncTube sessions.

> **History scope:** This is a careful reconstruction from retained conversation context, the project handoff, Git history, approved design branch, uploaded files and current source. It is not a verbatim export of all 32 historical chat transcripts. Where a point is not directly verifiable from source or retained context, it is identified as a limitation rather than presented as fact.

---

## 1. Product identity and non-negotiable decisions

SyncTube is the existing social watch-party app. It must be completed and improved, not rewritten from scratch.

- Production site: https://synctube.pntr.dev/
- GitHub repository: https://github.com/heroazure65-sudo/SyncTube
- Firebase project: `schoolfriends-dev`
- Firebase Auth domain: `schoolfriends-dev.firebaseapp.com`
- Realtime Database: `https://schoolfriends-dev-default-rtdb.asia-southeast1.firebasedatabase.app`
- Core stack: static HTML/CSS/JavaScript ES modules, Firebase Auth, Firebase Realtime Database, YouTube IFrame Player API and PWA service worker.
- Preserve the existing SyncTube logo, production domain, Firebase identity and working YouTube playback.
- Axolotl is the selected mascot; the owl direction was rejected. The mascot complements the existing logo and does not replace it.
- Dark, mobile-first visual direction with restrained lavender accent. Avoid generic AI gradients, excessive glass panels, clutter and repeated controls.
- Free-first. Do not add real SMS, paid messaging, paid Cloud Functions, automatic paid fallback or surprise charges.
- Do not merge this branch, deploy to production or publish rules to the live Firebase database without explicit user approval.

## 2. Reconstructed history across the retained conversations

The retained project history covers the following phases. This is a decision and incident summary, not a word-for-word transcript of every chat.

### Early SyncTube foundation
- The first product was a private invite-room watch party using Firebase and the official YouTube player.
- Room state, membership, presence, chat and shared playback lived in Realtime Database.
- The host controls shared play/pause/seek and the queue; viewers follow the shared state.
- The app evolved from a private room-code model toward an account-approved public/private room model.

### Firebase and account access
- An earlier SyncTube Firebase project and custom-domain/Auth configuration caused issues, including an `auth/api-key-not-valid` failure.
- The project was moved to the existing `schoolfriends-dev` Firebase project; the user explicitly preferred not to bring Cloudflare back into this project.
- Google sign-in is the intended primary login.
- A signed-in Google account is not automatically an approved SyncTube member.
- The approved account flow is: Google sign-in → choose/save display name → explicitly request approval → owner reviews in an in-app approval inbox → owner approves or declines.
- Approval is global at the account level, not repeated per room.
- The user clarified that “SMS” meant an app-style notification experience, not actual text messages. Real SMS was rejected because it would introduce cost.
- The approval request should alert the owner only when someone explicitly requests approval, not every time someone signs in.

### Android and mascot
- The user wants an installable Android experience without browser chrome/address-bar clutter, with persistent sign-in and a proper landscape watch screen.
- The axolotl intro direction includes a friendly personality and animation; avoid unwanted autoplay sound.
- The APK is a TWA-style website launcher, not a full native rewrite of the SyncTube client.
- A separate editable Android Gradle/TWA source project exists on branch `android/ghost-app-preview`; this corrects the older assumption that only packaged APKs existed.
- The Android wrapper still needs real-device testing for Google authentication/session persistence, orientation, app lifecycle and share intents.

### Media and permissions
- YouTube synchronization uses the official YouTube IFrame Player API.
- Instagram links may load as public embeds, but Instagram does not expose reliable shared player controls. Label Instagram as embed-only; do not claim synchronized Instagram playback.
- A malformed regular expression in Instagram URL extraction previously prevented the ES module from parsing, so event handlers never registered. The fix is in draft PR #11.
- Older RTDB rules rejected the new Instagram provider/URL/embedded-state fields and other updated playback data, producing `PERMISSION_DENIED`. The rules must be deployed in lockstep with the app.
- Screenshots also documented older queue and Instagram permission errors. They are regression evidence, not a representation of the final approved design.

### Deployments and recovery
- Several preview builds had login, layout and non-clickable control regressions. The user asked to preserve backups and review security/glitches/UI side effects before publishing.
- Vercel is used as a preview environment. It does not replace the production site.
- A READY Vercel deployment means the build completed; it does not prove Firebase sign-in, room access, YouTube/Instagram playback or Android behaviour works on-device.

## 3. Approved information architecture

### Global destinations
- Home
- New Rooms
- Create (prominent centre action on mobile)
- My Rooms
- Profile

### Inside a room
- Watch
- Queue
- Chat
- People

### Owner workspace
- Owner console is separate from Profile and ordinary room navigation.
- Owner-only functions include the account approval inbox and membership administration.
- Firebase rules must protect these functions independently of the UI.

### Room access
- Public rooms appear in New Rooms for approved SyncTube members only.
- Private rooms do not appear in public discovery.
- Private rooms are listed only under the invited/approved account's My Rooms view.
- The room owner can invite only already-approved accounts.
- Human-facing room codes and copy-code controls are not the intended new experience.
- The integration branch retains a secondary “Older room code” path solely for old-room compatibility. It must be removed or explicitly migrated before declaring the no-code product transition complete.

## 4. Approved visual design record

Approved design branch: `design/final-room-experience-2026-12-02`  
Recorded base revision: `c897912aa637fcd678de925dff9083589b18b9dc`

Key files:
- `final-design-preview.html` — static design prototype
- `styles.css` — approved design styling and visual tokens
- `SYNCTUBE-PROJECT-HANDOFF.md` — 14-section project/product/architecture handoff (434 lines)
- `README.md`
- `RELEASE-NOTES.md`

The approved prototype is a static demonstration, not the live Firebase app. Its sample room cards, sample participants and sample approval requests are illustrative data and must never be inserted into production Firebase.

The design branch contains two related but not token-identical visual references:

**The approved app stylesheet** (also used by the current integration branch):
- Background: `#0b0b12`
- Panel: `#12121d`
- Secondary panel: `#171725`
- Text: `#f5f4fb`
- Muted text: `#89899f`
- Lavender: `#9b75ff`
- Deeper lavender: `#744eff`
- Cyan accent: `#5ce6ed`
- Green: `#66e2b2`
- Red: `#ff718b`
- Main radius: `20px`

**The isolated `final-design-preview.html` prototype** uses a slightly different mockup palette: background `#0d1118`, sidebar `#101620`, panel `#151d28`, panel2 `#1a2431`, text `#f2f5f9`, muted `#91a0b2`, lavender `#aa91ff`, and radius `18px`.

Both communicate the approved dark charcoal/navy + restrained lavender direction, but the current integrated stylesheet is not a pixel-exact token match to the standalone prototype. The information architecture is implemented; final visual harmonization should be reviewed against the prototype before the user calls the implementation visually approved.

## 5. Inspected uploaded files and versions

The SyncTube-specific Library inventory was reviewed across the available Library pages. Relevant files identified include:

| Asset | What it is / status |
|---|---|
| `SyncTube-Axolotl-Intro(1).apk` | Uploaded 2 Dec; 1,227,532 bytes |
| `SyncTube-Axolotl-Intro.apk` | Earlier APK; byte-identical to the 2 Dec upload |
| `SyncTube-APK-Backups-2026-11-28.zip` | Earlier packaged APK/workflow backups |
| `SyncTube-Android-Ghost-App-Preview-Project(1).zip` | Editable Android Gradle/TWA source project archive |
| `SyncTube-Mobile-Secure-Release(5).zip` | Older web-app release source; not the current integration baseline |
| `SyncTube_Axolotl_Animation_Source.py` | Axolotl intro/animation source |
| Axolotl intro MP4/GIF | Animation previews/source assets |
| `Neon Axolotl SyncTube Mascot.png` | Mascot artwork; keep the existing SyncTube logo unchanged |
| `1000593912.jpg`, `1000593911.jpg` | Older light UI / queue and Instagram permission-error screenshots |
| `1000593706.jpg` | Older player-state screenshot |

The two APK uploads were byte-identical in the inspected record (SHA-256: `a6c7becbbdb0178bd9158bf36fc86cde0138c4e8de035c0fbccdd1eb26ec09fe`). Therefore the 2 Dec filename is not proof of a newly built APK. The uploaded APK has not been matched byte-for-byte to the current Gradle source branch or tested on the user's phone during this review.

The older screenshots show a legacy interface and permission errors; they are not approved design screenshots. The older secure-release ZIP is a historical source snapshot and should not replace the current GitHub branch.

## 6. Repository branches and drafts

Repository: `heroazure65-sudo/SyncTube`

- `main`: production baseline; not changed by this integration.
- `fix/google-login-module-parse-2026-12-02`: draft PR #11, malformed Instagram URL regex/startup fix.
- `feature/public-private-rooms-lifecycle-2026-12-02`: draft PR #12, initial public/private room directory and room lifecycle work.
- `feature/practical-role-workspaces-2026-12-02`: draft PR #13, owner workspace, approval inbox and newer navigation.
- `design/final-room-experience-2026-12-02`: approved static design and handoff.
- `android/ghost-app-preview`: editable Android Gradle/TWA source experiment.
- `feature/integrated-account-rooms-2026-12-02`: current selective integration branch, draft PR #14.

PR #12 and PR #13 were not merged directly. PR #14 selectively brings their useful work together while preserving the newer account approval model. PR #14 is a draft against `main`, not a release.

## 7. Integration work recorded in PR #14

### Navigation and screen structure
- Home, New Rooms, My Rooms, Create, Profile; separate owner console.
- Contextual Watch, Queue, Chat and People tabs.
- The old primary “Join with invite code” navigation item was removed.
- Desktop navigation uses delegated event handling because its buttons are recreated dynamically.
- The central mobile Create control remains wired.
- Owner navigation is hidden for non-owner accounts after membership has loaded.

### Account approval
- Preserves the global approval request and owner review flow from PR #13.
- When the owner approves a pending member, the member subscription lets that account enter the app without a forced sign-out/sign-in cycle.
- Owner approval listeners are explicitly unsubscribed on sign-out.
- Declined accounts do not get a fake inactive member record.

### Public/private room experience
- Public room directory uses a separate safe summary index.
- My Rooms uses per-account `memberRooms/{uid}` data.
- Private account selection uses an approved-member display-name directory; invitations are no longer entered as raw Firebase UIDs.
- Private-room invitation list is readable by that room's owner; invited accounts can read only their own access entry.
- Public/private room creation, private invite list and later invitation controls are present.
- The old code route is retained only in a secondary “Older room code” action.

### Room shutdown
- Per-tab presence sessions prevent one tab closing from marking another tab offline.
- Owner presence is tracked separately.
- An active participant may set one bounded owner-offline timestamp after owner presence disappears.
- A local ten-second countdown displays the latest media URL.
- One transaction attempts room closure after the ten-second grace period, followed by one multi-path directory cleanup.
- Graceful final-member departure has a separate close path, with the database rule checking that both participant presence and owner presence are absent.
- This does not solve the case where every browser/client disappears simultaneously. In that situation no client remains to run cleanup; a trusted backend or scheduled stale-room sweep is still needed for guaranteed cleanup.

### RTDB security model
- Root rules deny reads/writes unless a child path explicitly grants access.
- The room root itself has `.read: false`. This prevents a participant's room-root read from cascading into private invitation data.
- Directory, member directory, member room index, room metadata, invites, participants, playback, chat and presence each have scoped rules.
- Active approved membership is required for room operations.
- Only the room host can publish playback.
- Instagram embedded state and URL are explicitly validated.
- Private-room invites require an active approved target account.
- The rule file is committed on this branch only and has not been published to the live Firebase project.

## 8. Automated validation

Workflow: `.github/workflows/synctube-static-checks.yml`  
Test file: `tests/database.rules.test.mjs`  
Emulator: Realtime Database emulator on port 9000.

The suite covers:
1. Public discovery and member directory require approval.
2. New accounts can submit only their own approval request.
3. Public room reads and joins require approved membership.
4. Private metadata and joining require an invite.
5. Private invitation list is owner-only; invitee can read only their own entry.
6. Member-room indexes are private to each account.
7. Host-only playback, including a valid Instagram embed state.
8. Chat identity cannot be forged.
9. Only an active participant can start the owner-offline marker.
10. Owner-offline closure is rejected before ten seconds and accepted afterwards.
11. A participant cannot close while owner presence is still online.
12. Final participant can close an empty room after the last presence session is removed.
13. Room-root reads are denied while allowed child paths remain readable.

The completed CI run for revision `4abf754101d36fb0eb823d0503286b7e6436e378` passed all **13/13** Realtime Database emulator tests, plus JavaScript syntax, unique HTML ID, onboarding and static rule checks. The workflow runs on Node 24. The latest app-source/rules content is unchanged since that test commit; subsequent commits only updated release documentation and removed the demo prototype from the integration branch.

The passing run is https://github.com/heroazure65-sudo/SyncTube/actions/runs/46877116687. Earlier failed runs were useful regressions during development: one exposed room-root privilege cascading into private invite paths, and another reused a mutable test fixture. Both were corrected before the passing 13-test run.

## 9. Preview and production status

- Draft PR #14: https://github.com/heroazure65-sudo/SyncTube/pull/14
- CI run that passed 12 tests: https://github.com/heroazure65-sudo/SyncTube/actions/runs/46876457502
- Latest Vercel preview for branch head `ead13304f5e011ee677d6fed378c76bf36348577` is READY at:
  https://synctube-preview-qx9028rmj-heroazure65-7335.vercel.app
- The approved static design prototype remains on the separate design branch and is not included in PR #14, so its sample-room page is not bundled into the app release.
- The preview is not production and may use a temporary hostname.
- Do not interpret the READY deployment as proof of live Google sign-in, Firebase runtime permissions or phone playback.

**No production merge, production deployment, Android release or live Firebase rules publication was performed as part of this integration review.**

## 10. Remaining risks and release gates

- Verify Google sign-in on the current preview origin; the exact preview host may need to be present in Firebase Authorized Domains. The previously authorized preview hostname is not automatically proof that every temporary Vercel hostname is authorized.
- Test approval request → owner inbox → approve/decline → instant entry with two real accounts.
- Confirm the owner membership record already in the live `schoolfriends-dev` database matches the new rule expectations before publishing rules.
- Back up live RTDB before any rule/schema migration.
- Test public creation, discovery, join, My Rooms listing, private invite, invite acceptance, revoke/reopen, chat and YouTube playback across at least two devices.
- Test owner disconnect, reconnect inside ten seconds, owner fail-to-return, graceful all-member departure, and abrupt app/network termination.
- Test the preview and PWA on the user's Android device; confirm persistent Google auth, landscape player, app lifecycle and share intent.
- Confirm the Firebase authorized domain and preview-origin behaviour.
- Plan a safe migration/retirement path for legacy room records and the secondary room-code route. Old records without a visibility/status field retain compatibility behaviour and are not equivalent to the new explicit private-invite model.
- If guaranteed cleanup is required after all clients vanish, select a genuinely free/acceptable backend or scheduled sweeper. Do not silently add a Blaze Cloud Function.
- In-app owner approval inbox exists; background push notification delivery is not implemented/verified.
- SyncGPT and Firebase A/B/C failover remain deferred.

## 11. Deferred product work

- SyncGPT: mention-only participation, free-first providers under evaluation (Inception, Gemini, Groq, Cloudflare), no paid fallback or auto-charges.
- Firebase A/B/C: primary auth, main room DB and backup/fallback topology (including C→B and C backing up A) is a future architecture project, not currently implemented.
- Native push notifications and advanced Android wrapper work remain separate tasks.
- Do not combine these with room-access release until the core room experience is stable.

## 12. Suggested next implementation sequence

1. Check the latest Node 24 / 13-test CI run.
2. Audit PR #14 diff and final source after the last commit; keep this PR draft.
3. Run two-account preview verification for Google sign-in, approval and room permissions.
4. Confirm the live owner member record and back up RTDB.
5. Test on the user's Android device and resolve any OAuth authorized-domain or WebView/TWA session issue.
6. Only after explicit approval, plan the release: migrate/retire legacy rooms, publish the matching RTDB rules, merge PR #14 and deploy production in a controlled order.
7. Keep the old production app/rules snapshot available for rollback.
