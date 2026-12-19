# Dynamic GI (LOM-16)

Thin runtime indirect for the night flashlight path: analytic snow-patch bounce + dual-HG scatter + temporal EMA.

- Module: `src/gpu/dynamic-gi.js`
- Wired: night spray / flurry in `src/spray.js`
- Bench (CPU, no GPU claim): `node tools/bench-dynamic-gi.mjs` → [`dynamic-gi-bench.json`](./dynamic-gi-bench.json)
- Tests: `node --test test/dynamic-gi.test.mjs`

Design + bake/dynamic boundary: Project store `docs/lightweight-dynamic-gi.md`. The module is on `main`; bounce currently lights night spray, not the piste or jumper.
