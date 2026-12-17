import { t } from '../i18n.js'
import { blendContact, sampleFinish } from './joints.js'
// Keep just enough history to find the beginning of a two-second tumble,
// even when the new high score arrives on the final tick of the fall.
export function createHighlights() {
  let recent = [],
    best,
    finish,
    recording

  function record(state) {
    if (state.phase !== 'race' && state.phase !== 'results') return
    let prev = recent.at(-1)
    if (prev && (state.round !== prev.round || state.seed !== prev.seed)) {
      recent = []
      prev = best = finish = undefined
    }
    if (!state.riders.length || (prev && state.time <= prev.time)) return

    // Snapshots belong to the server. Never retain the client's predicted poses.
    const sample = {
      ...state,
      riders: state.riders.map((r) => ({ ...r, stats: { ...r.stats } })),
      slides: state.slides.map((s) => ({ ...s })),
    }
    recent.push(sample)
    while (recent.length > 2 && recent[1].time < state.time - 3.4) recent.shift()
    for (const clip of [best, finish]) {
      if (clip && clip.frames.at(-1).time < clip.start + clip.duration * clip.rate) clip.frames.push(sample)
    }
    if (!prev) return

    function cut(r, kind, title, start, rate = 1) {
      return {
        kind,
        title,
        focusId: r.id,
        start: Math.max(recent[0].time, start),
        duration: 3.5,
        rate,
        frames: recent.slice(),
      }
    }
    for (const r of sample.riders) {
      const before = prev.riders.find((p) => p.id === r.id)
      if (before && r.stats.fall > Math.max(before.stats.fall, best?.score ?? 0)) {
        const onset = sample.time - (2 - r.fall)
        best = cut(r, 'fall', t('Villeste fall · ') + r.name, onset - 1)
        best.score = r.stats.fall
      }
    }
    const winner = finish ? null : finishers(sample)[0]
    if (winner && winner.finish >= recent[0].time * 1000) {
      finish = cut(winner, 'finish', t('Først i fjorden · ') + winner.name, winner.finish / 1000 - 1.6)
    }
  }

  function pick(state) {
    record(state)
    const clips = best ? [best] : []
    if (finish) {
      const [a, b] = finishers(state)
      const marginMs = b && b.finish - a.finish
      if (marginMs <= 600) {
        const title =
          marginMs === 0
            ? t('Delt førsteplass')
            : t('Målfoto · ') + (marginMs < 1 ? t('under 1') : Math.round(marginMs)) + ' ms'
        // Slow the final approach and both splashes on the same clock used by exports.
        clips.unshift({
          ...finish,
          title,
          marginMs,
          rivalId: b.id,
          start: Math.max(finish.start, a.finish / 1000 - 1.1),
          duration: 4,
          rate: 0.5,
        })
      } else clips.push(finish)
    }
    return clips
  }

  async function save(canvas, draw, clip) {
    if (recording) throw new Error(t('Et klipp lagres allerede.'))
    recording = new AbortController()
    try {
      const file = await capture(canvas, draw, clip, recording.signal)
      if (navigator.canShare?.({ files: [file] }) && navigator.userActivation?.isActive) {
        try {
          await navigator.share({ files: [file], title: clip.title })
          return true
        } catch (e) {
          if (e.name === 'AbortError') throw e
        }
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(file)
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      return true
    } finally {
      recording = null
    }
  }

  function dispose() {
    recording?.abort()
    recent = []
    best = finish = undefined
  }

  return { record, pick, frame, save, dispose }
}

function finishers(state) {
  return state.riders.filter((r) => r.finish != null).sort((a, b) => a.finish - b.finish)
}

function frame(clip, elapsed) {
  const time = clip.start + Math.max(0, Math.min(elapsed, clip.duration)) * clip.rate
  const i = clip.frames.findLastIndex((s) => s.time <= time)
  const a = clip.frames[i],
    b = clip.frames[i + 1]
  // The server can end the heat at the instant of water contact. Let the
  // splash and wake finish animating on the replay clock.
  if (!b) return { ...a, time }
  const u = (time - a.time) / (b.time - a.time)
  const riders = a.riders.map((r) => {
    const next = b.riders.find((n) => n.id === r.id)
    if (next?.finish != null && r.finish == null) return sampleFinish(r, next, a.time, time)
    if (!next || (r.fall && !next.fall && next.finish == null)) return r
    const out = { ...r }
    for (const k of ['x', 'y', 's', 'v', 'vx', 'vy', 'lean', 'tilt', 'air']) out[k] += (next[k] - r[k]) * u
    blendContact(out, r, next, u)
    if (r.fall && next.fall) {
      out.fall += (next.fall - r.fall) * u
      out.spin += (next.spin - r.spin) * u
    }
    return out
  })
  return { ...a, riders, time }
}

async function capture(source, draw, clip, signal) {
  if (!window.MediaRecorder || !source.captureStream) throw new Error(t('Nettleseren støtter ikke filmopptak.'))
  const canvas = document.createElement('canvas')
  const scale = Math.min(
    1,
    1280 / Math.max(source.width, source.height),
    720 / Math.min(source.width, source.height),
  )
  canvas.width = 2 * Math.round((source.width * scale) / 2)
  canvas.height = 2 * Math.round((source.height * scale) / 2)
  const ctx = canvas.getContext('2d', { alpha: false })
  // drawImage reads raw pixels. Only the lightweight graphics tier
  // applies its grade in CSS. Keep captions outside the filter.
  const filter = getComputedStyle(source).filter
  const stream = canvas.captureStream(30)
  const chunks = []
  let raf, rec
  try {
    const mimeType = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm'].find((t) =>
      MediaRecorder.isTypeSupported(t),
    )
    rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5500000 })
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onerror = (e) => reject(e.error || new Error(t('Kunne ikke lage film.')))
      rec.onstop = resolve
      const start = performance.now()
      function render() {
        try {
          const at = (performance.now() - start) / 1000
          draw(frame(clip, at))
          ctx.save()
          ctx.filter = filter
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
          ctx.restore()
          ctx.save()
          const px = Math.round(Math.min(canvas.width, canvas.height) / 23)
          ctx.font = 'italic 900 ' + px + 'px "Barlow Condensed", sans-serif'
          ctx.shadowColor = '#0e2442'
          ctx.shadowBlur = px * 0.35
          ctx.fillStyle = '#fff'
          ctx.fillText(
            'FJORDRUSH  /  ' + clip.title.toUpperCase(),
            px,
            canvas.height - px,
            canvas.width - 2 * px,
          )
          ctx.restore()
          if (at >= clip.duration) rec.stop()
          else raf = requestAnimationFrame(render)
        } catch (e) {
          reject(e)
        }
      }
      rec.start()
      render()
    })
  } finally {
    cancelAnimationFrame(raf)
    if (rec?.state === 'recording') rec.stop()
    stream.getTracks().forEach((t) => t.stop())
  }
  if (!chunks.length) throw new Error(t('Tomt opptak. Prøv igjen.'))
  const type = chunks[0].type.split(';')[0]
  return new File(chunks, 'Fjordrush-' + clip.kind + (type === 'video/mp4' ? '.mp4' : '.webm'), { type })
}
