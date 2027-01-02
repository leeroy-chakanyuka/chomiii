import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Ask, TeamState, Thread, ThreadDetail } from './api'
import TeamApp from './TeamApp'

/** Just enough of the server: it answers requests and pushes a new view after each change. */
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const chat = (id: string, title: string, minutes: number): Thread => ({ id, title, botId: 'front', last: { author: 'bot', text: 'Done.', at: at(minutes) }, activity: null })
let state: TeamState
let details: Map<string, ThreadDetail>
let calls: string[]
let broken: boolean
let lines: Line[]

class Line extends EventTarget {
  open = true
  constructor(readonly url: string) { super(); lines.push(this); setTimeout(() => this.view()) }
  close() { this.open = false }
  view() {
    const id = new URL(this.url, 'http://x').searchParams.get('thread')
    if (this.open) this.dispatchEvent(new MessageEvent('view', { data: JSON.stringify({ state, thread: id ? details.get(id) ?? null : null }) }))
  }
}
const push = () => act(() => { state = { ...state, revision: state.revision + 1 }; lines.forEach(line => line.view()) })
const add = (thread: Thread, text: string) => {
  state.threads = [thread, ...state.threads]
  details.set(thread.id, { thread, more: false, runs: [], asks: [], messages: [{ id: `${thread.id}-1`, seq: 1, author: 'user', botId: null, runId: null, text, at: thread.last!.at }] })
}
const box = () => screen.getByLabelText('Message')
const send = (text: string) => { fireEvent.change(box(), { target: { value: text } }); fireEvent.click(screen.getByRole('button', { name: 'Send' })) }
const pause = (ms: number) => act(() => new Promise<void>(resolve => setTimeout(resolve, ms)))
const go = (hash: string) => act(async () => { location.hash = hash; await new Promise(resolve => setTimeout(resolve)) })

beforeEach(() => {
  localStorage.clear()
  location.hash = ''
  calls = []; lines = []; broken = false; details = new Map()
  state = { revision: 1, threads: [], more: false, asks: [], bots: [{ id: 'front', name: 'chomiii', job: '', colour: 'green', model: null, front: true }],
    computer: { paired: true, name: 'Laptop', online: true, version: '1', details: { model: 'gemini', google: true } } }
  vi.stubGlobal('EventSource', Line)
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = String(input).replace(/^.*\/api/, ''), method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(String(init.body)) as Record<string, string> : {}
    calls.push(`${method} ${path}`)
    const reply = (value: unknown, status = 200) => new Response(value === undefined ? null : JSON.stringify(value), { status })
    if (path === '/account') return reply({ required: false, signups: 'open', email: null })
    if (path === '/team/begin' || path === '/team/state') return reply(state)
    if (broken) throw new TypeError('offline')
    if (method === 'POST' && path === '/team/threads') { if (!details.has(body.id)) add(chat(body.id, body.text, 0), body.text); setTimeout(() => lines.forEach(line => line.view())); return reply({ id: body.id }, 201) }
    if (method === 'POST' && path === '/team/asks') {
      // Like the real server: the answered ones leave the list of what waits, and stay in their chat with the answer.
      const { askIds, decision } = JSON.parse(String(init.body)) as { askIds: string[]; decision: Ask['status'] }
      const settle = (ask: Ask): Ask => askIds.includes(ask.id) ? { ...ask, status: decision } : ask
      state = { ...state, revision: state.revision + 1, asks: state.asks.filter(ask => !askIds.includes(ask.id)) }
      details.forEach(detail => { detail.asks = detail.asks.map(settle) })
      setTimeout(() => lines.forEach(line => line.view()))
      return reply(undefined, 204)
    }
    if (method === 'DELETE' && path.startsWith('/team/threads/')) { const id = path.split('/')[3]; details.delete(id); state.threads = state.threads.filter(item => item.id !== id); return reply(undefined, 204) }
    if (path === '/team/rules') return reply([{ id: 'r1', label: 'Write to Priya' }])
    if (path === '/memories') return reply([])
    if (path === '/team/computer/ask') return reply({ google: 'you@example.com', presets: [{ id: 'gemini', name: 'Google Gemini', baseUrl: '', keyUrl: 'https://example.com/key' }], model: { provider: 'gemini', baseUrl: '', model: 'gemini', hasKey: true } })
    return reply({}, 201)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('opens on an empty chat, and the first message makes a real one', async () => {
  render(<TeamApp />)
  expect(await screen.findByRole('heading', { name: 'What can I do for you?' })).toBeVisible()
  send('Plan my week')
  await waitFor(() => expect(location.hash).toMatch(/^#\/t\//))
  expect(await screen.findByRole('link', { name: 'Plan my week' })).toHaveAttribute('aria-current', 'page')
  expect(calls.filter(call => call === 'POST /team/threads')).toHaveLength(1)
})

it('keeps a first message that was not sent, and sends it again', async () => {
  render(<TeamApp />)
  await screen.findByRole('heading', { name: 'What can I do for you?' })
  broken = true
  send('Plan my week')
  expect(await screen.findByText('Not sent.')).toBeVisible()
  expect(screen.getByText('Plan my week')).toBeVisible()
  broken = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(location.hash).toMatch(/^#\/t\//))
  await waitFor(() => expect(screen.queryByText('Not sent.')).not.toBeInTheDocument())
})

it('keeps what was typed with the chat it was typed in, on one live line', async () => {
  add(chat('a', 'Car', 90), 'Book the car'); add(chat('b', 'Kettle', 5), 'Find a kettle')
  render(<TeamApp />)
  await screen.findByText('Find a kettle')
  fireEvent.change(box(), { target: { value: 'half a thought' } })
  await go('#/t/a')
  await screen.findByText('Book the car')
  expect(box()).toHaveValue('')
  expect(lines.filter(line => line.open)).toHaveLength(1)
  await go('#/t/b')
  expect(box()).toHaveValue('half a thought')
  expect(lines.filter(line => line.open)).toHaveLength(1)
})

it('deletes a chat after one more click, and puts the focus on its neighbour', async () => {
  add(chat('a', 'Car', 6), 'Book the car'); add(chat('b', 'Kettle', 5), 'Find a kettle')
  render(<TeamApp />)
  await screen.findByText('Find a kettle')
  fireEvent.click(screen.getByRole('button', { name: 'Rename or delete “Car”' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(screen.getByRole('button', { name: 'Keep it' })).toHaveFocus()
  expect(calls.some(call => call.startsWith('DELETE'))).toBe(false)
  fireEvent.click(within(screen.getByRole('group', { name: 'Delete “Car”?' })).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Car' })).not.toBeInTheDocument())
  expect(calls).toContain('DELETE /team/threads/a')
  expect(screen.getByRole('link', { name: 'Kettle' })).toHaveFocus()
})

it('says so when the open chat was deleted somewhere else', async () => {
  add(chat('b', 'Kettle', 5), 'Find a kettle')
  render(<TeamApp />)
  await screen.findByText('Find a kettle')
  details.clear(); state.threads = []
  push()
  expect(screen.getByRole('heading', { name: 'This chat is gone' })).toBeVisible()
})

it('settles a round of questions with one button, and never buys with it', async () => {
  add(chat('b', 'Bad day', 5), 'Feeling bad')
  const ask = (id: string, kind: Ask['kind']): Ask => ({ id, runId: 'run', botId: 'front', threadId: 'b', batchId: 'one', kind, title: `Thing ${id}`, detail: '', choices: [], canAlways: false, status: 'pending', answer: null, createdAt: at(1) })
  const asks = [ask('1', 'approval'), ask('2', 'approval'), ask('3', 'spend')]
  state.asks = asks; details.get('b')!.asks = asks
  render(<TeamApp />)
  const all = await screen.findByRole('button', { name: 'Yes to all 2' })
  // Buying waits its turn, folded: its yes is not on the page while a plain yes still waits.
  expect(screen.queryByRole('button', { name: 'Yes, buy it' })).not.toBeInTheDocument()
  // The questions are new under the finger. A press in that first moment is not taken.
  fireEvent.click(all)
  await pause(750)
  expect(calls).not.toContain('POST /team/asks')
  fireEvent.click(all)
  await waitFor(() => expect(calls).toContain('POST /team/asks'))
  const sent = vi.mocked(fetch).mock.calls.filter(([path]) => String(path).endsWith('/team/asks'))
  expect(sent).toHaveLength(1)
  expect(JSON.parse(String(sent[0][1]!.body))).toMatchObject({ askIds: ['1', '2'], decision: 'once' })
  // Buying was not part of it. Its chat still needs me, and its own yes opens once the others are ticked off.
  const buy = await screen.findByRole('button', { name: 'Yes, buy it' }, { timeout: 3000 })
  expect(buy).toBeDisabled()
  await waitFor(() => expect(buy).toBeEnabled(), { timeout: 3000 })
  expect(within(screen.getByRole('navigation', { name: 'Chats' })).getByRole('heading', { name: 'Needs you' })).toBeVisible()
  expect(calls.filter(call => call === 'POST /team/asks')).toHaveLength(1)
})

it('shows one next step until the computer and the model are ready, and Google can wait', async () => {
  state.computer = { paired: false, name: null, online: false, version: null, details: null }
  render(<TeamApp />)
  expect(await screen.findByRole('link', { name: 'Connect it' })).toHaveAttribute('href', '#/settings/connections/computer')
  await go('#/settings/connections/computer')
  // chomiii already runs on this machine, so there is nothing to install.
  expect(screen.getByText(/Start chomiii again/)).toBeVisible()
  expect(screen.queryByText('npm install')).not.toBeInTheDocument()
  await go('#/new')
  state.computer = { paired: true, name: 'Laptop', online: true, version: '1', details: { model: '', google: false } }
  push()
  expect(screen.queryByRole('link', { name: 'Connect it' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Pick one' })).toBeVisible()
  state.computer.details = { model: 'gemini', google: false }
  push()
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect(screen.queryByText('Connect Google')).not.toBeInTheDocument()
})

it('has five settings in words anyone knows, on a page of their own', async () => {
  render(<TeamApp />)
  await screen.findByRole('heading', { name: 'What can I do for you?' })
  await go('#/settings')
  // Settings is a page, not a panel over the chat: the chats are not on it.
  expect(screen.queryByRole('navigation', { name: 'Chats' })).not.toBeInTheDocument()
  const tabs = within(screen.getByRole('navigation', { name: 'Settings' })).getAllByRole('link')
  // Each link is a name and one line about what is inside. Teammates are being tried out, so they stand last and say so.
  expect(tabs.map(tab => tab.querySelector('strong')!.textContent)).toEqual(['Model', 'Connections', 'Memories', 'Account', 'TeammatesExperimental'])
  for (const tab of tabs) {
    expect(tab.querySelector('span')!.textContent).not.toBe('')
    await go(tab.getAttribute('href')!)
    await waitFor(() => expect(screen.queryByText(/^(Loading|Asking|Checking)/)).not.toBeInTheDocument())
    expect(tab).toHaveAttribute('aria-current', 'page')
    expect(document.querySelector('main.settings')!.textContent).not.toMatch(/token|cookie|session|endpoint|base url|provider|routine|skill|group|—/i)
  }
  fireEvent.click(screen.getByRole('link', { name: 'Back to chats' }))
  expect(await screen.findByRole('heading', { name: 'What can I do for you?' })).toBeVisible()
  expect(screen.queryByRole('navigation', { name: 'Settings' })).not.toBeInTheDocument()
})

it('keeps teammates out of sight until their switch is turned on', async () => {
  state.bots = [...state.bots, { id: 'scout', name: 'Scout', job: 'Research things.', colour: 'blue', model: null, front: false }]
  render(<TeamApp />)
  await screen.findByRole('heading', { name: 'What can I do for you?' })
  expect(screen.queryByText('Scout')).not.toBeInTheDocument()
  await go('#/settings/teammates')
  const toggle = screen.getByRole('switch', { name: /^Use teammates/ })
  expect(toggle).not.toBeChecked()
  expect(screen.queryByText('Scout')).not.toBeInTheDocument()
  fireEvent.click(toggle)
  expect(toggle).toBeChecked()
  expect(screen.getByText('Scout')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Add a teammate' })).toBeVisible()
  // The switch is remembered: another visit finds it on.
  cleanup()
  render(<TeamApp />)
  await go('#/settings/teammates')
  expect(await screen.findByRole('switch', { name: /^Use teammates/ })).toBeChecked()
})
