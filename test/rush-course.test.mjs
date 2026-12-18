import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCourse } from '../src/rush/course.js'

const seeds = [100000, 123456, 557856, 999999]
test('Samme fjell gir samme terreng, også når spillerne ser ulike deler av bakken', () => {
  const a = createCourse(557856)
  const b = createCourse(557856)
  const c = createCourse(557857)
  assert.deepEqual(a.obstacles, b.obstacles)
  assert.notDeepEqual(a.obstacles, c.obstacles)
  for (let s = 0; s <= a.length; s++) {
    const x = 60 * Math.sin(s / 47)
    a.height(x + 13, s + 111)
    b.surface(x - 7, s - 15)
    assert.equal(a.height(x, s), b.height(x, s))
    assert.equal(a.surface(x, s), b.surface(x, s))
  }
})

test('En åpen linje går fra fellesstart til fjorden med plass til å styre unna skavlene', () => {
  for (const seed of seeds) {
    const m = createCourse(seed)
    assert.equal(m.height(0, 0), 602)
    const upperGrade = (m.height(0, 100) - m.height(0, 550)) / 450
    assert.ok(upperGrade > 0.65 && upperGrade < 0.75)
    assert.ok(Math.abs(m.height(0, 1030) - m.height(0, 1050) - 5.2) < 0.001)
    assert.ok(m.obstacles.every((o) => Math.abs(o.x - m.line(o.s)) >= o.r + 9))
    assert.deepEqual(m.obstacles.filter(o => o.s <= 80).map(o => o.type), ['mug', 'flask'])
    for (const d of m.drops) {
      assert.ok(Math.abs(d.x - m.line(d.s)) > d.w)
      assert.ok(m.height(d.x, d.s - 3) - m.height(d.x, d.s + 3) > d.h + 1)
    }
    const snow = new Set()
    for (let s = 0; s < m.length; s++) {
      const x = m.line(s)
      assert.ok(m.height(x, s) > 0)
      assert.ok(Math.abs(x - m.line(s + 1)) < 0.35)
      snow.add(m.surface(x, s))
    }
    assert.ok(snow.has('snow') && snow.has('powder') && snow.has('ice'))
  }
})

test('Hytta har skråtak og alle tre bryggene sender løperen over vannflaten', () => {
  for (const seed of seeds) {
    const m = createCourse(seed)
    const cabins = m.obstacles.filter((o) => o.type === 'cabin')
    assert.equal(cabins.length, 12)
    assert.equal(cabins.filter(c => Math.abs(c.x - m.line(c.s)) <= 16).length, 2)
    for (const c of cabins) {
      assert.equal(m.roof(c, c.s), m.height(c.x, c.s) + c.h)
      assert.ok(m.roof(c, c.s - c.r) > m.height(c.x, c.s - c.r))
    }
    assert.equal(m.docks.length, 3)
    for (const { x, w, s, end } of m.docks) {
      assert.equal(m.surface(x, s), 'dock')
      assert.equal(m.height(x, end), 4)
      assert.ok(m.height(x, end - 0.5) < 4)
      assert.ok(m.height(x, end + 1) < 0)
      for (let d = s; d <= end; d++) assert.equal(m.height(x - w / 2, d), m.height(x + w / 2, d))
    }
  }
})

test('Iskanten bruker samme halvmetersegmenter for kamera, kart og kollisjon', () => {
  for (const seed of seeds) {
    const course = createCourse(seed)
    const points = []
    for (let x = -course.width; x < course.width; x += 0.5) {
      const midpoint = (course.iceEdge(x) + course.iceEdge(x + 0.5)) * 0.5
      assert.equal(course.iceEdge(x + 0.25), midpoint)
      points.push(course.iceEdge(x) - course.length)
    }
    assert.ok(Math.min(...points) < 8)
    assert.ok(Math.max(...points) > 25)
    assert.equal(course.iceEdge(100), course.length)
  }
})
