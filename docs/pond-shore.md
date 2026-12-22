# Shore wash in Vannsklie

The pond used to end in a straight line. The wave solver damped the wake to about 2 % of its
height before it reached a bank, and nothing happened on the snow when it did.

- `src/gpu/wave-field.js`: damping per step is 0.982 (was 0.958), so the swell survives ten units.
- `src/pond/shore-field.js`: a strip around the whole waterline, 1144 columns by 32 cells of 0.12
  units. Each column solves shallow water with momentum and a wet/dry front at 60 Hz, driven by the
  pond's wave height just inside the edge. Neighbours level out. It also stores moisture, foam that
  moves with the sheet, and foam left on the snow. When the skis leave the pond, the bow wave and a
  tongue of water follow them up the ramp. Columns at rest cost nothing.
- `src/pond/shore-surface.js`: draws that state in the snow's own material, so there is no extra
  draw call and nothing to sort against the transparent pond.
- `shoreGround()` is both the mesh and the bed of the simulation. Change the snow there.

The wash runs on the CPU on both backends, from recorded ticks, so replays repeat it exactly. With
WebGPU the pond's waves live on the GPU; a coarse CPU copy feeds the shore instead of a readback.
It is only a picture: the physics and the scores never read it.
