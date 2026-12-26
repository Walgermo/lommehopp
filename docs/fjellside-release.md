# Fjellside countdown to chase

High visual impact in portrait and near chase. Low risk. Only the last 0.91 s of the Fjellside chase countdown can change. The cabin camera ended at the chase position and field of view but missed its sky tilt. The last lookAt replaced the camera rotation. Blend in the same margin-limited tilt after that aim, using the same smooth weight as the rest of the shot. The existing targets are 0.08 rad portrait and 0.128 rad landscape before the binding clearance limit. The launch position and framing depend on lane and lens, so reuse the live calculation. The skiers and the actual race camera are unchanged. First person and reduced motion retain their deliberate cuts.

A [perspective projection](https://www.pbr-book.org/4ed/Cameras_and_Film/Projective_Camera_Models) sends a ray at elevation θ relative to the lens to a vertical screen offset of 0.5 × height × tan(θ) / tan(vertical FOV / 2). The measurements below project the rider origin through the actual camera matrices. That anchor approximates the binding location. It does not track animation of individual limbs.

## Reproduce

Open /?race&debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu. Select Fjellside, Nært, centre lane, no steering. Repeat with Oversikt at 390×844 on WebGL Ytelse. Compare the last countdown view to the first playable frame. Use a 2.65 s countdown, createRun(0), dropFrame with solo true, and the same clock on both sides. For matched frames seed Math.random with 34 using the 32-bit LCG (1664525, 1013904223). Sweep ±5 µs and offset the camera horizontally by ±0.0000625 units (5 µm at 8 cm per unit). Return in reverse. Measure the absolute change in the anchor's pixel Y. The 24 fps motion check spans −21/24 to +3/24 s, normal effects and three ticks of video after release.

| Camera | Across the boundary, px | Last 1/24 s, px |
| --- | --- | --- |
| WebGL portrait wide 390×844 | 61.69 → 0.83 | 80.79 → 19.3 |
| WebGPU near 960×540 | 59.70 → 0.30 | 79.67 → 9.4 |

Both sweeps gave the same magnitudes in reverse. Landscape wide was already continuous (0.06 px before). The motion interval includes the expected downward drop. Pose, FOV and projected anchor matched from the signal onwards. The independent cabin visibility change in #184 is absent in these isolated comparisons.

Run `node --test test/freeride-follow.browser.mjs` to check the centre and both outside lanes at x = ±9, near and wide, 1280×720 and 390×844, forward and back. The new assertion failed at 96.55 px on b0b2f31. It allows 2 px for the small existing shift in the chase eye.

## Render cost

At −0.04 s on desktop Chrome, six pairs of alternating order, three warmups then four synchronized draws per side. Median GPU timestamps in ms were 6.36 → 6.93 near WebGPU and 1.60 → 1.70 portrait WebGL. An initial three-pair run gave 7.81 → 7.94 and 1.57 → 2.54. Timing varies with framing and host load. Do not infer a sustained rate. Near remained at 114 draws, 276193 triangles and 84007728 renderer bytes. Portrait remained at 71, 261953 and 49632123. No extra assets, passes or targets. Physical devices untested.
