---
name: Ultra-Realistic Game Dev
description: Use when building a high-craft or photorealistic game, 3D scene or custom renderer with an AI agent, or debugging how it looks, feels or performs.
---

# Ultra-Realistic Game Dev

Build high-craft, photorealistic or "juicy" games with an AI coding agent: concept → playable early → long, steered iteration → self-playtesting → polish.

## When to use
- Building a 3D/2D game, interactive scene, or custom renderer where the visual or feel bar is high (photoreal lighting, cinematic camera, polished game feel).
- Debugging visual bugs (flicker, z-fighting, light leaks), performance hitches, or controls that feel wrong.

## 1. Scope the experience, not the features
- Write the brief as **what the player can do and see** plus hard constraints. Example: "Everything I can see should be reachable. Keep distances real." / "Let me walk right up to things, look down at my feet, turn around — the view back must be as convincing as the opening shot."
- Set one explicit quality bar: mood, time of day, lens ("feels like a body camera", "anamorphic lens at sunset"), and what must look right (e.g. "sun hits wet tiles and lights a wall the sun never touches").
- Gather references before coding: real photos for scale/materials/light, generated concept images, video clips, reference games. Iterate concepts first ("too realistic" → "too simple" → "middle ground: neon, more contrast"), then **save the chosen images into the repo** and turn them into a written art-direction doc.
- Use precise vocabulary — you can only ask for what you can name. See `references/graphics-vocabulary.md` and `references/game-feel-vocabulary.md`.
- For big changes, ask for a room-by-room / beat-by-beat walkthrough ("Don't implement yet") and approve before building.

## 2. Run long, and steer while it runs
- Use a long-horizon / persistent mode with an explicit time budget ("Work on this for 6h to get the best result you can"). Give a clock; time spent waiting on tools counts against it.
- **Ask for a playable version early** (the Afterlight first room was playable in 28 min). Play it, then steer with concrete feedback without restarting: "light feels flat, hardly any clutter, make the room bigger and add a drained pool."
- Push detail explicitly and repeatedly: "as much detail outside the hole as in the pool", "textures too repetitive", "100× the rubble". Agents under-detail by default.
- Offload heavy compute (light bakes, 4K frame renders) to local CPU/GPU jobs; they don't burn model tokens. Keep the agent working on other things meanwhile.

## 3. Architecture & delegation
- Own the engine when the look matters: thin framework (e.g. Three.js/WebGL2, Vite) + custom shaders + offline tools (e.g. a C++ path tracer for lightmaps, sharp for textures, Blender for authored meshes, Rapier for physics, Web Audio for synthesized sound).
- Split work across subagents by subsystem: rooms/levels, water, props, lighting, sound, assets. Keep interfaces explicit.
- Procedural content from **seeds** (repeatable); describe objects as data (radius, orbit, seed) and generate geometry only near the player.
- Large worlds: separate physical address (big integer cells + local offset) from render position; camera-relative rendering keeps GPU precision. All systems evaluate at one shared simulation time.
- LOD handoff rules: keep the coarse version visible until all finer children are ready; dither/pixel-mask transitions instead of fading whole objects; visible ground, collision, and hazards for a patch must come from the same generation and become ready together.
- Time-slice heavy work (e.g. ~4 ms/frame resumable terrain jobs); cap world render resolution separately from UI so text stays sharp.
- Authored hero assets: generate multi-angle reference sheets ("clean views from several angles, focus on the wings"), pick one, have the agent model it in Blender, review silhouette/materials, export an optimized runtime asset.

## 4. Rendering pipeline checklist
Decide per effect: **bake** (static light: GI lightmaps, light probes) vs **real-time** (moving lights, reflections, dynamic shadows). Hybrid is usually right.
- [ ] Lighting: direct sun/sky + indirect bounce (GI). Bake multi-bounce lightmaps offline (Afterlight: 768 spp, ≤5 bounces) + probe grid for dynamic objects; store direct and bounced separately so you can toggle bounce (debug key) to verify it.
- [ ] Real-time one-bounce for player lights (flashlight); separate shadow map for moving objects over baked room light.
- [ ] PBR materials with real variation (roughness/wetness: wet tile vs dry concrete must differ); avoid repeating textures.
- [ ] Reflections: planar (mirrored camera) for puddles/water; reflection probes for glossy walls.
- [ ] HDR + exposure, tone mapping, bloom; volumetric haze/light shafts.
- [ ] Anti-aliasing (TAA/TAAU, MSAA, FXAA) chosen to suit the motion.
- [ ] Camera/lens: grain, motion blur, lens flares/anamorphic artifacts, head bob/footstep jolt tied to actual post-collision movement.
- [ ] Detail at scale: instanced micro-debris with culling (hidden rooms, sub-pixel); only large pieces contribute to shadows/bakes.
- [ ] Audio as part of the look: spatial, room-dependent echo, ambience heard through openings, mix-checked from recordings.
Full list: `references/rendering-checklist.md`.

## 5. Give the agent a way to inspect and play (build this early)
- Expose a debug API on the game (e.g. `window.__GAME__`): current state, mode, active camera, readiness flags, perf counters (draw calls, triangles, queued jobs, memory).
- Named test scenes / save states to jump straight to interesting spots.
- Browser automation (Playwright): load scene → wait for ready → screenshot → assert state.
- **Journey tests** with the real controls that log positions/state over time (land, exit, walk, save/reload, take off) — setup scenes don't replace testing the transition.
- Visual regression tests for bugs you fix (e.g. camera on both sides of a doorway 10 µm apart, motion & grain off, frames must match). Keep them — they catch the same bug in new content.
- Watch motion: record gameplay video and have the model review it (video understanding with time-range/fps sampling), or a **capture atlas** — many frames tiled into one image to cut image-read cost ~12×.
- Bug reports to the agent: screenshot + where you were, which way you looked, how you moved. Ask it to save that view and replay the movement after the fix.
- Loop: reproduce → inspect screenshots/state/video → trace code → change → rerun same check.
Details: `references/playtesting-loop.md`.

## 6. Polish & performance pass
- Re-play the golden path and edges (walk into walls, shallow approaches, fast travel); tune speed curves, braking, transitions.
- Game feel: buffering, coyote time, hitstop, screen shake, easing, feedback layering (sound+visual+haptic).
- Measure with repeatable scripted scenarios (geometry, data transferred, discarded work) before/after; then verify real frame time, shader compilation, GPU uploads in a real browser.
- Test at target resolution (incl. 4K) and on touch; provide quality settings and a pause menu.
- For AI/NPC behavior: self-play with populations of variants, keep the best, shape rewards (getting open, spacing), add a value model for lookahead.

## Sources
- https://developers.openai.com/blog/building-afterlight-with-astra
- https://developers.openai.com/blog/how-to-build-games-with-astra
- https://developers.openai.com/showcase/games
- https://developers.openai.com/api/docs/guides/persistent-reasoning
- https://developers.openai.com/api/docs/guides/tools-video-understanding
- X: https://x.com/dabit3/status/2133968616542326813 and linked posts by @Dimillian (2132153148768985162, 2123333836268294258), @dkundel (2131537806073684464), @reach_vb (2125665954495336764), @pvncher (2086137945979773180), @nickbaumann_ (2131796222448894131), @ziwenxu_ (2129076297951322265)
