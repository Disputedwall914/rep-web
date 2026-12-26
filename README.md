# Rep on GitHub Pages

[Home](https://disputedwall914.github.io/rep-web/) · [Privacy](https://disputedwall914.github.io/rep-web/privacy.html) · [Support](https://disputedwall914.github.io/rep-web/support.html)

The site runs directly from the root of `main`. Serve this directory with `python3 -m http.server 8000 --bind 127.0.0.1` for local checks. There is no build process.

- The homepage opens a workout from a shared plan fragment or the [interactive example](https://disputedwall914.github.io/rep-web/?example=1).
- `workout.js` validates links and builds the workout controls. Keep the script and markup in sync. Exercise search loads its catalog on demand.
- Privacy and support have standalone English and German pages with shared `info.css`. Check all four pages after edits.
- GitHub issues are public. Keep personal information, health records, access codes and receipts private.
