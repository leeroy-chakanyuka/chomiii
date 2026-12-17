import { describe, expect, it } from 'vitest'
import type { Ask, Computer, JobRun, TeamState, Thread } from './api'
import { arrive, dayGroups, firstLook, isUnseen, markSeen, olderCursor, replyHint, setupSteps, usesBrowser, withOlder } from './chats'

const thread = (id: string, at: string | null, author: 'user' | 'bot' = 'bot'): Thread =>
  ({ id, title: id, botId: 'b1', last: at ? { author, text: '', at } : null, activity: null })
const state = (threads: Thread[], more = false) => ({ threads, more }) as TeamState
const ids = (threads: Thread[]) => threads.map(item => item.id)
const minutes = (count: number) => new Date(Date.UTC(2026, 11, 28, 12, 0) - count * 60_000).toISOString()

describe('day groups', () => {
  const now = new Date(2026, 11, 28, 0, 30)
  it('splits by calendar day, not by hours passed, newest first', () => {
    const groups = dayGroups([
      thread('last week', new Date(2026, 11, 20, 9).toISOString()),
      thread('yesterday', new Date(2026, 11, 27, 23, 50).toISOString()),
      thread('today', new Date(2026, 11, 28, 0, 10).toISOString()),
      thread('today later', new Date(2026, 11, 28, 0, 20).toISOString()),
    ], now)
    expect(groups.map(group => [group.name, ids(group.threads)])).toEqual([
      ['Today', ['today later', 'today']], ['Yesterday', ['yesterday']], ['Earlier', ['last week']]])
  })
  it('leaves out empty groups, and puts a chat with nothing in it yet under today', () => {
    expect(dayGroups([thread('fresh', null)], now).map(group => group.name)).toEqual(['Today'])
    expect(dayGroups([], now)).toEqual([])
  })
  it('orders times the server wrote with and without fractions', () => {
    const [group] = dayGroups([thread('first', '2026-12-28T05:00:05Z'), thread('second', '2026-12-28T05:00:05.250Z')], new Date('2026-12-28T06:00:00Z'))
    expect(ids(group.threads)).toEqual(['second', 'first'])
  })
})

describe('unseen marks', () => {
  it('starts with nothing unseen on a browser that opens an existing account', () => {
    const chats = [thread('a', minutes(5)), thread('b', minutes(90))]
    const seen = firstLook(chats)
    expect(chats.some(chat => isUnseen(chat, seen))).toBe(false)
    expect(isUnseen(thread('routine', minutes(1)), seen)).toBe(true)
  })
  it('is unseen after a new answer, and seen again once looked at', () => {
    const seen = markSeen(firstLook([]), thread('a', minutes(5)))
    expect(isUnseen(thread('a', minutes(5)), seen)).toBe(false)
    expect(isUnseen(thread('a', minutes(4)), seen)).toBe(true)
    expect(isUnseen(thread('a', minutes(4)), markSeen(seen, thread('a', minutes(4))))).toBe(false)
  })
  it('never counts what the owner wrote', () => {
    expect(isUnseen(thread('a', minutes(1), 'user'), firstLook([]))).toBe(false)
  })
  it('does not go back when an old answer arrives late', () => {
    const seen = markSeen(markSeen(firstLook([]), thread('a', minutes(1))), thread('a', minutes(9)))
    expect(isUnseen(thread('a', minutes(1)), seen)).toBe(false)
  })
})

describe('older chats', () => {
  const newest = Array.from({ length: 50 }, (_, index) => thread(`n${index}`, minutes(index)))
  it('asks for what comes after the newest fifty, not after an old chat that is still working', () => {
    const working = thread('old but working', minutes(5000))
    expect(olderCursor(arrive(null, state([...newest, working], true)))).toBe(minutes(49))
  })
  it('adds a page, and keeps it when news arrives', () => {
    const open = withOlder(arrive(null, state(newest, true)), { threads: [thread('o1', minutes(60)), thread('o2', minutes(70))], more: false })
    expect(open.more).toBe(false)
    const fresh = arrive(open, state([thread('brand new', minutes(0)), ...newest.slice(0, 49)], true))
    // The fiftieth fell off the server's list. It is still there, between the two.
    expect(ids(fresh.threads).slice(-3)).toEqual(['n49', 'o1', 'o2'])
    expect(fresh.threads).toHaveLength(53)
    expect(fresh.more).toBe(false)
  })
  it('drops a chat that was deleted somewhere else', () => {
    const open = withOlder(arrive(null, state(newest, true)), { threads: [thread('o1', minutes(60))], more: true })
    const fresh = arrive(open, state([...newest.filter(item => item.id !== 'n3'), thread('o1', minutes(60))], true))
    expect(ids(fresh.threads)).not.toContain('n3')
    expect(fresh.threads.filter(item => item.id === 'o1')).toHaveLength(1)
  })
  it('is only what the server says when there is nothing older', () => {
    const known = arrive(arrive(null, state([thread('a', minutes(1)), thread('b', minutes(2))])), state([thread('b', minutes(2))]))
    expect(ids(known.threads)).toEqual(['b'])
  })
})

describe('set-up card', () => {
  const computer = (patch: Partial<Computer> & { model?: string; google?: boolean } = {}): Computer =>
    ({ paired: true, online: true, name: 'Laptop', version: '1', details: { model: patch.model ?? '', google: patch.google ?? false }, ...patch })
  const show = (value: Computer, skipped = false) => setupSteps(value, skipped).map(step => `${step.id} ${step.state}`)
  it('offers one step at a time', () => {
    expect(show(computer({ paired: false, online: false, details: null }))).toEqual(['computer now', 'model later', 'google later'])
    expect(show(computer())).toEqual(['computer done', 'model now', 'google later'])
    expect(show(computer({ model: 'm' }))).toEqual(['computer done', 'model done', 'google now'])
  })
  it('goes away once everything is there, or Google was skipped', () => {
    expect(show(computer({ model: 'm', google: true }))).toEqual([])
    expect(show(computer({ model: 'm' }), true)).toEqual([])
  })
  it('does not bring Google back after a skip', () => {
    expect(show(computer(), true)).toEqual(['computer done', 'model now'])
  })
  it('stays away while the computer is off, because nobody can tell what is missing', () => {
    expect(show(computer({ online: false, details: null }))).toEqual([])
  })
})

describe('what typing "yes" does', () => {
  const ask = (kind: Ask['kind'], status: Ask['status'] = 'pending') => ({ kind, status }) as Ask
  it('offers it for permission only', () => {
    expect(replyHint([ask('approval')])).toMatch(/yes/i)
    expect(replyHint([ask('approval'), ask('approval')])).toMatch(/all 2/)
    expect(replyHint([ask('approval', 'once')])).toBeNull()
  })
  it('never suggests that typing buys something', () => {
    expect(replyHint([ask('spend')])).toBeNull()
    expect(replyHint([ask('approval'), ask('spend')])).toMatch(/button to buy/)
  })
  it('asks for the answer when there is a question', () => {
    expect(replyHint([ask('approval'), ask('question')])).toBe('Type your answer')
  })
})

describe('when there is something to watch', () => {
  const run = (status: string, tool: string, state = 'done') => ({ status, steps: [{ seq: 1, tool, label: '', state }] }) as unknown as JobRun
  it('is while an open job uses the browser', () => {
    expect(usesBrowser([run('running', 'browser_open', 'running')])).toBe(true)
    expect(usesBrowser([run('waiting', 'pay')])).toBe(true)
    expect(usesBrowser([run('done', 'browser_open')])).toBe(false)
    expect(usesBrowser([run('running', 'calendar_list')])).toBe(false)
    expect(usesBrowser([run('waiting', 'browser_click', 'waiting')])).toBe(false)
  })
})
