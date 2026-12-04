# Extractor notes

Use the [Scripting Guide](Scripting%20Guide.md) for the API and [Supported sites](Supported.md) for coverage. This file records observed behavior and what to check when it changes.

## Patterns worth reusing

| Symptom | What to check |
| --- | --- |
| A host redirects in one browser | Probe both bare and `www` hosts. For mobile hosts, repeat with desktop, Android, and iPhone user agents and record the final host. A blocked request is inconclusive. |
| A click changes the URL without reloading | Compare a fresh detail tab with an in-page click. Register on the entry routes if the extractor must support them. Use the active item ID as the watcher key, pass the abort signal into waits, and clear the previous clip when the route leaves the item. |
| A title, thumbnail, or player belongs to the previous item | Match the route ID to the player, permalink, or canonical metadata before using it. Open Graph tags and the document title can lag behind the URL. Scope media to the matching post or stage and exclude replies, recommendations, and background players. |
| Media is missing or still loading | Use a bounded wait. Test a slow load and a quick route change. Preserve numeric IDs as strings when they may exceed JavaScript’s safe integer range. |
| The browser displays a video but its URL starts with `blob:` | Use the canonical permalink with yt-dlp when the extractor supports it. Use direct downloads for actual media URLs. Preserve signed query parameters on those URLs and keep them out of documentation and test output. |
| A site was removed from the bundle but still runs | Import merges by site name. Remove the old entry from the affected profile explicitly, then verify both stored settings and registration. |
| Registration passes but Clip is empty | Check site data, runner errors, and the parsed Clip identifier and download type separately. Report fixture results, live browser results, and actual download results separately. |

When adding a finding, record the **route shape or setup**, **what went wrong**, **the fix or diagnostic**, and **how it was verified**. Update the existing entry when a finding changes. Use generic URLs and omit private hosts, account details, and media tokens.

## Shared extractors

- **YouTube** uses the same video ID for watch pages and Shorts. Wait for the player response or active player to match the route ID before reading the title. Desktop requests to `m.youtube.com` redirected to `www`, while Android and iPhone requests stayed on the mobile host. Both hosts are registered. Mobile HTTP routing was verified independently of on-device Clip extraction.
- **X** starts on a standalone status URL, including links into its photo or video viewer. Match the focal post by its timestamp permalink and keep the snowflake ID as a string. Wait for all discovered photo links to hydrate before classifying a gallery. Single-photo, gallery, video, and text-only fixtures passed. Registration passed, but the live sample returned no Clip details.

## Other extractors

- **Reddit** uses the active Shreddit post in feeds and matches the permalink on detail pages. For `v.redd.it`, use the post’s HLS playlist. Check crossposted galleries and late player hydration as separate cases.
- **Facebook** has separate desktop and mobile hosts. Start from a supported permalink. Confirm metadata belongs to the active item before using it, and keep video and photo selectors inside the matching article where possible. Reels and Watch can preload unrelated videos. An initialized tab clears the clip when it leaves the item. Feed entry is outside the current scope. Fixtures and registration passed. Live extraction is still unverified.
- **Instagram** extracts standalone posts and Reels. A redirected or gated page can expose generic metadata. Check that the returned clip belongs to the requested shortcode.
