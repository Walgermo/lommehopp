# Snow and ski tracks

Scale: a course unit is 8 cm and the jumper is a 15 cm toy. The snow is therefore a macro
photograph of real snow, with visible 1–2 mm grains and clumps of about a centimetre.

## Surface

- `tools/bake-snow.mjs` builds `public/caldera/snow.webp` (no photographs, no licence): wind-worked
  base, settled clumps, then about 90 000 grains, lightly sintered. R/G hold the slope, B the openness
  of the cavities, A the height. `src/gpu/snow-tile.js` holds the encoding for the baker and shader.
- `snowWindGradient` (`src/gpu/snow-surface.js`) reads the tile at three unrelated scales and angles,
  so no repeat shows, and leaves distance filtering to the mip chain. Sastrugi stay procedural.
- Past about 30 degrees the flat tile would smear down the slope. `snowSideGrain` reads it from the two
  sides instead. Snow on rocks uses the same grain.
- `snowGlitter` puts one mirror facet in each cell. The cells grow in octaves with distance so a
  glint stays about two pixels wide. The packed track floor and painted squares have few crystals.
- The diffuse wrap is wider for blue than for red: light that has travelled through snow is blue.
- `makePisteMaterial` evaluates the relief once per pixel and shares it between normal, colour and light.

## Track

1. `src/tracks.js` displaces the mesh (a row every 40 cm of course) and records the ski in
   `src/track-rows.js`: centre, heading, width, depth, edge load, thrown snow, hardness, skid.
2. `src/gpu/ski-track.js` rebuilds the cross-section per pixel from those records: packed floor with
   scratches, steel edge cuts, broken walls, a bank of crumbs, sky occlusion and the sun shadow of the
   walls. It is analytic, so it stays sharp at any camera distance, and is filtered by pixel footprint.
3. The vertex normals under a track keep the undisturbed slope. Do not add the groove to them: it
   would be counted twice.

The records wrap after 2048 rows (about 800 units), more than any camera sees.

## Loose snow

`src/snow-clump.js` is the shared crumb. Light passes through it, so its far side stays pale. The spray's small grains are lumpy, sun-lit billboards.

## Triksparken and Krasj

Their groomed snow has its own Phong material. `snowGrain` adds the same baked grain to it and
`snowSparkle` the glitter (not on the low tier). Packed tracks, paint and creek ice stay smoother.
The snowmen are modelled in `tools/krasj.py`; run `npm run assets -- models` after exporting.
