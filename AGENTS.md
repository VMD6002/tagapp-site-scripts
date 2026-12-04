# TagApp 7.0 SFW site scripts

- Edit `reddit-sfw.js` directly and run `bun build-sites.ts` to validate the script and generate `sfw-sites.json`. The bundle includes Reddit, YouTube, X, and Instagram.
- The generated script supports new Reddit galleries and crossposted galleries, native images and GIFs, and native video. It uses Reddit's HLS playlist for `v.redd.it` videos.
- Join `extraData` entries with `"\n\n"` so there is a blank line between entries.
- Keep credentials, cookies, API keys, and other secrets out of this directory and logs.

## Install in TagApp 7.0

Enable **Allow User Scripts** for TagApp in the browser's extension settings. Use MAIN Vivaldi `Profile 5` under the `DEFAULT` TagApp user. Open **Supported Sites → Import JSON** and import `sfw-sites.local.json` for this machine or `sfw-sites.json` for the public defaults.

| Field | Value |
| --- | --- |
| Name | `Reddit` |
| Hosts | `www.reddit.com`, `sh.reddit.com` |
| Match patterns | Omitted for host-wide matching |
| Main world | `false` |
| All frames | `false` |
| Download presets | 1080p, 720p, 480p (default), 360p, Best |

For manual entry, paste the body of `reddit-sfw.js` into the site’s `script` field. Omit `scriptUrl` so the browser profile stays portable.


YouTube, X, and Instagram scripts and metadata are shared with the portable bundle via symlinks in the portable SiteScripts directory.

## Deployment and injection verification

1. Build the bundle, confirm the target Vivaldi profile and TagApp user, and enable **Allow User Scripts** for TagApp. **Supported Sites → Import JSON** merges by site name. Import only the bundle for that user.
2. For automation with remote debugging off, use a uniquely named temporary HTML page and external JS file in the target profile’s unpacked TagApp extension root. Confirm the root and extension ID in the profile before writing. Use the normal Vivaldi launcher to open `chrome-extension://<id>/<temporary-page>.html` in the running target profile. The installed ID during the last deployment was `ipppgomhlgjlnnnoodphbeplhbfipmbn`. The helper can report verification results to a temporary listener bound to `127.0.0.1` with a random path. Send only check results.
3. In the extension context, read `p:<user>:supportedSites` from `chrome.storage.local` and write `{ ...existingSites, ...bundle }` back to that key. Avoid concurrent edits in Supported Sites while the helper runs. Read the entry back and compare objects without relying on JSON property order. Check that entries outside the bundle were preserved.
4. Record the original `currentUser` value. For each target user, make that user active and allow the background worker to reconcile registrations before checking. Poll `chrome.userScripts.getScripts()` with a timeout for `site:<encodedUser>:<encodedSite>` and, for `mainWorld` scripts, `site-main:<encodedUser>:<encodedSite>`. Verify the registered implementation contains the exact bundled source. When cross-user scripts are off, only the active user’s registrations are expected.
5. Use fresh tabs for representative matching URLs. Inspect `TagAppSiteData` for injection, `TagAppScriptError` for runner errors, and the parsed `TagAppContentDetails` JSON for the expected identifier and download type. The details element can exist before the scraper produces an item. Record registration and successful Clip details separately, especially when a live page is unavailable.
6. In cleanup, restore the original `currentUser` value or remove the key if it was absent. Close the helper and its test tabs, remove both temporary files, and stop the listener. This method needs no Vivaldi restart or debug port.

For the MAIN helper, use `/home/dil/CRS/Projects/Active/TagAppRewrite/TagApp7.0/apps/extension/dist/chrome-mv3` and open its page with `vivaldi --profile-directory="Profile 5" <extension-page-url>`. Deploy `sfw-sites.local.json` to TagApp `DEFAULT` on this machine.

## Site host and navigation checks

- Support English hosts. Skip language-specific subdomains. Check both the bare and `www` host with a bounded redirect-following request, for example `curl -sSIL --max-time 5 -o /dev/null -w '%{http_code} %{url_effective}\n' https://<host>/`. Use the final host when one redirects, and keep both when both serve the English site independently. A blocked request or timeout leaves the redirect unverified.
- Check whether clicking a result changes the URL without a reload. If it does, register on the entry pages as well as the detail route and check that closing the modal or navigating back clears the clip.

## Required workflow for changes

- Build and validate every site-script change. Commit the source, metadata, documentation, and tracked bundles in the affected site-script repositories. Changes to shared scripts require rebuilding and committing both bundles. Push commits to the corresponding remotes, then deploy the updated bundles to their mapped Vivaldi profiles and verify registration and representative injection before closing out the work.
- The public `sfw-sites.json` omits the private Deck URL. Keep the endpoint in the ignored `.deck-url.local` file and deploy the generated `sfw-sites.local.json` to MAIN on this machine.
