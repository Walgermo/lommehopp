// Debug and measurement hooks the game installs on window (see docs/testing.md).
interface Window {
  __GAME__?: any
  __LOMMEHOPP_ASSETS__?: any
  __LOMMEHOPP_BENCH__?: any
  __BENCH_GO__?: any
  __BENCH_ALLOW__?: any
  __LOMMEHOPP_COMPILES__?: any
  __LOMMEHOPP_PASS__?: any
  __LOMMEHOPP_PREWARM__?: any
  __LOMMEHOPP_SHADOW__?: any
}
// Chromium's non-standard heap counters (performance.memory).
interface Performance {
  memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number }
}
