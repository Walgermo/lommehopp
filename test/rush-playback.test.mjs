import assert from 'node:assert/strict'
import test from 'node:test'
import { between, createPlayback } from '../src/rush/client.js'

function frame(time, round = 1) {
  const riders = [0, 1, 2].map(id => ({
    id, x: id, y: 0, s: time * 30, tilt: 0, lean: 0, vx: 0, vy: 0, v: 30, air: 0, finish: null,
  }))
  return { time, round, phase: 'race', seed: 1, riders }
}

test('Three riders advance together despite bursty 15 Hz arrivals, without extrapolation', () => {
  const playback = createPlayback()
  const delays = [0, 22, 6, 30, 14, 11, 20, 10]
  let previous, latest, i = 0, last = 0, old = 0, oldStops = 0, stops = 0
  for (let tick = 0; tick < 600; tick++) {
    const now = tick * 1000 / 60
    const arrival = i * 1000 / 15 + delays[i % delays.length]
    if (arrival <= now) {
      previous = latest
      latest = frame(i++ / 15)
      playback.push(latest, arrival)
    }
    const current = playback.sample(now)
    const legacy = between(previous, latest, (now - ((i - 1) * 1000 / 15 + delays[(i - 1) % delays.length])) / 1000)
    assert.ok(current.time >= last && current.time <= latest.time)
    for (const r of current.riders) assert.ok(Math.abs(r.s - current.time * 30) < 1e-8)
    if (tick > 30) {
      if (legacy.time - old < 0.001) oldStops++
      if (current.time - last < 0.001) stops++
      assert.ok(now / 1000 - current.time < 0.14)
    }
    last = current.time
    old = legacy.time
  }
  assert.ok(oldStops > 10)
  assert.equal(stops, 0)
})

test('Late animation frames, duplicate packets, tab resume and new races do not rewind or mutate snapshots', () => {
  const playback = createPlayback()
  const first = frame(1)
  playback.push(first, 1000)
  playback.push(frame(1.067), 1067)
  playback.push(frame(1.067), 1071)
  playback.push(frame(1.025), 1072)
  const cues = []
  const record = snapshot => cues.push(snapshot.time)
  const sample = playback.sample(999, record)
  sample.riders[0] = null
  assert.ok(first.riders[0])
  assert.equal(sample.time, 1)
  assert.equal(playback.sample(1200, record).time, 1.067)
  assert.equal(playback.sample(1180, record).time, 1.067)
  assert.deepEqual(cues, [1, 1.067])
  playback.push(frame(12), 12000)
  assert.equal(playback.sample(12001).time, 12)
  playback.push(frame(0, 2), 13000)
  assert.equal(playback.sample(13000).time, 0)
})

test('Water contact cannot appear before the server timestamp during playback', () => {
  const playback = createPlayback()
  const finish = frame(1.067)
  finish.riders[0].finish = 1050
  playback.push(frame(1), 1000)
  playback.push(finish, 1067)
  assert.equal(playback.sample(1129).riders[0].finish, null)
  assert.equal(playback.sample(1131).riders[0].finish, 1050)
})

test('A stalled socket delivering a burst recovers live pace in one cut, including HUD and sound', () => {
  for (const pause of [450, 1000]) {
    const playback = createPlayback()
    let packet = 0, last = 0, presented = -1, latest
    for (let tick = 0; tick <= 60 * 5; tick++) {
      const now = tick * 1000 / 60
      // Three racers, 15 Hz over an ordered socket. Delayed frames arrive together.
      const resume = 1000 + pause
      if (now < 1000 || now >= resume) {
        while (packet * 1000 / 15 <= now) {
          latest = frame(packet++ / 15)
          playback.push(latest, now)
        }
      }
      let calls = 0
      const shot = playback.sample(now, (cue) => {
        assert.ok(cue.time > presented)
        presented = cue.time
        calls++
      })
      assert.ok(calls <= 1)
      assert.ok(last <= shot.time && shot.time <= latest.time)
      assert.ok(presented <= shot.time && shot.time - presented <= 1 / 15 + 1e-6)
      if (now >= resume) {
        assert.ok(now - shot.time * 1000 < 140, 'stuck playing expired frames')
        if (now > resume) {
          const delta = (shot.time - last) * 1000
          assert.ok(delta > 14 && delta < 20, 'playback continued to stutter')
        }
      }
      last = shot.time
    }
  }
})
