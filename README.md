# Travelmations

Drop in a folder of travel photos and watch the trip fly past: a plane crosses a satellite globe, stops where you took the most photos, and opens them as it lands. Scrub the timeline, then edit which photos appear and how much room each one gets.

Everything runs in the browser. Photos are never uploaded, the globe imagery ships with the site, and the trip is remembered in that browser only.

## How it decides

- **Where and when** come from each photo's metadata, then from Google Takeout `.json` files, then from dates in file names. A photo with a time but no place borrows the place of one taken within two hours. Anything still missing is asked about, in batches, and rough answers ("June 2019", "Japan") are fine.
- **Stops** are stays in one area, ranked by number of photos with bursts counted once. Up to 16 by default, adjustable in the editor.
- **Photos** at each stop are spread across the stay, taking the sharpest of each stretch and skipping near-duplicates.

Videos and raw camera files are skipped. HEIC works in every browser.

## Working on it

```bash
npm install
npm run dev
npm test
npm run build
```

GitHub Pages serves the root of the branch, so `npm run build` writes `index.html` and `assets/` there. Commit them with the source, which lives in `app/`.

`npm run cities` rebuilds the town list. `python scripts/build-earth.py <cache folder>` rebuilds `earth/`.

## Credits

NASA Blue Marble imagery (public domain). Natural Earth borders (public domain). Town names from GeoNames (CC BY 4.0). Overpass typeface (OFL). HEIC decoding by libheif (LGPL).
