# TagApp Site Scripts

Site scripts for TagApp 7.0. Includes DeviantArt, Reddit, YouTube, X, Instagram, and Facebook.

Enable **Allow User Scripts** for the TagApp extension, then open **Supported Sites → Import JSON** in TagApp and import [the site bundle](bundles/sfw-sites.json).

To rebuild, run `bun tools/build-sites.ts` from this directory with the TagApp 7.0 source checkout in the sibling `TagApp7.0` directory.

See the [Scripting Guide](Scripting%20Guide.md) for examples, setup checks, and the API reference.

See [Supported sites](Supported.md) for coverage by site.

### Deck connections

To enable Deck for an extractor, follow AGENTS.md. The shared helper reads the `DECK` (base URL) and `DECK_LIB` (library ID) constants from TagApp settings at script registration time.

Pass `tagCandidates` to `deckHelper.enrich(details, { scope, genres, tagCandidates, signal, onPush })` to offer optional tags in Deck. Supply category-prefixed strings such as `Series:Example Collection`. The helper sends them on the item in both the resolve request and live WebSocket messages. Deck can match existing library tags or let the user map a candidate through **Genres**, then offer the resolved tags in **Suggested** for manual selection. Keep the site's ordinary genres in `genres` and send `tagCandidates: []` to clear candidates for the same item.
