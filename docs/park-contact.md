# Triksparken landing contact

A failed flip can leave the skier hanging above the powder while its shadow slides downhill. The six fixed centreline probes follow neither the moving helmet and arms nor the edges of a rolling ski.

## Geometry and scale

The game simulates course metres at 120 Hz and photographs a 1:12.5 miniature. One course metre is 80 mm on the toy. At each landing the central groomed surface has grade −0.18 and world Z equals −s. The planar centre extends past the whole mould. The test checks the longitudinal footprint at all three jumps with and without the optional pop.

[MIT's discussion of rigid contact](https://underactuated.mit.edu/multibody.html) gives the non-penetration condition. [The support function in dyn4j](https://dyn4j.org/2010/04/gjk-gilbert-johnson-keerthi/) describes finding the extreme vertex along a direction. For a plane, a triangle's lowest clearance occurs at a vertex. Project the posed surfaces onto (0, 1, grade) and subtract the plane intercept. Leaving the normal unnormalised gives the vertical correction directly. Use the current helmet, arms, boots and ski geometry, including twin tips and the shader's flex profile. Existing bounding spheres can exclude rigid meshes. The flexing ski always gets a full check. The loose scarf cannot support the toy.

The rendering assumption is that a tumbling skier slides in sustained contact. The last 1.6 course metres of rotating descent ease excess clearance away as the boots approach the snow. A protruding tip can reach the surface sooner. Recovery releases the constraint over 80 ms, inside the existing 20-tick settling period or the 1.1 s tumble. The handoff timings are visual choices. The solver changes only the rendered pivot height. It adds no dynamics, impulses, snow displacement or recorded state. Straight launches and normal skiing retain their previous contact path. Shadow, snow residue and focus follow the posed rider.

## Repeat the check

Open `/triksparken.html?debug=1&prewarm=0&vaer=sol&grafikk=kvalitet&renderer=webgpu` at 960 × 540. Use the modern mould, ordinary run camera and no pop. From `createRun()`, supply mask 1 (↑) on steps 389–440 inclusive and zero elsewhere. Touchdown is step 610. At step 629, s = 80.795, the lowest vertex was 49.70 mm above the snow. Check the ski edge again at step 711. For the portrait repeat use Alpine, mask 2 (↓), 390 × 844, `grafikk=ytelse&renderer=webgl` and step 611.

The independent measurement transforms stock GLB vertices to world space and computes the minimum vertical gap to the plane after each pose, including flex. For each of five moulds use masks 1, 2, 5 and 6 starting on step 389 and ending on either 440 or 570, plus mask 4 ending on 620. Sample all positive crash counters on steps 610–742. Of 5,985 poses, 2,112 missed by over 8 mm in the old view. None do after correction. The range changed from −12.78…+62.11 mm to within 1.06 mm of the plane, including the final release back to the ordinary ski height. The metric covers static moulds and animated poses on the ideal piste. It excludes granular snow deformation and custom outfits.

Run `node --test test/park-contact.test.mjs` for independent vertex checks, bidirectional rotations, handoffs and course geometry.
