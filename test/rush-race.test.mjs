import test from 'node:test'
import assert from 'node:assert/strict'
import { createRace, stepRace } from '../src/rush/race.js'
import { createCourse } from '../src/rush/course.js'

const slope = {
  length: 1050,
  width: 65,
  height: (x, s) => 4 + 0.45 * (1050 - s),
  surface: () => 'snow',
  obstacles: [],
}
const players = Array.from({ length: 12 }, (_, id) => ({
  id: String(id),
  name: 'Test' + id,
  color: '#303080',
  start: 0,
}))
const inputs = new Map()
function run(race, n) {
  for (let i = 0; i < n; i++) stepRace(race, inputs)
}
function put(r, x, s, v = 16) {
  Object.assign(r, { x, s, v, y: slope.height(x, s), vy: -0.45 * v, safeS: s, safeX: x })
}

test('Plass til tolv ved samme startvalg. Alle klokkene er identiske ved dødt løp', () => {
  const race = createRace(slope, players)
  assert.equal(new Set(race.riders.map((r) => r.x)).size, 12)
  run(race, 60 * 68)
  assert.equal(new Set(race.riders.map((r) => r.finish)).size, 1)
  for (const r of race.riders) {
    assert.ok(r.finish > 30000 && r.finish < 43000)
    assert.ok(r.s > r.finishS && r.finishS > 1050)
    assert.equal(r.stats.fall, 0)
  }
})

test('Fellesstarten gir fart fra første heng og små svinger beholder farten', () => {
  const race = createRace(createCourse(557856), players.slice(0, 1))
  const [r] = race.riders
  run(race, 60 * 5)
  assert.ok(r.s > 145 && r.s < 170)
  assert.equal(r.air, 0)
  const { v } = r
  const straight = createRace(race.course, players.slice(0, 1))
  run(straight, 60 * 5 + 24)
  const carve = new Map([[r.id, { steer: 0.3 }]])
  for (let i = 0; i < 24; i++) stepRace(race, carve)
  assert.ok(r.x > straight.riders[0].x && r.vx > straight.riders[0].vx + 0.7)
  assert.ok(r.v > v * 0.95)
  run(race, 60 * 3 - 24)
  assert.ok(r.s > 245 && r.s < 295)
  assert.ok(r.v * 3.6 > 120 && r.v <= 49)
})

test('Første kropp i vannet vinner, selv i fritt fall. Løs ski og passert kant er ikke målgang', () => {
  const race = createRace(slope, players.slice(0, 2))
  const [a, b] = race.riders
  put(a, 0, 1051)
  put(b, 4, 1051)
  a.ski = { y: -1, s: 1060 }
  a.y = 0.1
  b.y = 0.05
  b.fall = 0.2
  a.air = a.y
  b.air = b.y
  assert.equal(a.finish, null)
  stepRace(race, inputs)
  assert.ok(b.finish > 0 && b.finish < a.finish && a.finish < 1000 / 60)
  assert.ok(b.stats.splash > a.stats.splash)
  const first = b.finish
  run(race, 300)
  assert.equal(b.finish, first)
})

test('Steintreff gir to sekunders fall og trygg retur, ikke gratis meter', () => {
  const race = createRace(
    { ...slope, obstacles: [{ x: 0, s: 42, r: 1.7, h: 2, type: 'rock' }] },
    players.slice(0, 1),
  )
  const [r] = race.riders
  for (let i = 0; i < 600 && !r.fall; i++) stepRace(race, inputs)
  assert.equal(r.stats.rocks, 1)
  const safe = r.safeS
  assert.ok(safe < 42)
  run(race, 119)
  assert.equal(r.fall, 0)
  assert.equal(r.s, safe)
  assert.ok(r.stats.fall > 0 && r.stats.spin > 0)
  run(race, 90)
  assert.ok(r.s > 42 && !r.fall)
})

test('Dragsug bak en konkurrent. Lett kontakt skyver, hardt sammenstøt velter begge', () => {
  const race = createRace(slope, players.slice(0, 2))
  const [a, b] = race.riders
  put(a, 0, 12)
  put(b, 0, 8)
  stepRace(race, inputs)
  assert.ok(!a.draft && b.draft && b.v > a.v)
  put(a, 0, 12)
  put(b, 0.7, 12)
  b.vx = -1
  stepRace(race, inputs)
  assert.ok(a.vx < 0 && b.vx > 0 && !a.fall && !b.fall)
  run(race, 45)
  put(a, 0, 42)
  put(b, 0.8, 42)
  a.vx = 6
  b.vx = -6
  stepRace(race, inputs)
  assert.ok(a.fall && b.fall)
})

test('Snø løsnet av ett skjær kan slå over ende en annen løper', () => {
  const race = createRace({ ...slope, surface: () => 'powder' }, players.slice(0, 2))
  const [a, b] = race.riders
  put(a, 0, 400)
  put(b, 0, 396, 20)
  a.lean = 1
  stepRace(race, new Map([['0', { steer: 1 }]]))
  assert.equal(race.slides.length, 1)
  run(race, 36)
  assert.ok(b.fall > 0)
  run(race, 300)
  assert.equal(race.slides.length, 0)
})

test('Lengste hopp gir uttelling først når skiene lander. Ingen nye hopp i lufta', () => {
  const race = createRace(slope, players.slice(0, 1))
  const [r] = race.riders
  put(r, 0, 100)
  const hop = new Map([[r.id, { jump: true }]])
  stepRace(race, hop)
  assert.ok(r.air > 0 && !r.stats.jump)
  const vy = r.vy
  stepRace(race, hop)
  assert.ok(r.vy < vy)
  run(race, 60)
  assert.ok(!r.air && r.stats.jump > 5 && r.stats.style > 0)
})

test('Flere fjell og startspor gir reproduserbare tider og oppnåelig målgang', () => {
  function trial(seed) {
    const race = createRace(createCourse(seed), players.slice(0, 4))
    for (let i = 0; i < 7200 && race.riders.some((r) => r.finish === null); i++) stepRace(race, inputs)
    return race.riders.map((r) => r.finish)
  }
  const times = [557856, 123456, 999999].map(trial)
  assert.deepEqual(times[0], trial(557856))
  for (const heat of times) assert.ok(heat.some((t) => t > 21000 && t < 45000))
})

test('En skavl ved hytta bærer hopperen over taket før neste svev', () => {
  const course = createCourse(557856)
  const o = course.obstacles.find(
    (o) => o.type === 'cabin' && course.height(o.x, o.s - o.r - 3) - course.height(o.x, o.s) > 3,
  )
  const race = createRace(course, players.slice(0, 1))
  const [r] = race.riders
  Object.assign(r, { x: o.x, s: o.s - 27, v: 15, y: course.height(o.x, o.s - 27), vy: -4 })
  let touchedRoof = false
  for (let i = 0; i < 300 && r.s < o.s + o.r + 8; i++) {
    stepRace(race, inputs)
    assert.equal(r.fall, 0)
    if (Math.abs(r.s - o.s) <= o.r && Math.abs(r.y - course.roof(o, r.s)) < 0.02) touchedRoof = true
  }
  assert.ok(touchedRoof && r.s > o.s + o.r)
})

const shelf = { ...slope, iceEdge: (x) => 1080 + x * 0.2, iceY: 0.19 }

test('Fjordis gir en flat landing, glid og redusert styring før åpent vann', () => {
  const race = createRace(shelf, players.slice(0, 1)),
    [r] = race.riders
  put(r, 0, 1049)
  run(race, 42)
  assert.equal(r.finish, null)
  assert.equal(r.y, shelf.iceY)
  assert.equal(r.vy, 0)
  assert.equal(r.air, 0)
  const turn = new Map([[r.id, { steer: 1 }]])
  for (let i = 0; i < 18; i++) stepRace(race, turn)
  assert.ok(r.x > 0 && r.vx < 3 && r.v > 10)
  assert.equal(r.finish, null)
  stepRace(race, new Map([[r.id, { jump: true }]]))
  assert.ok(r.air > 0 && r.vy > 0)
  run(race, 180)
  assert.ok(r.finish > 0 && r.finishS > shelf.iceEdge(r.finishX))
})

test('Et fall på isen glir helt til vannet uten retur opp i bakken', () => {
  const race = createRace(shelf, players.slice(0, 2)),
    [r, b] = race.riders
  for (const [i, p] of race.riders.entries()) {
    Object.assign(p, { s: 1052, y: shelf.iceY, x: i * 0.8, v: 6, vy: 0, vx: i ? -5 : 5 })
  }
  stepRace(race, inputs)
  assert.ok(r.fall && b.fall)
  for (let i = 0; i < 600 && r.finish === null; i++) {
    const prev = r.s
    stepRace(race, inputs)
    assert.ok(r.s > prev)
    if (r.s < shelf.iceEdge(r.x)) assert.equal(r.finish, null)
  }
  assert.ok(r.finish > 2000 && r.finishS > shelf.iceEdge(r.finishX) && r.fall)
})

test('Et hopp kan seile over den korte isen og treffe åpent vann direkte', () => {
  const race = createRace({ ...shelf, iceEdge: () => 1055 }, players.slice(0, 1))
  const [r] = race.riders
  put(r, 0, 1049)
  stepRace(race, new Map([[r.id, { jump: true }]]))
  for (let i = 0; i < 90 && r.finish === null; i++) {
    stepRace(race, inputs)
    if (r.s > 1050 && r.s < 1055) assert.ok(r.y > shelf.iceY && r.air > 0)
  }
  assert.ok(r.finish > 0 && r.finishS > 1055 && r.stats.jump === 0)
})

test('Ujevn iskyst på Ravnkollen registrerer vannkontakt for alle startspor', () => {
  const course = createCourse(557856),
    race = createRace(course, players)
  for (const [i, p] of race.riders.entries()) {
    const x = i * 10 - 55
    Object.assign(p, { x, s: 1049, y: course.height(x, 1049), v: 14, vy: -3 })
  }
  run(race, 300)
  for (const p of race.riders) {
    assert.ok(p.finish > 0 && p.finishS >= course.iceEdge(p.finishX))
  }
})

test('Only a clean, close pass earns the chaser a temporary bonus. The start grid, collisions and respawns do not', () => {
  function pass(distance, start = 50, cooldown = 0) {
    const race = createRace(slope, players.slice(0, 2))
    const [a, b] = race.riders
    put(a, 0, start, 24)
    put(b, distance, start + 0.06, 18)
    b.bumpAt = cooldown
    run(race, 2)
    return race
  }
  const race = pass(1.4)
  const [a, b] = race.riders
  assert.ok(a.closeBonus.points > 60)
  assert.equal(a.stats.style, a.closeBonus.points)
  assert.ok(!b.closeBonus)
  const score = a.stats.style
  run(race, 80)
  assert.ok(!a.closeBonus)
  assert.equal(a.stats.style, score)
  for (const blocked of [pass(0.95), pass(2.5), pass(1.4, 0), pass(1.4, 50, 1)]) {
    assert.ok(blocked.riders.every((r) => !r.closeBonus))
  }
})

test('Vannski krever fart og slak inngang. Løft og styring endrer gliden før målgang', () => {
  function enter(v, vy, input = {}) {
    const race = createRace(shelf, players.slice(0, 1))
    const [r] = race.riders
    Object.assign(r, { s: 1081, v, y: 0.005, vy, air: 0.005, pitch: 0, tilt: 0 })
    stepRace(race, inputs)
    const entry = r.skim
    const turn = new Map([[r.id, input]])
    for (let i = 0; i < 200 && r.finish == null; i++) {
      assert.ok(r.skim && r.y > 0 && !r.stats.splash)
      const speed = r.v
      stepRace(race, turn)
      assert.ok(r.v < speed)
    }
    assert.ok(r.finish > 0 && r.stats.splash > 0 && !r.skim)
    assert.ok(r.finish <= race.time * 1000 && r.finish > (race.time - 1 / 60) * 1000)
    return { entry, x: r.finishX, distance: r.finishS - 1081, finish: r.finish }
  }
  const straight = enter(21, -1.8)
  assert.ok(straight.entry > 1081 && straight.distance > 10 && straight.distance < 30)
  assert.ok(enter(21, -1.8, { tilt: -1 }).finish < straight.finish)
  assert.ok(enter(21, -1.8, { tilt: 1 }).finish > straight.finish)
  const turn = enter(21, -1.8, { steer: 1 })
  assert.ok(turn.x > 0 && turn.distance < straight.distance)
  assert.ok(enter(8, -1).finish < 10)
  assert.ok(enter(21, -7).finish < 10)
})
