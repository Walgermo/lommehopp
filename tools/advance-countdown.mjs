import assert from 'node:assert/strict'

// The browser checks drive requestAnimationFrame by hand. Step just to the
// release frame, leaving the first simulation tick to the calling test.
export async function advanceCountdown(page) {
  await page.locator('body[data-mode=countdown]').waitFor({ state: 'attached', timeout: 8000 })
  const labels = await page.evaluate(() => {
    const seen = new Set()
    for (let i = 0; i < 35 && document.body.dataset.mode === 'countdown'; i++) {
      window.paint((window.now = (window.now || performance.now()) + 90))
      const label = document.getElementById('startCount').textContent
      if (label) seen.add(label)
    }
    return [...seen]
  })
  assert.deepEqual(labels, ['2', '1', 'Kjør!'])
  assert.equal(await page.getAttribute('body', 'data-mode'), 'run')
}
