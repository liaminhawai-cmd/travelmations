# Travelmations

Drop in a folder of travel photos and watch the trip fly past: a plane crosses a satellite globe, stops where you took the most photos, and opens them as it lands. Scrub the timeline, then edit which photos appear and how much room each one gets.

Everything runs in the browser. Photos are never uploaded, the globe imagery ships with the site, and the trip is remembered in that browser only.

## How it decides

- **Where and when** come from each photo's metadata, then from Google Takeout `.json` files, then from dates in file names. A photo with a time but no place borrows the place of one taken within two hours, or of the photos either side of it if those two agree. Anything still missing is asked about, in batches, and rough answers ("June 2019", "Japan") are fine.
- **Stops** are stays in one area, ranked by number of photos with bursts counted once. Up to 16 by default, adjustable in the editor.
- **A life, not just a trip.** The Timeline view takes a start date, every home and when, and trips typed by hand, none of which need photos.
- **Home** is the town that keeps turning up month after month, so trips start and end there even if nothing was photographed in between. Moves are detected, and the Route view sets where home was and when.
- **Feel** has one slider from peaceful to punchy, and separate ones for zooming in, zooming out, travel, movement, time on photos and how hard it follows the music.
- **Songs** can each play once, several times or without end. Changing the speed or feel never touches the song that is playing, only which beats things land on. Nor does switching between people. With more than one person, a song can also be set to play for one of them only: it starts from the top when the camera goes to them, and the shared songs pick up where they left off afterwards.
- **Simple map** swaps satellite ground for flat colours. **Unfold** lays the globe out flat after every ten years and at the end.
- **A private journey** can sit in `earth/private.bin`, encrypted (Argon2id and AES-GCM) and opened with a name and password. `scripts/seal.mjs` makes one. Never commit the journey itself, the name or the password.
- **Where you have been** lights up at three scales: the country a little, the state or province more, the town most. Going over land lights every state, country and town on the way too. Flying does not. Outlines are Natural Earth's, packed by `scripts/build-areas.py`.
- **Routes** by car, bus, train and ferry follow Natural Earth's public domain roads, railways and ferry lines. `scripts/build-network.py` packs them into `earth/roads.bin` and `earth/rails.bin`, and the browser finds the way with A*, so no locations leave the device.
- **Transport** is a plane between countries, over 600 km, or when the photos are too close in time to have driven; otherwise a car, or a ferry for a short hop over water. The Route view changes any of them, removes lines, and groups nearby stops into one.
- **Photos** at each stop are spread across the stay, taking the sharpest of each stretch and skipping near-duplicates.

## Leaving it running

**Screensaver** loops the trip full screen, keeps the display awake and shows different photos each lap (stops you have edited keep your choices). Open the site at `#screensaver` to start the saved trip straight away, which suits kiosk and wallpaper apps.

**Export** makes a video (720p to 4K) or a single web page that plays offline. Size depends on running time, not on how many photos were loaded, and each option has a ceiling.

Past 1,500 photos only the likely picks get a full screen-size copy, so a very large library does not fill the disk. Choosing another one remakes it while the original is still open, or after the same folder is dropped again.

Videos and raw camera files are skipped. HEIC works in every browser.

## Music

Add songs with the Music button, or drop audio files on the page. The beat is found in the browser (spectral flux onsets, autocorrelated tempo, dynamic programming beat tracking), then the timeline is rebuilt so photos land on beats and places change on bars. One slider runs from off, through peaceful, to dynamic. Songs stay on the device, except inside files you export.

## Several people

The People button puts more than one journey on the same globe. Everyone moves by the same calendar as a small face.

- **What the camera does** is picked with the Camera buttons above Play, once two people have journeys. **One person** loops their story. **Person to person** plays each ticked person’s whole story, oldest first, with the rest in the background. **Whoever is travelling** is one story of the whole family: any time somebody travels, the camera follows them. Exports do the same.
- **Side by side** in the Timeline gives each person a column, going down through the years. The faces above it switch between people.

- **Everybody can be edited** by whoever has the page open: homes, trips, photos, faces and dates. People can be added by hand, from a file or from a spreadsheet.
- **Import** is always there, beside Play and in the Timeline. It takes family files, spreadsheets, photos and songs, in any mix, as does dropping them on the page.
- **Sharing a file:** the exported web page holds everybody in it, ready to carry on with. Anyone can add it to their own copy of the site, change or add to any of it, and send theirs back. Copies are put together one detail at a time, with the photos from both. What only one side changed comes across by itself. What both changed differently is listed to choose from, one by one or all at once, and nothing changes until that is done. Two separate write-ups of one person are put together.
- **The family sheet** is a CSV with a row for each home or trip. One sheet can hold a whole family. Leaving dates are not needed, a year is enough for any date, and places that could be more than one town are checked when it is added.
- **Colours:** each person has their own, for the ring round their face and the line they leave. It can be changed under People and goes with them in exported pages. A journey alone on the map is coloured by how it was travelled instead.
- **Travelling together:** people who go from one place to another within a few days of each other share the vehicle, with a line for each of them side by side.

Nothing in an added file is run, only its data is read. Exported pages are not encrypted. They carry the names, faces, birth dates to the month, homes and trips of everyone on the map, so send them only to people who should have all that. `.gitignore` keeps them out of here.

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
