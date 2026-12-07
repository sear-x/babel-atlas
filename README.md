# Babel Atlas

Type an English sentence and watch each word travel back through time across a globe, following its history as recorded in Wiktionary. Places and dates are approximate, and some paths are uncertain.

Live site: https://sear-x.github.io/babel-atlas/

![Babel Atlas tracing "The admiral drank coffee and tea with sugar": drink, sugar and coffee shown mid-flight over Europe and the Middle East](docs/preview.jpg)

## Run it locally

Needs Node.js 22.12 or newer.

```
npm ci
npm run dev        # dev server at http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # type-check and build into dist/
npm run preview    # serve the built site at http://localhost:4173
npm run test:e2e   # build, then browser tests with Playwright (run `npx playwright install chromium` once first)
```

URL flags for testing: `?fps` (frame-rate overlay), `?quality=high|medium|low`, `?noplay` (no auto-play), `?reduced` (reduced motion), `?nogl` (text results without the globe).

## Word data

The app reads prebuilt files from `public/data/`, which are committed, so nothing else is needed to run or build it. To rebuild them from source:

```
npm run fetch-data   # download the kaikki.org English Wiktionary extract into data/raw/ (about 534 MB, not committed)
npm run wordlist     # export the word list from wordfreq (Python)
npm run coast        # coastline distance fields (public/data/coast.bin) from world-atlas
npm run data         # build public/data/ from the extract, data/overrides.json and the language table
```

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`: it installs, runs the unit tests, builds, and publishes `dist/` to GitHub Pages. The public address is set in `.env.production` (`VITE_PUBLIC_URL`); it is used for the Copy link button and the link preview image. The dev server leaves it unset, so Copy link is hidden there.

## Licences

- Code: MIT, see [LICENSE](LICENSE).
- Etymology data: derived from [Wiktionary](https://en.wiktionary.org/) by Wiktionary contributors, via the [kaikki.org](https://kaikki.org/) (Wiktextract) English extract, with a few gap-fills from the Wiktionary API and hand corrections. Wiktionary text is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), so the derived files in `public/data/` are also CC BY-SA 4.0. Changes made: etymology text was turned into chains of languages, places and dates, shortened, and in places corrected.
- Word frequencies: [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer, CC BY-SA 4.0.
- Third-party libraries and fonts: full licence texts in [LICENSES.md](LICENSES.md), also shown in the app under About & sources.
