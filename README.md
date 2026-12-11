# TagApp Site Scripts

Site scripts for TagApp 7.0. Includes DeviantArt, Reddit, YouTube, X, Instagram, and Facebook.

Enable **Allow User Scripts** for the TagApp extension, then open **Supported Sites → Import JSON** in TagApp and import [the site bundle](bundles/sfw-sites.json).

To rebuild, run `bun tools/build-sites.ts` from this directory with the TagApp 7.0 source checkout in the sibling `TagApp7.0` directory.

See the [Scripting Guide](Scripting%20Guide.md) for examples, setup checks, and the API reference.

See [Supported sites](Supported.md) for coverage by site.

### Deck connections

To enable Deck for an extractor, follow AGENTS.md. Set `TAGAPP_DECK_URL` and `TAGAPP_DECK_LIBRARY_ID` before building a local bundle for an enabled extractor.

Pass `tagCandidates` to `deckHelper.enrich(details, { scope, genres, tagCandidates, signal, onPush })` to offer optional tags in Deck. Supply category-prefixed strings such as `Series:Example Collection`. The helper sends them on the item in both the resolve request and live WebSocket messages. Deck can match existing library tags or let the user map a candidate through **Genres**, then offer the resolved tags in **Suggested** for manual selection. Keep the site's ordinary genres in `genres` and send `tagCandidates: []` to clear candidates for the same item.

### Local bundle recipes

Save a recipe file at `tmp/bundles.json` in this repository and run `bun tools/build-sites.ts`. To use another file, run `bun tools/build-sites.ts --config /path/to/bundles.json`. Each named recipe writes `bundles/<name>.local.json`.

```json
{
  "bundles": {
    "reading": {
      "include": ["reddit", "youtube"],
      "exclude": ["reddit"]
    }
  }
}
```

Use extractor directory names. Omit `include` to start with every extractor. `exclude` removes sites from that selection. To configure Deck for a selected extractor already wired to the helper, add `"deck": { "<extractor>": { "url": "https://deck.example", "libraryId": "reading" } }` to the recipe. To override registration hosts for a selected extractor, use `"hosts": { "<extractor>": ["reader.example:8080"] }`.

Recipes and their local outputs are Git-ignored. Run `bun tools/build-sites.ts --default` to bypass the recipe and use the normal build path.
