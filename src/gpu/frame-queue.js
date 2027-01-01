// Keep CPU work overlapped with the GPU, but don't let a burst of fast
// submissions turn into a synchronous wait inside a later queue.submit().
export function frameQueue(queue, limit = 5) {
  const pending = []
  function complete() {
    pending.shift()
  }
  return () => {
    const done = queue.onSubmittedWorkDone().then(complete, complete)
    pending.push(done)
    return pending.length >= limit ? pending[0] : undefined
  }
}
