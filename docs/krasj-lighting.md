# Fjellvik lighting

Krasj uses a local 2D light field for starlit snow, the arcade floors and the contents of the rooms. It supplements the existing sky, sunlight and shadows. Both rendering backends consume the same data. Replays of the original course use the original renderer.

## Changing a light

1. Move the visible fixture in `src/krasj/lodges.js` or `landmarks.js`. Match the emitter in `tools/bake-krasj.mjs` and the optional halo in `src/krasj/mist.js`.
2. Run `node tools/bake-krasj.mjs` and include `src/krasj/fjellvik.bin` in the change. Also rebake when moving a building, changing a glass target or changing the order of the panes.
3. Run `node --test test/krasj-hrc*.mjs`. Chrome is required for the two renderer checks. Compare a night replay through Kafé Sol on each renderer, forward and backward across the first window.

The independent solver in `src/gi/reciprocal-hrc.js` follows the principle described in [Orion Reed’s Reciprocal HRC demo](https://orionreed.github.io/radiance/reciprocal-hrc/), building on [Holographic Radiance Cascades](https://arxiv.org/abs/2505.02041). Two sweeps cover both axes. Short segments carry outgoing radiance at each end and a transmission factor. Longer segments combine these quantities in series. Odd offsets split between two paths. The reverse sweep uses the transpose of those same merges with a slope weight applied at the top. Swapping the emitter and receiver preserves the transfer for fixed opacity. The CPU test checks this property before any quantization or grading.

## What gets approximated

The generator solves 128 × 128 neighbourhoods. It stores a 192 × 936 byte base field and seventeen 64 × 64 byte differences, 249,344 bytes total. Each difference measures the extra light admitted by opening one pane. Adding these first-order changes handles simultaneous breaks cheaply. It omits interactions that need two panes to open along a single path. Integer accumulation before display clamping keeps rewind exact even in saturated overlap. A seek updates the texture once when the set of broken panes changes.

The model uses a scalar warm source tint, approximate receiver height and material response. Moving props receive light. Their real-time shadows still come from the original shadow pass. Ripples modulate the projected light near the pier. The harbour uses no extra scene capture. The current implementation has no full 3D light transport or per-frame cascade solve.

[Lazy Luigi’s technical thread](https://x.com/theLazyLuigi/status/2134437374218195169) inspired the local terrain and shelter samples for low mist, the phased wing joints in a single flock mesh, and the delayed movement of the rider’s head and arms. The mist geometry follows the course and uses depth testing. Poses come from the fixed simulation trail and hit times so seeking never needs a separate animation history.

## The other courses

Fjellside, Hoppbakke, Frikjøring, Triksparken, Vannsklie and Fjordrush use the same solver in small 32 × 32 patches at course creation. `src/gi/course-field.js` clusters nearby lamps and packs the results into one single-channel texture. On the endless slope a 320 m window reuses a solved ice footprint. Moving across a 64 m boundary or seeking a replay updates the existing texture from the seeded ice function without generating terrain chunks.

Use `courseLighting` in `src/gi/course-light.js` to bind a field. A source is `[x, s, power, radius, optionalHaloHeight]` in metres with downhill distance `s = -z`. Blockers are `[x, s, width, depth, opacity]`. Include a matching fixture where appropriate. Apply light to the receiving material once, multiplying by its albedo where it carries markings. The material keeps its original emissive contribution. Call `rider` when changing outfits and `dispose` on course replacement to release shared materials.

The receiver shader reads the field in world space. Transparent mist follows terrain samples and uses the same light. The shared flock batches wing articulation into one mesh. Secondary motion derives from run state and the replay clock. None of these effects supplies inputs to physics, water displacement, recordings or scores. The village retains its own window responses and breakable scenery.

Run `node --test test/{alpine-light,course-light,krasj-gulls,krasj-hrc}.test.mjs` for field transport, camera cuts, pooling and animation. Use `npm run test:rendering` to inspect both backends, and compare night replays for the strongest light contrast.
