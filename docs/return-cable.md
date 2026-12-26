# Stabilising the downhill gondola cable

Watch the upper right in Frikjøring. The return cable flickered between a
black dotted line and a blurred grey thread. The earlier crossing fix
covered transverse haul ropes. The five-sided return tube has its own
radius and turns almost end-on in the descent.

## Reproduce

Open `/?debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu&fri=123456#fortsett`.
Start in the centre, leave controls neutral and follow from behind. At
tick 480 the skier has travelled 28.647 units. Captures against c791ac6
used a 960 × 540 fixed canvas, visual seed 34, and the same inputs and
chase motion every four simulation ticks from 432 to 564. Repeat in WebGL
Ytelse and portrait at 390 × 844.

Following [GPU Gems 2, chapter 22](https://developer.nvidia.com/gpugems/gpugems2/part-iii-high-quality-rendering/chapter-22-fast-prefiltered-lines),
expand just the raster support and estimate one-pixel box coverage
perpendicular to the projected tangent. Each ring uses its actual
Frenet tangent, with a guard when the view is parallel. The pentagon's
apothem sets the minimum support. Radius 0.029 × 80 mm = 2.32 mm. The
physical tube stays in the shadow map. Keep the station steel and the
transverse filter's X axis. The assumed uniform steel finish trades
unresolved texture for fractional coverage. This approximates depth of
field and may affect sorting against other transparent objects.

## Isolate shimmer

Freeze tick 480. Shift camera X ±0.001 course units (±0.08 mm), leaving
orientation, scene, clock and lens settings fixed. Traverse both ways
and return to each pose. Measure the largest absolute RGB-channel change
and count pixels above 32 in x = [630,960), y = [0,240).

| Renderer | Max change / 255 | Pixels over 32 |
| --- | ---: | ---: |
| WebGPU Kvalitet | 136 → 2 | 21 → 0 |
| WebGL Ytelse | 123 → 19 | 29 → 0 |

Repeated poses stayed within five levels across the whole frame.
A separate draw with only the return cable hidden identified the line.
In WebGPU the mean absolute change in peak cable darkness between
adjacent rows fell from 28.89 to 0.34 levels. The cable is softer in
the distant focus plane. In portrait this part of the wire is almost
entirely out of view. No claim of a portrait improvement.

## Budget and limits

Six alternating pairs of five warmed draws in Chrome at tick 480,
completion waits included. Median wall ms per frame were 1.34 → 1.37
on WebGPU and 0.29 → 0.27 on WebGL, with portrait 0.27 → 0.27.
WebGPU stayed at 55 calls, 200,245 triangles, 46 textures and WebGL at
34 calls, 198,045 triangles, 19 textures. Renderer memory increased
by 25,258 and 23,764 bytes respectively. No new texture or pass.
Short desktop samples do not establish sustained or phone performance.

The return path and its support layout are unchanged. Adding towers at
the bends would put new scenery inside the skiable area. The return
line also appears in Fjellside and Rush. Their smoke tests cover play
and camera continuity, without quantifying the cable there.
