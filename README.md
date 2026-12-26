# TagApp Site Scripts

Site scripts for TagApp 7.0. Includes DeviantArt, Reddit, YouTube, X, Instagram, and Facebook.

Enable **Allow User Scripts** for the TagApp extension, then open **Supported Sites → Import JSON** in TagApp and import [the site bundle](bundles/sfw-sites.json).

To rebuild, run `bun tools/build-sites.ts` from this directory with the TagApp 7.0 source checkout in the sibling `TagApp7.0` directory.

See the [Scripting Guide](Scripting%20Guide.md) for examples, setup checks, and the API reference.

See [Supported sites](Supported.md) for coverage by site.
