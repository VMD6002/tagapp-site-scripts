# TagApp 7.0 SFW site scripts

- Edit `extractors/reddit/script.reddit.js` directly and run `bun tools/build-sites.ts` to validate the script and generate `bundles/sfw-sites.json`. The bundle includes Reddit, YouTube, X, Instagram, and Facebook.
- The generated script supports new Reddit galleries and crossposted galleries, native images and GIFs, and native video. It uses Reddit's HLS playlist for `v.redd.it` videos.
- Join `extraData` entries with `"\n\n"` so there is a blank line between entries.
- Keep credentials, cookies, API keys, and other secrets out of this directory and logs.

## Layout

Each folder in `extractors/` has a `script.<label>.js` and `site.json`. Add a site with `bun tools/new-site.ts <slug> --name "Site Name" --host www.example.com`, then complete the generated files and update `Supported.md`. See `Scripting Guide.md` for authoring and verification.

## Site host and navigation checks

- Support English hosts. Skip language-specific subdomains. Check both the bare and `www` host with a bounded redirect-following request, for example `curl -sSIL --max-time 5 -o /dev/null -w '%{http_code} %{url_effective}\n' https://<host>/`. Use the final host when one redirects, and keep both when both serve the English site independently. A blocked request or timeout leaves the redirect unverified.
- Check whether clicking a result changes the URL without a reload. If it does, register on the entry pages as well as the detail route and check that closing the modal or navigating back clears the clip.

## Maintain extractor notes

Read [Extractor Notes](Extractor%20Notes.md) before adding or debugging a site. When investigation, fixtures, live testing, or review reveals a reusable pattern or site-specific quirk, update the notes in the same change. Record the observed behavior, the check or workaround, and what was actually verified. Correct outdated entries as the site changes. Keep portable-only findings in the portable repository and put machine-specific setup in `AGENTS.local.md`.

## Required workflow for changes

Build and validate changes, commit the affected files and tracked bundles, then push. Shared script changes require rebuilding and committing both bundles. For local deployment, follow `AGENTS.local.md` when present. Deploy and verify the affected profiles before closing out the work.
