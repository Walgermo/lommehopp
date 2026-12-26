# Ski contact before touchdown

In Fjellside and Frikjøring the binding can still be airborne after the
shovel crosses the snow. In an unsteered run on Frikjøring 123456, the last
airborne frame buried 98 of 178 lacquer vertices before snapping the rider
upright by 17.54° in one tick.

## Geometry

[Inertial measurements of ski pitch during landing preparation](https://pmc.ncbi.nlm.nih.gov/articles/PMC6603655/)
and a [review of landing biomechanics](https://link.springer.com/article/10.1007/s42978-020-00096-9)
motivate changing the attitude on approach. These are human observations.
The toy uses its own geometry and recorded motion, with no added impulse.

One course unit is 80 mm. The modern board spans 212 mm. Its existing
contact model uses 1.33 units ahead of the binding and 1.06 behind,
excluding the upturned shovel. Angles in code are radians.

1. Resolve the sampled terrain gradient along the ski heading. The closing
   speed is the vertical speed of the surface beneath the moving binding
   minus the binding's own vertical velocity.
2. Estimate the low end's vertical reach below the binding plane using
   `landingClearance`. For pitch p and incline i this is the larger of
   `1.06 sin(p − i)` and `−1.33 sin(p − i)`, divided by `cos(i)`.
3. Ease toward the first grounded pose within twice that clearance, capped
   at 1.8 units. Reject rising motion and rock glides. Ease the effect in
   over 0.5–2 units of travel and 0–1.5 units per simulation second of
   closing speed. These are visual blending choices.
4. Estimate the remaining pitch error from the two existing filters.
   The simulation keeps 84% and the grounded renderer keeps 16% of that,
   plus 19% of the player's trim. Only turn in the direction that raises
   the low end. The ground pose still uses its own actual height samples.

The correction runs on the rendered rider after snow contacts. Ground,
crash, scoring, ski camera, and replay records keep their original values.
Each draw uses the current slope and recorded state, without an extra
height query or cached animation. Sloped, curved or deformed snow and
strong trim can still clip the board. This is a local plane estimate.

## Reproduce

Start in the middle without steering, hopping or changing pitch. Check
Fjellside in first person at ticks 873–874 and Frikjøring seed 123456
in the near camera at 859–860. Tick numbers refer to 120 Hz simulation
steps. In the second case the lacquer clears the sampled snow triangles
and the pitch change at contact is about 0.15°.
Run `node --test test/ski-motion.test.mjs test/rock-glide.test.mjs` to
check both approaches, trim, clearance limits, replay and rock contacts.
