# Triksparken grab pose

At full grab the old 1.58 radian bend applied equally to a standing figure and
to a figure already folded at the waist. A backflip on the first jump could
put the helmet through the board.

[Freestyle grab technique](https://www.ussportscamps.com/tips/three-basic-freestyle-grabs-for-skiing)
uses leg compression to bring the lower body closer to the hands. The game
already bends the knees. The toy keeps its stylised two-mitten pose with each
wrist aimed 0.09 course metres outside the knee, an artistic allowance of
7.2 mm at 80 mm per course metre. This approximates a grab without modelling
a grip on a binding.

## Fit the arms to the posed figure

After the rig has applied the tuck and landing cues, measure the shoulder,
hip, knee and wrist in the torso frame. In side view the hip, shoulder and
target form a triangle. Its third side is the rigid shoulder-to-wrist span
with the squared lateral separation removed from its squared length.
Use the [law of cosines for a two-link chain](https://physika.readthedocs.io/en/latest/tutorials/inverse_kinematics_two_bone.html)
to get the required hip angle, then ease from the current angle around the
line through both hips. Rotate the moulded arms together with their forearms
to point each wrist at its target. The feet and board keep their original pose.

This assumes the symmetric arms and hips of the stock moulds. The cosine is
clamped at the reach limits. The rig resets before each frame, so the solve
can run in either time direction. Only two extra scratch vectors persist per
rider. The required angle depends on the model, compression and landing
motion. Recompute it during grabs without sampling the scene or storing a
pose table.

## Repeat the check

On the first lip with no pop, feed ArrowDown on ticks 389–500 and Space on
419–520 inclusive at 120 Hz. Inspect tick 450 in the run camera. The
modern and Alpine figures should both keep their heads on the boot side
of the board. Check entry at 418–419 and release at 534–535 in both
directions. Run `node --test test/park-grab.test.mjs` for wrist alignment,
hip and leg stability, arm lengths and reversible blending on five moulds.

In this backflip the modern figure had 577 head vertices through the
running plane at tick 450 and Alpine had 2,048. Both counts fell to zero.
The check selects head vertices over the central rectangle in rider-local
course metres (|x| < 0.19, −1.26 < z < 0.76) and counts y < 0. This detects
gross crossings only. It omits the curled tips, actual deck thickness and
wardrobe accessories.
