import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Job } from '../src/api.ts'
import { opening } from '../src/prompt.ts'

const job: Job = {
  id: 'job-1', origin: 'message', goal: 'order me chicken soup', depth: 0, attempts: 1, seenSeq: 1,
  bot: { id: 'bot-1', name: 'chomiii', job: 'Look after the owner.', front: true }, threadId: 'thread-1',
  history: [], teammates: [], memories: [], people: [], skills: [],
}
const told = () => opening(job, 'Africa/Johannesburg', new Date('2026-12-31T09:00:00Z'))[0]!.content ?? ''

test('the prompt plans the full cost before asking the owner to spend', () => {
  const prompt = told()
  assert.match(prompt, /Think before you act[^\n]*full cost/i)
  assert.match(prompt, /Checkers Sixty60[^\n]*R150/)
  assert.match(prompt, /delivery[^\n]*R37/)
  assert.match(prompt, /R190/)
})

test('the prompt sets up a routine when the owner wants something again', () => {
  assert.match(told(), /routine_add[^\n]*confirm/i)
})
