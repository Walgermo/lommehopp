# Credits and licenses

The [MIT license](LICENSE) covers the original Lommehopp code and assets, including the procedural model generators and the score for “Ryggvind”. The third-party work below retains its own terms. Keep [NOTICE.txt](public/NOTICE.txt) with the browser build. Vite copies it to the site root.

## Rendering and typography

| Source | Contribution | License |
| --- | --- | --- |
| [Blender Studio Human Base Meshes v1.4.1](https://download.blender.org/demo/asset-bundles/human-base-meshes/) | Head topology adapted for the Fjordrush family in `tools/hikers.py` and `public/hikers.glb` | CC0 |
| [Three.js](https://github.com/mrdoob/three.js) | Scene rendering, loaders and geometry utilities | MIT |
| [Caldera v1.0.0](https://github.com/gokayfem/caldera/releases/tag/v1.0.0) by gokayfem | Selected BaseColor, AO, Roughness and Normal maps repacked into linear detail textures in `public/caldera/` by `tools/pack-caldera.mjs` | MIT |
| [shader-skills](https://github.com/gokayfem/shader-skills) by gokayfem | GLSL adaptations for atmospheric scattering, noise, light shafts, [water optics and wave filtering](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/water.glsl) and camera effects, [blackbody colour](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/color.glsl) for rail sparks | MIT |
| [glsl-studies](https://github.com/gokayfem/glsl-studies) by Gökay Aydoğan | [Terrain studies 01, 28–30 and 51](https://github.com/gokayfem/glsl-studies#terrain) and [liquids 01, 02 and 12](https://github.com/gokayfem/glsl-studies/tree/main/liquids/lib) for water entry, dispersing ripples, swell, glacial relief, wind-loaded snow, shoreline ice and valley mist, wind, foliage, [Alpine Valley ripples and height fog](https://github.com/gokayfem/glsl-studies/blob/main/showcases/examples/example-alpine-valley.glsl) and material studies, [spark shower 06](https://github.com/gokayfem/glsl-studies/blob/main/vfx_realistic/lib/06_thermite_molten_spark_shower.glsl) adapted for rail contact, the three-wavelength Planck colour from [thermal 06](https://github.com/gokayfem/glsl-studies/blob/main/thermal/lib/06_cooling_blackbody_ember_cracks.glsl) for the Hytta hearth flames, and the blackbody ramp from [fuel-air fireball 01](https://github.com/gokayfem/glsl-studies/blob/main/vfx_realistic/lib/01_fuel_air_fireball_explosion.glsl) for the Hytta fireworks sparks and the burning crate | MIT |
| [Barlow and Barlow Condensed](https://github.com/jpt/barlow) by the Barlow Project Authors | Interface typefaces, packaged by Fontsource | SIL Open Font License 1.1 |
| [Racing Sans One](https://fonts.google.com/specimen/Racing+Sans+One) by Pablo Impallari and Rodrigo Fuenzalida | Display typeface, packaged by Fontsource | SIL Open Font License 1.1 |

The [Nazaré Waves Simulator](https://github.com/pwittchen/nazarewav.es) by Piotr Wittchen was a visual reference for crossing swells, crest lighting and foam breakup in Fjordrush. Its code and assets are not bundled.

[AnyWater](https://github.com/apekshik/anywater) by apekshik and its [Breakwater](https://github.com/apekshik/anywater/tree/main/interactions) study informed Fjordrush’s wave sampling, slope-dependent highlights, underwater refraction, motion-stretched spray and returning foam. Lommehopp implements these effects independently using its own real-time wave field. Its [Strand shoreline](https://github.com/apekshik/anywater/tree/main/shoreline) informed the wash on the snow in Pond Skimming: one moving contact line, a bed that remembers moisture, and stranded foam that opens as it drains. The pond solves its own shallow water live and draws its own foam. No AnyWater code, assets or simulation caches are bundled.

[Swash](https://github.com/Zicore/swash/tree/4aac29721a0c83984e98498414086ebcfc0d335f) by Zicore informed the separation of shallow-water waves, foam density and optical detail in Pond Skimming, and later the screen-space water reflection / opaque guard-band path (`src/gpu/screen-reflection.js`). The pond uses its own fixed-depth solver and TSL materials. No Swash source or assets are bundled.

<details>
<summary>Swash reference license</summary>

```text
MIT License

Copyright (c) 2026 Zicore

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>

The [Norwegian guide](docs/GUIDE.md) links individual shaders, rendering references and examples of vintage ski toys that inspired the 3D models. The project includes its own renders. Linked product photographs belong to their respective owners.

## Field recordings and voices

These recordings were released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The game uses edited, filtered and re-encoded excerpts. Web Audio varies the mix during play.

| Files under `public/` | Recordings |
| --- | --- |
| `fall/splash.mp3` | [nilbul, Water splash](https://freesound.org/people/nilbul/sounds/404829/) |
| `fall/plunge.mp3` | [Kraftaggregat, Rocks Thrown in Water](https://freesound.org/people/Kraftaggregat/sounds/737644/) |
| `voss.mp3` | [Lydmakeren, Alpine ski POV, Vossestrand](https://freesound.org/people/Lydmakeren/sounds/567839/) |
| `fall/contacts.mp3` | [Craig Smith, Body falls in hard snow](https://freesound.org/people/craigsmith/sounds/675895/), [Elements-Library, Hard Impact on Snow](https://freesound.org/people/Elements-Library/sounds/683786/), bajko’s [snowball hit 03](https://freesound.org/people/bajko/sounds/378058/) and [snowball hit 02](https://freesound.org/people/bajko/sounds/378059/) |
| `fall/snow*.mp3` | [IgnasD, Walking on snow sound](https://opengameart.org/content/walking-on-snow-sound) |
| `fall/puff*.mp3`, `fall/cry*.mp3`, `fall/yell*.mp3` | [HaelDB, Male Grunt/Yelling sounds](https://opengameart.org/content/male-gruntyelling-sounds) |

“Fjord Dash” by walgtech (`public/music/fjord-dash.mp3`) is the official Lommehopp theme and plays in Fjordrush. “Fjord Ascent” by walgtech (`public/music/fjord-ascent.mp3`), “Fjord Breakbeat” (`public/music/fjord-breakbeat.mp3`), both versions of “Half-Down the Slope” (`public/music/half-down-the-slope.mp3` and `public/music/half-down-the-slope-2.mp3`) and “Fjorden at Dusk” (`public/music/fjorden-at-dusk.mp3`) were supplied for use in Lommehopp. The MIT license for the code does not grant rights to reuse these recordings.

The previous `egga.mp3` and `puls.mp3` stems are synthesized by [Ryggvind.py](tools/Ryggvind.py) without external music samples.

## Server and tools

[The Vercel Blob SDK](https://www.npmjs.com/package/@vercel/blob) is licensed under Apache-2.0. [Astronomy Engine](https://github.com/cosinekitty/astronomy) by Don Cross is licensed under MIT and generates sky data through [tools/sky.mjs](tools/sky.mjs). The [lockfile](package-lock.json) records the npm packages and versions used by the project. See each package for its license.
