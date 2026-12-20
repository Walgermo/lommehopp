// Keep the most recent heat in this tab, including when "Leave room"
// returns to the entry page. Never store the room, tickets or profile code.
const key = 'rush-reel-v1'

export function rememberReel(profileId, clips) {
  if (!profileId || !clips.length) return
  try {
    const first = clips[0].frames[0]
    const shots = clips.map(({ frames, ...clip }) => {
      const start = Math.max(0, frames.findLastIndex(f => f.time <= clip.start))
      return {
        ...clip,
        frames: frames.slice(start).map(({ time, riders, slides }) => ({ time, riders, slides })),
      }
    })
    sessionStorage.removeItem(key)
    sessionStorage.setItem(key, JSON.stringify({ profileId, seed: first.seed, layout: first.layout, looks: first.looks, shots }))
  } catch {
    // The lobby still has its in-memory copy if private browsing or quota blocks storage.
  }
}

export function recallReel(profileId) {
  if (!profileId) return []
  try {
    const reel = JSON.parse(sessionStorage.getItem(key))
    if (reel?.profileId !== profileId || !Number.isInteger(reel.seed)) return []
    for (const clip of reel.shots) {
      if (!clip.frames.length || !(clip.duration > 0 && clip.duration <= 4)) return []
      for (const frame of clip.frames) {
        if (!frame.riders?.length || !Array.isArray(frame.slides)) return []
        frame.seed = reel.seed
        frame.layout = reel.layout ?? 1
        frame.looks = reel.looks
      }
    }
    return reel.shots
  } catch {
    return []
  }
}

export function downloadFilm(file) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
