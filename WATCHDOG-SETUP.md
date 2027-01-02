# SyncTube Watchdog

Watchdog monitoring is hosted entirely in the private repository:

https://github.com/heroazure65-sudo/SyncTube-Watchdog

The GitHub Actions workflow runs on GitHub-hosted infrastructure every six hours. It checks the fixed preview website remotely and stores sanitized reports in the private Watchdog repository.

The SyncTube preview app does not load or run a Watchdog client script. No Watchdog telemetry is collected from visitors. No Vercel serverless route, Turnstile widget, Cloudflare resource, Firebase write, or extra API token is needed.

The checker records only aggregate HTTP/PWA/player/Firebase availability results and timing. Its Firebase probe uses a fixed, non-existent child path and never reads the database root or any room/member data.

This is remote HTTP monitoring rather than a real browser session. It cannot observe in-browser JavaScript errors, authenticated database writes, or actual playback on a visitor's device.

Reports and retention are documented in the private Watchdog repository README. Nothing here changes SyncTube production or the fixed Android preview hostname.
