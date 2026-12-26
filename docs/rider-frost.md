# Snow on the skier when the camera turns

High impact on the close rider, low risk. Compare the red suit, ankles and helmet after a carve. The change is local to the existing load mask. No contact, pose, light, exposure, input, geometry or simulation changes.

## Reference and assumptions

A rotation of the camera leaves the surface normal relative to gravity unchanged. See [PBRT, Applying Transformations §3.10.3](https://www.pbr-book.org/4ed/Geometry_and_Transformations/Applying_Transformations) and [Three r188, normalWorld](https://github.com/mrdoob/three.js/blob/r188/src/nodes/accessors/Normal.js). The old graph took a view normal and applied the view rotation again. Use the engine's inverse-view normal and clamp its world Y component to [0,1]. This is a dimensionless upward cosine. The existing artist weights and contact history still determine coverage. The pose can still change it. This is an orientation bias, no measured adhesion, transport or snow mass. One simulation unit spans 8 cm. No new bake or weather dependency.

## Separate the cause

Run `node --test test/toy-reflection.browser.mjs` in Chrome. Hold the actual geometry, albedo and contact load (0.8) fixed. Omit lights, clearcoat, overlays and post effects. Sum blue in a 192² orthographic render, with dry control. A 90° camera roll permutes pixel positions. Probe ±0.00001 rad as well and return. Original WebGL dry 164357, snowy 287115, rolled 170009. This lost 95.4% of the difference. Corrected WebGL 287115 → 287117, WebGPU 287117 → 287115. Each sweep stays within 15 summed levels of its unrolled value.

## Normal route on b0b2f31 and this change

Set localStorage.camera to near and use `/?debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu&fri=123456#fortsett` at 1024×600. Start free ride, drop straight, hold full right from s ≥ 28. For matched renders seed cosmetic Math.random with 34 (LCG 1664525, 1013904223 modulo 2³²), pause the automatic loop and advance whole ticks from reset with elapsed = tick × √0.08 / 60 seconds. Capture ticks 790–1010 every 10 ticks (21.21 fps at normal rate), original effects including blur. Repeat 390×844 with renderer=webgl and grafikk=ytelse at ticks 790, 900, 980, 1010.

Tick 980 has the same measured frost load 0.599226 and pose. At least one RGB channel changes by >12/255 on 959 pixels (697 above 32, peak 156), confined to the rider region x474–575 y290–432. Portrait has 1353 (1000 above 32, peak 166). Limited whole-frame area. The effect is strongest on a snowy, closely framed rider.

At tick 1010 alternate ABBA three times, two warmups and five draws per block. Chrome desktop median milliseconds per draw including queue wait on WebGPU 13.80 → 13.63. WebGL with finish 0.76 → 0.90 (submission-sensitive, ranges 0.42–0.88 and 0.72–1.14). Short noisy samples, no speed claim. At tick 980 both builds have 95 calls / 572899 triangles / 46 textures on quality and 48 / 236301 / 19 on low. Renderer memory 109069384 → 109069128 bytes and 28730488 → 28730280 respectively. No new assets. Portrait is a desktop viewport. Physical phones and sustained cost untested.
