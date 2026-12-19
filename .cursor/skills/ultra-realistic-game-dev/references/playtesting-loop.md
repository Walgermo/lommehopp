# Playtesting loop
Build in the first hours:
- Debug global (window.__GAME__): state, mode, camera, readiness, perf counters.
- Named scenes / teleports; deterministic seeds; toggles for motion, grain, bounce light.
- Playwright harness: load scene, await ready flag, screenshot, assert state.
- Journey tests driving real inputs, logging positions and state transitions; flag jumps/teleports and not-ready collision.
- Visual diff tests for fixed bugs (tiny camera offsets across thresholds, both directions, effects off).
- Video: record runs; review with a video model (sample time ranges at 1–4 fps; for fast events sample higher) incl. audio mix. Or a capture atlas: tile ~12 frames into one image per review.
Loop: reproduce → inspect (screenshot/state/video) → trace code → fix → rerun the same check → keep the test.
Human role: play for look & feel; report screenshot + position + view direction + movement.
