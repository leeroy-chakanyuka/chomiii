import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TeamState } from './api'
import { Line } from './line'

class FakeSource {
  static all: FakeSource[] = []
  static get open() { return FakeSource.all.filter(source => !source.closed) }
  closed = false
  onerror: (() => void) | null = null
  heard: Record<string, (event: { data: string }) => void> = {}
  url: string
  constructor(url: string) { this.url = url; FakeSource.all.push(this) }
  addEventListener(name: string, listener: (event: { data: string }) => void) { this.heard[name] = listener }
  close() { this.closed = true }
  view(thread: unknown) { this.heard.view({ data: JSON.stringify({ state: { revision: 1 }, thread }) }) }
}
const state = { revision: 1 } as TeamState
let hidden = false
let begin: () => Promise<Response>
let requests: string[] = []
const ok = async () => new Response(JSON.stringify(state))
const hear = () => ({ state: vi.fn(), view: vi.fn(), words: vi.fn(), error: vi.fn(), signedOut: vi.fn() })

beforeEach(() => {
  vi.useFakeTimers()
  FakeSource.all = []
  requests = []
  hidden = false
  begin = ok
  vi.stubGlobal('EventSource', FakeSource)
  vi.stubGlobal('fetch', vi.fn((path: string) => { requests.push(path); return path.endsWith('/begin') ? begin() : ok() }))
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const settle = () => vi.advanceTimersByTimeAsync(0)
const turn = (away: boolean) => { hidden = away; document.dispatchEvent(new Event('visibilitychange')) }

it('has one line open at a time, also when chats are switched quickly', async () => {
  const line = new Line(hear())
  line.watch('a')
  line.watch('b')
  await settle()
  expect(FakeSource.all.map(source => source.url)).toEqual(['/api/team/live?thread=b'])
  line.watch('c')
  line.watch('c')
  expect(FakeSource.open.map(source => source.url)).toEqual(['/api/team/live?thread=c'])
  // Switching chats asks for nothing else.
  expect(requests).toEqual(['/api/team/begin'])
  line.stop()
  expect(FakeSource.open).toEqual([])
})

it('opens one line when the page is hidden and shown while it is still starting', async () => {
  let release: (response: Response) => void = () => {}
  begin = () => new Promise(resolve => { release = resolve })
  const line = new Line(hear())
  line.watch('a')
  turn(true); turn(false); turn(true); turn(false)
  release(await ok())
  await settle()
  expect(FakeSource.open).toHaveLength(1)
  expect(requests).toEqual(['/api/team/begin'])
  line.stop()
})

it('says which chat the news is about, and ignores a line that was replaced', async () => {
  const heard = hear()
  const line = new Line(heard)
  line.watch('a')
  await settle()
  const [first] = FakeSource.all
  first.view({ thread: { id: 'a' } })
  expect(heard.view).toHaveBeenLastCalledWith(state, 'a', { thread: { id: 'a' } })
  line.watch('b')
  first.view({ thread: { id: 'a' } })
  first.onerror?.()
  await settle()
  expect(heard.view).toHaveBeenCalledTimes(1)
  expect(FakeSource.open).toHaveLength(1)
  FakeSource.all[1].view(null)
  expect(heard.view).toHaveBeenLastCalledWith(state, 'b', null)
  line.stop()
})

it('comes back by itself after it was lost, and rests while the page is hidden', async () => {
  const line = new Line(hear())
  line.watch('a')
  await settle()
  FakeSource.all[0].onerror?.()
  await settle()
  expect(FakeSource.open).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(FakeSource.open).toHaveLength(1)
  turn(true)
  expect(FakeSource.open).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(FakeSource.open).toHaveLength(0)
  turn(false)
  await settle()
  expect(FakeSource.open).toHaveLength(1)
  line.stop()
})

it('notices that the owner was signed out', async () => {
  const heard = hear()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ title: 'Sign in first.' }), { status: 401 })))
  const line = new Line(heard)
  line.watch(null)
  await settle()
  expect(heard.signedOut).toHaveBeenCalled()
  line.stop()
})
