import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { KEEP, Shots } from '../src/shots.ts'

const JOB = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
const temp = () => mkdtempSync(path.join(tmpdir(), 'chomiii-shots-'))

test('a job keeps a picture of each step and gives them back oldest first', () => {
  const folder = temp()
  try {
    const shots = new Shots(folder)
    shots.save(JOB, 201, Buffer.from('second'))
    shots.save(JOB, 100, Buffer.from('first'))
    assert.deepEqual(shots.list(JOB), [100, 201])
    assert.equal(Buffer.from(shots.read(JOB, 100)!, 'base64').toString(), 'first')
    assert.deepEqual(shots.list(OTHER), [])
    assert.equal(shots.read(JOB, 5), undefined)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

test('a name that is no job\'s reaches nothing outside the folder of pictures', () => {
  const folder = temp()
  try {
    const shots = new Shots(path.join(folder, 'shots'))
    writeFileSync(path.join(folder, '1.jpg'), 'private')
    shots.save('..', 1, Buffer.from('changed'))
    shots.save(`../${JOB}`, 1, Buffer.from('changed'))
    shots.save(JOB, -1, Buffer.from('changed'))
    assert.equal(shots.read('..', 1), undefined)
    assert.deepEqual(shots.list('..'), [])
    assert.equal(readFileSync(path.join(folder, '1.jpg'), 'utf8'), 'private')
    assert.equal(existsSync(path.join(folder, JOB)), false)
    assert.equal(existsSync(path.join(folder, 'shots')), false)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

test('pictures are deleted a few days after the last one of their job, and nothing else is', () => {
  const folder = temp()
  try {
    let now = Date.now()
    const shots = new Shots(folder, () => now)
    shots.save(JOB, 100, Buffer.from('old'))
    shots.save(OTHER, 100, Buffer.from('new'))
    mkdirSync(path.join(folder, 'notes'))
    const longAgo = new Date(now - KEEP - 60_000)
    utimesSync(path.join(folder, JOB), longAgo, longAgo)
    utimesSync(path.join(folder, 'notes'), longAgo, longAgo)
    shots.tidy()
    assert.equal(existsSync(path.join(folder, JOB)), false)
    assert.deepEqual(shots.list(OTHER), [100])
    assert.equal(existsSync(path.join(folder, 'notes')), true)
    // It is asked every minute and looks once an hour.
    utimesSync(path.join(folder, OTHER), longAgo, longAgo)
    now += 60_000
    shots.tidy()
    assert.deepEqual(shots.list(OTHER), [100])
    now += 60 * 60_000
    shots.tidy()
    assert.deepEqual(shots.list(OTHER), [])
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
