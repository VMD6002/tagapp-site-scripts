# TagApp 7.0 SFW site scripts

- Edit `extractors/reddit/script.reddit.js` directly and run `bun tools/build-sites.ts` to validate the script and generate `bundles/sfw-sites.json`. The bundle includes DeviantArt, Reddit, YouTube, X, Instagram, and Facebook.
- The generated script supports new Reddit galleries and crossposted galleries, native images and GIFs, and native video. It uses Reddit's HLS playlist for `v.redd.it` videos.
- Join `extraData` entries with `"\n\n"` so there is a blank line between entries.
- Keep credentials, cookies, API keys, and other secrets out of this directory and logs.

## Layout

Each folder in `extractors/` has a `script.<label>.js` and `site.json`. Add a site with `bun tools/new-site.ts <slug> --name "Site Name" --host www.example.com`, then complete the generated files and update `Supported.md`. See `Scripting Guide.md` for authoring and verification.

Keep `uniqueTags` and `hashtags` in each script that uses them so every script runs on its own.

## Before you change a site script

1. Could someone want another value here? Make it a site setting or an option.
2. Does this rename or remove an option, or change how item ids are made? That can break settings or saved items: ask first.
3. Has the version gone up?

## Versions

Each `site.json` has an `id` (the folder name; never change it) and a `version`. The build compares every script half with the bundle at git `HEAD` and fails when one changed without a higher version. Raise:

- the last number (`1.0.1`) for a fix that keeps settings and coverage as they are;
- the middle number (`1.1.0`) for something new: an option, a hook, another kind of page, more details;
- the first number (`2.0.0`) for a change that can break settings or saved items.

Raise it once per commit, not once per build. `site.json` must not contain `user` or `installed`; TagApp writes those.

## Site host and navigation checks

- Support English hosts. Skip language-specific subdomains. Check both the bare and `www` host with a bounded redirect-following request, for example `curl -sSIL --max-time 5 -o /dev/null -w '%{http_code} %{url_effective}\n' https://<host>/`. Use the final host when one redirects, and keep both when both serve the English site independently. A blocked request or timeout leaves the redirect unverified.
- Check whether clicking a result changes the URL without a reload. If it does, register on the entry pages as well as the detail route and check that closing the modal or navigating back clears the clip.
- Interacting with the page UI to prime it for easier data extraction (for example, clicking a control to open a modal that exposes full-resolution media) is allowed as a last resort, and is still preferred over writing large amounts of complex workaround code when passive extraction is disproportionate.

## Maintain extractor notes

Read [Extractor Notes](Extractor%20Notes.md) before adding or debugging a site. When investigation, fixtures, live testing, or review reveals a reusable pattern or site-specific quirk, update the notes in the same change. For every pattern or quirk observed in this repository, cite the actual site script using repository-relative Markdown links and grounded claims. Record the observed behavior, the check or workaround, and what was actually verified (keeping verified and unverified results distinct). Correct outdated entries as the site changes. Keep any general guidance free of private site names, identifying routes, domains, site-specific formats, links, or example content, and put machine-specific setup in `AGENTS.local.md`.

For medium and large documentation tasks, assign documentation writing and updates to Neon low and use Sol low as reviewer-only to review the entire resulting diff, share feedback with Neon, and clear the final revision before Neon commits. When working on documentation, Neon low may independently identify and fix inconsistencies or propose and implement better approaches it discovers—including in extractor code, build tooling, tests, workflow, or docs within the task's scope. Skip delegating to Neon low or Sol low for minor documentation edits—handle those directly in the active session.

## Required workflow for changes

Build and validate changes, run `bun test`, commit the affected files with the rebuilt `bundles/sfw-sites.json`, then push. For local deployment, follow `AGENTS.local.md` when present. Deploy and verify the affected profiles before closing out the work.
