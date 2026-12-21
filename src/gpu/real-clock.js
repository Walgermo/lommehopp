// The real clock, captured before ?bench=1 (bench.js) replaces
// performance.now with its virtual 60 Hz clock. For measuring work time.
export const realNow = performance.now.bind(performance)
