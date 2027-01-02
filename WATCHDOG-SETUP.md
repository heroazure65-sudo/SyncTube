# SyncTube Watchdog integration

This integration is preview-only. It is enabled only on:

`synctube-preview-git-git-experience-uns-e24308-heroazure65-7335.vercel.app`

It does not send reports from the production domain, and it does not change the TWA hostname.

## Enable private report storage

1. Create a fine-grained GitHub token restricted to the private `heroazure65-sudo/SyncTube-Watchdog` repository.
2. Grant `Contents: Read and write` (metadata read access is the default).
3. In the Vercel project serving this preview, add `WATCHDOG_GITHUB_TOKEN` as an environment variable for **Preview only**.
4. Do not add the token to Production, client-side configuration, or this repository.
5. Redeploy the preview.

The API route is `/api/watchdog/report`. It validates and sanitizes the report, then writes it to the private Watchdog repository. No GitHub credential is sent to the browser.

## Collection schedule and fields

The client waits 90 seconds after startup, then sends at most one report every six hours per browser while the preview is open and visible. It checks for due reports every 15 minutes and when the tab becomes visible.

Collected data is limited to:
- Aggregate JavaScript, resource-load, promise-rejection and YouTube player error counts.
- Firebase connection state and reconnect/error counts.
- Page-load duration.
- Whether the service worker is controlling the page.

No account IDs, email addresses, room codes, chat contents, video IDs, URLs, stack traces, credentials, or user-agent strings are included. Security status is marked `not_checked`; the browser does not claim to perform a security audit.

Reports are diagnostic input only. They do not deploy code or modify production.
