# Hoppbakke flight posture

On the Hagehoppet table a timed jump can take the reported clearance
from zero to 1.42 course units in one tick. The body used to take its
full airborne lean immediately, then stay almost upright for the rest
of the flight. The clearance changes because the ground falls away.
A hinged rider takes time to rotate.

## Scale and assumptions

[Yu et al., table 1](https://link.springer.com/article/10.1186/s12938-023-01087-x)
report a mean body-to-ski angle of 28.04° (SD 6.66°) for eight subjects
0.30 s into stable flight. [Observations from Olympic ski jumping](https://pubmed.ncbi.nlm.nih.gov/16154402/)
found that jumpers had nearly reached a stable attitude within 0.5 s of
takeoff. These are references for the visual pose. The game retains its
single rigid board, fixed boots and original lift, drag and scoring model.

- Measure the angle from the ankle pivot to the head centre in the ski's
  side view. Cache the extra rotation required for a 28° chord in each
  mould, after accounting for the usual 0.107 rad airborne lean.
- Ease in the ordinary lean and arm sweep over 0.15 simulation seconds.
  Add the flight rotation over 0.05–0.50 s and draw the arms to the sides.
  Counter-rotate the head at the neck by 75% of the extra lean to keep the
  face visible. This shifts the final chord to 29.4–30.4° on the five
  stock moulds. The choice of chord, neck compensation and easing are
  approximations for this articulated toy.
- Use the existing time-to-landing cue to open up, also tapering within
  one course unit of the snow on shallow approaches. Recompute from each
  frame so seeks need no stored animation history. Reduced motion keeps
  its previous pose.
- One course unit represents 80 mm. One simulation second is 120 steps
  and maps to √0.08 seconds at toy scale, before playback speed changes.
  The half-second easing is in the simulation clock, spanning 60 steps.
  It is a visual timing choice, not a measurement of the toy.

## Reproduction

On Hagehoppet from gate 10, trigger Sats on tick 373, then hold left
on ticks 384–408 inclusive. Inspect the lip at 382–384 and the glide at
493. For the modern figure the angle to the board used to change by
6.13° on the release tick and hold at 47.25° during stable flight.
The release step is now under 0.01° and the stable angle is 29.37°.
Check the return to the original pose at 746 and touchdown at 747.
The resulting jump is 305 cm with 13.5 style points.

Run `node --test test/landing-motion.test.mjs test/jump.test.mjs` for
the posture, boot anchors, reversible poses, landing and scoring checks.
