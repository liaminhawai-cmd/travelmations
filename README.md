# Travelmations

Drop in a folder of travel photos and watch the trip fly past: a plane crosses a satellite globe, stops where you took the most photos, and opens them as it lands. Scrub the timeline, then edit which photos appear and how much room each one gets.

Everything runs in the browser. Photos are never uploaded, the globe imagery ships with the site, and the trip is remembered in that browser only.

## How it decides

- **Where and when** come from each photo's metadata, then from Google Takeout `.json` files, then from dates in file names. A photo with a time but no place borrows the place of one taken within two hours, or of the photos either side of it if those two agree. Anything still missing is asked about, in batches, and rough answers ("June 2019", "Japan") are fine.
- **Stops** are stays in one area, ranked by number of photos with bursts counted once. Up to 16 by default, adjustable in the editor.
- **Photos** at each stop are spread across the stay, taking the sharpest of each stretch and skipping near-duplicates.

## Leaving it running

**Screensaver** loops the trip full screen, keeps the display awake and shows different photos each lap (stops you have edited keep your choices). Open the site at `#screensaver` to start the saved trip straight away, which suits kiosk and wallpaper apps.

**Export** makes a video (720p to 4K) or a single web page that plays offline. Size depends on running time, not on how many photos were loaded, and each option has a ceiling.

Past 1,500 photos only the likely picks get a full screen-size copy, so a very large library does not fill the disk. Choosing another one remakes it while the original is still open, or after the same folder is dropped again.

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

NASA Blue Marble imagery (public domain). Natural Earth borders (public domain). Town names from GeoNames (CC BY 4.0). Overpass typeface (OFL). HEIC decoding by libheif (LGPL). Video files by Mediabunny (MPL 2.0).
