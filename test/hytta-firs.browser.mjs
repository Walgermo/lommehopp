import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";

test("Hytta firs shade the approach and the skier together", async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 960, height: 540 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/probe?*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<canvas></canvas>" }),
  );
  await page.goto(
    server.resolvedUrls.local[0] + "probe?renderer=webgl&grafikk=kvalitet",
  );
  const samples = await page.evaluate(async () => {
    const { makeView } = await import("/src/krasj/hytta/view.js");
    const { freshRun, step, HZ } = await import("/src/krasj/hytta/physics.js");
    const { direction } = await import("/src/krasj/hytta/direction.js");
    const canvas = document.querySelector("canvas");
    const view = await makeView(canvas, document.createElement("video"));
    const run = freshRun();
    while (run.tick < 90) step(run, 0);
    const output = new OffscreenCanvas(960, 540).getContext("2d", {
      willReadFrequently: true,
    });
    const render = view.renderer.render.bind(view.renderer);
    let cast = true;
    view.renderer.render = (scene, camera) => {
      const trees = scene.getObjectByName("Hytta · snøtunge graner");
      if (trees && !cast) trees.castShadow = false;
      return render(scene, camera);
    };
    function sample(enabled) {
      cast = enabled;
      view.renderer.updateFrame();
      view.draw(run, run.tick / HZ, "run", 0, direction(), 1, false);
      output.drawImage(canvas, 0, 0, 960, 540);
      const red = (x, y) => {
        const data = output.getImageData(x, y, 18, 18).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += data[i];
        return sum / (18 * 18);
      };
      return [red(90, 305), red(471, 335), red(830, 371)];
    }
    sample(true);
    return [sample(true), sample(false), sample(true)];
  });
  assert.deepEqual(errors, []);
  t.diagnostic(JSON.stringify(samples));
  const [first, clear, last] = samples;
  for (const shadow of [first, last]) {
    assert.ok(clear[0] - shadow[0] > 30, "snow under branches");
    assert.ok(clear[1] - shadow[1] > 8, "red suit under branches");
    assert.ok(Math.abs(clear[2] - shadow[2]) < 4, "open snow stays lit");
  }
});
