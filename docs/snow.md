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

### Ski alignment across the slope

In Fjellside and Frikjøring the simulation stores bank relative to the
world X gradient. Ski [edge angle](https://pmc.ncbi.nlm.nih.gov/articles/PMC7739813/)
is measured against the local snow plane. A ski yawed across a downhill
slope would otherwise cut its uphill boot into the snow even at zero edge
load. The visual pose uses the existing [tangent plane](https://www-math.mit.edu/~poonen/notes02.pdf#page=72)
at the binding. With downhill distance `s = -z`, project its gradient onto
the ski's lateral heading to get `across = hx cos(yaw) - hs sin(yaw)`.
In the rig's YXZ order, the neutral roll is `atan(across cos(pitch))`
when the pitch follows the fall along the ski. Subtract `atan(hx)` before
adding this to the recorded roll to keep the existing edge bias and lag.

The plane is an approximation over uneven and compacted snow. The 0.38 rad
cap matches the rig's full lean. The fade to zero at 1.1 units (88 mm)
approximates a half-ski of clearance. At a crash or finish, ease the bank
out over 0.12 seconds on the fall or runout clock. These limits are
presentation choices. The model rotates after the signed fall pose and snow
contacts have been sampled. Scoring, solver, replay data and track mesh
are unchanged.

To reproduce, select Frikjøring 123456, sol, Nært and hold right from
`s = 28`. At tick 774 inspect both boots, the lacquer edge and the cast
shadow. Reverse the turn to check the other edge. At this scale one unit
is 80 mm. Test the coarse terrain as well as the desktop mesh.

## Loose snow

`src/snow-clump.js` is the shared crumb. Light passes through it, so its far side stays pale. The spray's small grains are lumpy, sun-lit billboards.

### Alpine edge spray

The [equipped skier sample, table 1](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2025.1679637/full)
averaged 80.3 kg with freeride bindings and 1.77 m in height. This was a
touring study. We use the mass and height as reference values only.
A geometrically similar 15 cm skier has a mass of 48.9 g. A representative
[110 mm powder waist](https://www.powder.com/gear/best-powder-skis)
becomes 9.32 mm per ski. Use this width for the displaced mass, keeping
the toy's visible ski and track dimensions unchanged.

The density endpoints are [68 kg/m³ for fresh Alpine snowfall](https://hess.copernicus.org/articles/22/2655/2018/),
[100 kg/m³ for typical new snow](https://www.slf.ch/fileadmin/user_upload/WSL/Mitarbeitende/schweizj/Newsletter_091215_V1.pdf#page=6)
and [300 kg/m³ for wind-packed drift](https://onlinepubs.trb.org/onlinepubs/shrp/SHRP-H-381.pdf#page=81).
Depth and hardness interpolate these values for the loose layer. They
are terrain proxies. Surface ice and the snow lofted above it need not
have the same density.

For each step, multiply travel by one ski width and the sum of the two
ejected depths. Divide the available plough work by that mass to bound
launch speed. The contact solver supplies the previous resistance and
current normal load. The ejected share of work, spread of launch angles,
airborne concentration and optical shading are modelling assumptions.
Changing the spray never changes the player's trajectory or score.

Compare a loaded edge and release with [the ridge turn around 9–14 s](https://www.filmsupply.com/clips/in-breathtaking-slow-motion-a-skier-emerges-over-a-snowy-ridge-and-glides-through-untouched-powder-before-unleashing-a-massive-spray-of-snow/950339)
and [the Canadian tree run](https://www.filmsupply.com/clips/skier-carves-down-a-steep-snowy-mountain-slope-between-evergreen-trees-kicking-up-a-plume-of-fresh-powder-in-bright-sunlight/1024457).
Look for a low, dense base, a crest lifting behind the skier and a
separate thinning cloud after unloading. Slow motion and perspective
make these visual references unsuitable for inferring absolute speeds.

## Triksparken and Krasj

Their groomed snow has its own Phong material. `snowGrain` adds the same baked grain to it and
`snowSparkle` the glitter (not on the low tier). Packed tracks, paint and creek ice stay smoother.
The snowmen are modelled in `tools/krasj.py`; run `npm run assets -- models` after exporting.
