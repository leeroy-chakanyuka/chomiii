// The demo: the whole page with no server, no computer and no model. `npm run demo` starts it.
// What it says was kept from a real run of the pretend demo (computer/demo), so every shape here is the real one.
// Any new chat plays that run again at a pace a person can follow, and waits for your yes where the real one did.
//
// Add to the address to see other situations:  ?demo=states   one chat for every state a chat can be in
//   ?demo=empty   no chats yet     ?demo=offline   the computer is off     ?demo=unpaired   no computer connected
//   ?demo=signin  the sign-in page     &pace=40   how long each moment of the story stays, in milliseconds
import type { Ask, Bot, Computer, JobRun, Step, TeamMessage, TeamState, ThreadDetail, Words } from '../team/api'
import recorded from './story.json'

interface Story { bot: Bot; status: object; memories: Memory[]; threadId: string; frames: ThreadDetail[]; pictures: Record<string, string>; screen: { width: number; height: number } }
interface Memory { id: string; content: string; source: string; createdAt: string; updatedAt: string; status: string; confidence: number; supersededBy: string | null }
const story = recorded as unknown as Story

const asked = new URLSearchParams(location.search)
const wishes = new Set((asked.get('demo') ?? '').split(',').filter(Boolean))
const PACE = Number(asked.get('pace')) || 420
const uuid = () => crypto.randomUUID()
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms))
const bot = story.bot

// ---- the world -------------------------------------------------------------------

const chats = new Map<string, ThreadDetail>()
const bots: Bot[] = [bot]
let computer: Computer = wishes.has('unpaired') ? { paired: false, name: null, online: false, version: null, details: null }
  : { paired: true, name: 'Home PC', online: !wishes.has('offline'), version: '0.2.0', details: { model: 'pretend-model', google: true, timezone: 'Africa/Johannesburg' } }
let email: string | null = null
let revision = Date.now()
let memories: Memory[] = [...story.memories.map(memory => ({ ...memory, createdAt: ago(9), updatedAt: ago(9) })),
  ...['Sam is a friend. Fine with plans moving.', 'Priya is a colleague. Fine with plans moving.', 'I like a window seat.', 'Deliveries go to Home, 14 Made-up Road.'].map((content, index) =>
    ({ id: uuid(), content, source: 'user_explicit', createdAt: ago(3_000 + index * 1_400), updatedAt: ago(3_000 + index * 1_400), status: 'active', confidence: 1, supersededBy: null }))]
let rules = [{ id: uuid(), label: 'Move things in your calendar' }, { id: uuid(), label: 'Send WhatsApp messages to Sam' }]
const files: Record<string, string> = {
  'thank-you-mandla.md': 'Dear Mandla,\n\nThank you for making time on Tuesday. Your notes on the board pack saved me a week.\n\nLunch is on me next time.\n',
  'plumbers.md': '# Plumbers who can come on Saturday\n\n- Pretend Plumbing, 08:00, R650 call-out\n- Made-up Drains, 10:30, R480 call-out\n',
}

function state(): TeamState {
  const all = [...chats.values()]
  return { revision: ++revision, bots, threads: all.map(chat => chat.thread), more: false, asks: all.flatMap(chat => chat.asks.filter(ask => ask.status === 'pending')), computer }
}

// ---- the open line ---------------------------------------------------------------

type Heard = (event: { data: string }) => void
const lines = new Set<Line>()
/** Stands in for the browser's EventSource. The page only ever listens for `view` and `words`. */
class Line {
  onerror: (() => void) | null = null
  private readonly chat: string | null
  private readonly heard: Record<string, Heard[]> = {}
  constructor(url: string) {
    this.chat = new URL(url, location.href).searchParams.get('thread')
    lines.add(this)
    setTimeout(() => this.view(), 0)
  }
  addEventListener(kind: string, heard: Heard): void { (this.heard[kind] ??= []).push(heard) }
  close(): void { lines.delete(this) }
  tell(kind: string, data: unknown): void { if (lines.has(this)) for (const heard of this.heard[kind] ?? []) heard({ data: JSON.stringify(data) }) }
  view(): void { this.tell('view', { state: state(), thread: this.chat ? chats.get(this.chat) ?? null : null }) }
}
const news = () => { for (const line of lines) line.view() }
const say = (words: Words) => { for (const line of lines) line.tell('words', words) }
async function write(runId: string, text: string): Promise<void> {
  const each = text.split(/(?<=\s)/)
  for (let count = 1; count <= each.length; count += 2) { say({ runId, part: 99, text: each.slice(0, count).join('') }); await sleep(Math.min(PACE / 7, 60)) }
}

// ---- the story -------------------------------------------------------------------

interface Play { frames: ThreadDetail[]; at: number; said: Map<string, Ask['status']>; over: boolean; wake: () => void }
const plays = new Map<string, Play>()
/** What each yes was for, in the order the questions were asked. The closing words are built from the ones that got a yes. */
const DID = ['I moved Priya to 11:00 tomorrow', 'emailed Priya', 'cancelled coffee with Sam', 'told Sam on WhatsApp', 'ordered your usual (R189.00, about 35 minutes)']
const brief = (text: string, most = 58) => text.length > most ? `${text.slice(0, most).trimEnd()}…` : text

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A day as the story writes it: "Thu 31 Dec". */
function dayName(from: number, days: number): string {
  const day = new Date(from)
  day.setDate(day.getDate() + days)
  return `${DAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}`
}

/** A copy of the story for one chat: its own ids, its own words, and times that start now. */
function copy(chat: string, text: string | null, began: number): ThreadDetail[] {
  let all = JSON.stringify(story.frames)
  for (const id of new Set(all.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g))) if (id !== bot.id) all = all.replaceAll(id, id === story.threadId ? chat : uuid())
  const first = Date.parse(story.frames[0].messages[0].at)
  all = all.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, at => new Date(Date.parse(at) - first + began).toISOString())
  // The story was written down on a Thursday, 31 December. Its "today" and "tomorrow" are the days it is played on.
  all = all.replaceAll('Thu 31 Dec', dayName(began, 0)).replaceAll('Fri 1 Jan', dayName(began, 1))
  const frames = JSON.parse(all) as ThreadDetail[]
  if (text) for (const frame of frames) {
    frame.thread.title = brief(text); frame.messages[0].text = text; frame.runs[0].goal = text
    if (frame.thread.last?.author === 'user') frame.thread.last.text = brief(text, 120)
  }
  return frames
}

/** A moment of the story with the owner's own answers in it. A no leaves that step undone. */
function with_(play: Play, frame: ThreadDetail): ThreadDetail {
  const no = new Set(frame.asks.flatMap((ask, index) => play.said.get(ask.id) === 'denied' ? [300 + index] : []))
  const buying = frame.asks.find(ask => ask.kind === 'spend')
  const bought = !buying || play.said.get(buying.id) !== 'denied'
  return { ...frame, asks: frame.asks.map(ask => play.said.has(ask.id) ? { ...ask, status: play.said.get(ask.id)! } : ask),
    runs: frame.runs.map(run => ({ ...run, steps: run.steps.filter(step => bought || step.seq < 500).map(step => no.has(step.seq) ? { ...step, state: 'refused' as const } : step) })) }
}

async function tell(chat: string, play: Play): Promise<void> {
  const { frames } = play
  const put = (frame: ThreadDetail) => { chats.set(chat, with_(play, frame)); news() }
  for (play.at = 0; play.at < frames.length - 1; play.at++) {
    const frame = frames[play.at]
    const settled = frame.asks.filter(ask => ask.status !== 'pending').length
    while (play.said.size < settled && !play.over) await new Promise<void>(woken => { play.wake = woken })
    if (play.over) return
    const buying = frame.asks.find(ask => ask.kind === 'spend')
    if (buying && play.said.get(buying.id) === 'denied') break
    put(frame)
    await sleep(PACE)
    if (play.over) return
  }
  // The last words are written out as they come, then the job is done.
  const before = with_(play, frames[Math.min(play.at, frames.length - 2)])
  const run = before.runs[0]
  const did = before.asks.flatMap((ask, index) => ask.status === 'denied' ? [] : [DID[index]])
  const text = `${did.length ? `${did[0].charAt(0).toUpperCase()}${[did[0].slice(1), ...did.slice(1)].join(', ')}.` : 'I left everything as it was.'} The 14:00 board review with Mandla is still on, because you have not told me it can move. Feel better soon.`
  const at = new Date().toISOString()
  chats.set(chat, { ...before, thread: { ...before.thread, activity: 'running' }, runs: [{ ...run, status: 'running', steps: run.steps.map(step => step.state === 'refused' ? step : { ...step, state: 'done' as const }) }] })
  news()
  await write(run.id, text)
  if (play.over) return
  const now = chats.get(chat)!
  chats.set(chat, { ...now, thread: { ...now.thread, activity: null, last: { author: 'bot', text: brief(text, 120), at } }, runs: [{ ...now.runs[0], status: 'done' }],
    messages: [...now.messages, { id: uuid(), seq: now.messages.length + 1, author: 'bot', botId: bot.id, runId: run.id, text, at }] })
  play.over = true
  news()
}

function begin(chat: string, text: string): void {
  const play: Play = { frames: copy(chat, text, Date.now()), at: 0, said: new Map(), over: false, wake: () => {} }
  plays.set(chat, play)
  chats.set(chat, play.frames[0])
  void tell(chat, play)
}

/** The story stopped at a moment of your choosing, for looking at one state at a time. */
function still(title: string, minutes: number, pick: (frame: ThreadDetail) => boolean): void {
  const chat = uuid()
  const frame = copy(chat, null, Date.now() - minutes * 60_000).find(pick)!
  frame.thread.title = title
  chats.set(chat, frame)
  plays.set(chat, { frames: [frame], at: 0, said: new Map(), over: true, wake: () => {} })
}

// ---- chats written by hand, for the states the story does not reach ----------------

type Wrote = [tool: string, label: string, state?: Step['state']]
interface Turn { you: string; steps?: Wrote[]; status?: string; says?: string; ask?: Pick<Ask, 'kind' | 'title' | 'detail'> & { choices?: string[] } }
function made(title: string, minutes: number, turns: Turn[]): void {
  const chat = uuid()
  const detail: ThreadDetail = { thread: { id: chat, title, botId: bot.id, last: null, activity: null }, messages: [], runs: [], asks: [], more: false }
  turns.forEach((turn, index) => {
    const at = (plus: number) => ago(minutes - index * 2 - plus / 60)
    const run: JobRun = { id: uuid(), botId: bot.id, origin: 'message', status: turn.status ?? 'done', goal: turn.you, createdAt: at(1),
      steps: (turn.steps ?? []).map(([tool, label, state = 'done'], step) => ({ seq: 100 * (step + 1), tool, label, state })) }
    detail.messages.push({ id: uuid(), seq: detail.messages.length + 1, author: 'user', botId: null, runId: null, text: turn.you, at: at(0) })
    detail.runs.push(run)
    if (turn.ask) detail.asks.push({ id: uuid(), runId: run.id, botId: bot.id, threadId: chat, batchId: `turn-${index}`, choices: [], canAlways: false, status: 'pending', answer: null, createdAt: at(20), ...turn.ask })
    if (turn.says) detail.messages.push({ id: uuid(), seq: detail.messages.length + 1, author: 'bot', botId: bot.id, runId: run.id, text: turn.says, at: at(40) })
    const last = detail.messages.at(-1)!
    detail.thread = { ...detail.thread, last: { author: last.author, text: brief(last.text, 120), at: last.at }, activity: run.status === 'done' || run.status === 'failed' || run.status === 'cancelled' ? null : run.status as 'running' | 'waiting' }
  })
  chats.set(chat, detail)
}

const PLUMBER: Turn = { you: 'Find a plumber who can come on Saturday morning. The kitchen tap is leaking.', status: 'waiting',
  steps: [['web_search', 'Searched the web for "plumber Saturday morning near me"'], ['web_read', 'Read pretend-plumbing.localhost, made-up-drains.localhost'], ['file_write', 'Saved plumbers.md'], ['ask_owner', 'Asked: Two plumbers can come on Saturday. Which one?', 'waiting']],
  ask: { kind: 'question', title: 'Two plumbers can come on Saturday. Which one?', detail: 'Both fix taps. Pretend Plumbing is nearer. Made-up Drains is cheaper.', choices: ['Pretend Plumbing, 08:00, R650', 'Made-up Drains, 10:30, R480'] } }
const LICENCE: Turn = { you: 'Renew my car licence disc online.', status: 'waiting',
  steps: [['browser_open', 'Opened pretend-licences.localhost'], ['browser_click', 'Clicked Renew a licence disc'], ['hand_over', 'Needs you: sign in to the licence site', 'waiting']],
  ask: { kind: 'takeover', title: 'Sign in to the licence site', detail: 'It asks for your ID number and a one-time code. I never type those. Open the screen, sign in, and tell me to carry on.' } }
const WEATHER: Turn[] = [{ you: 'What will the weather be in Durban this weekend?', steps: [['web_search', 'Searched the web for "Durban weather weekend"'], ['web_read', 'Read pretend-weather.localhost']],
  says: 'Durban looks good for the weekend.\n\n| Day | Weather | High | Rain |\n|---|---|---|---|\n| Saturday | Sunny, light wind | 27 °C | 10% |\n| Sunday | Cloudy by noon | 25 °C | 40% |\n\n**Best beach time:** Saturday before 11:00, while the wind is low.\n\nThis is from the pretend weather office. The numbers are made up for this demo.' },
{ you: 'And Cape Town?', steps: [['web_read', 'Read pretend-weather.localhost']],
  says: 'Cape Town is the windy one:\n\n- **Saturday:** clear, 24 °C, a strong south-easter from noon\n- **Sunday:** clear, 26 °C, calm until late afternoon\n\nIf you want the beach there, Sunday morning is the better pick.' }]
const TABLE: Turn = { you: 'Book a table for four at the harbour on Friday, around 19:00.', status: 'failed',
  steps: [['web_search', 'Searched the web for "harbour restaurant table Friday"'], ['browser_open', 'Opened pretend-tables.localhost'], ['browser_click', 'Clicked Friday 19:00', 'failed']],
  says: 'I could not finish this one. The booking page stopped answering after I picked Friday 19:00, so nothing was booked. Ask me again in a while, or name another place.' }
const NOTE: Turn = { you: 'Draft a thank-you note to Mandla for Tuesday. Keep it short.', steps: [['file_write', 'Saved thank-you-mandla.md']],
  says: 'Here is a draft. It is also saved in your files.\n\n> Dear Mandla,\n>\n> Thank you for making time on Tuesday. Your notes on the board pack saved me a week.\n>\n> Lunch is on me next time.\n\nWant it warmer, or shorter?' }
const CAN: Turn = { you: 'What can you do?',
  says: 'Most things you would do in a browser or your calendar, on your own computer:\n\n- **Look things up** and tell you what the site itself says\n- **Order and book**, and stop for your yes before any money moves\n- **Move your day around**: calendar, email, WhatsApp\n- **Remember** people and what you like\n\nTell me what you need in plain words.' }

if (wishes.has('states')) {
  still('Working: steps going by', 1, frame => frame.runs[0].status === 'running' && frame.runs[0].steps.length >= 4 && frame.runs[0].steps.some(step => step.state === 'running'))
  still('Waiting: four yeses and one buy', 3, frame => frame.asks.filter(ask => ask.status === 'pending').length === 5 && frame.runs[0].steps.length >= 9)
  still('Waiting: yes to buy', 5, frame => frame.asks.filter(ask => ask.status === 'pending').length === 1 && frame.runs[0].steps.length >= 10)
  still('Done: two pictures picked', 8, frame => frame.runs[0].status === 'done')
  made('A question with choices', 12, [PLUMBER])
  made('Needs you: take over the screen', 15, [LICENCE])
  made('Did not finish', 20, [TABLE])
  made('Stopped by you', 25, [{ ...TABLE, status: 'cancelled', steps: TABLE.steps!.slice(0, 2), says: undefined }])
  made('A long answer: table, list, two turns', 30, WEATHER)
  made('A quoted draft', 35, [NOTE])
} else if (!wishes.has('empty')) {
  still('Hey chomiii, feeling bad today. Check my calendar and move…', 6, frame => frame.runs[0].status === 'done')
  made('Find a plumber who can come on Saturday morning. The kitchen…', 40, [PLUMBER])
  made('Renew my car licence disc online.', 60 * 26, [LICENCE])
  made('What will the weather be in Durban this weekend?', 60 * 28, WEATHER)
  made('Book a table for four at the harbour on Friday, around 19:00.', 60 * 31, [TABLE])
  made('Draft a thank-you note to Mandla for Tuesday. Keep it short.', 60 * 24 * 4, [NOTE])
  made('What can you do?', 60 * 24 * 6, [CAN])
}

// ---- answers -----------------------------------------------------------------------

class Problem extends Error { status: number; constructor(status: number, title: string) { super(title); this.status = status } }
const chatOf = (pick: (chat: ThreadDetail) => boolean) => [...chats.entries()].find(([, chat]) => pick(chat))

function decide(ids: string[], decision: string, answer?: string): void {
  for (const id of ids) {
    const found = chatOf(chat => chat.asks.some(ask => ask.id === id))
    if (!found) continue
    const [chat, detail] = found, play = plays.get(chat)
    const status = (decision === 'answered' || decision === 'denied' || decision === 'always' ? decision : 'once') as Ask['status']
    if (play && !play.over) {
      play.said.set(id, status)
      chats.set(chat, with_(play, play.frames[Math.min(play.at, play.frames.length - 2)]))
      play.wake()
    } else {
      // A chat written by hand: the answer closes it with a line of thanks.
      const ask = detail.asks.find(each => each.id === id)!
      const run = detail.runs.find(each => each.id === ask.runId)!
      const text = status === 'denied' ? 'All right, I left it there.' : answer ? `Thanks. I will go with “${answer}”.` : 'Thanks. I carried on from where you left it, and it is done.'
      const at = new Date().toISOString()
      chats.set(chat, { ...detail, thread: { ...detail.thread, activity: null, last: { author: 'bot', text, at } }, asks: detail.asks.map(each => each.id === id ? { ...each, status, answer: answer ?? null } : each),
        runs: detail.runs.map(each => each.id === run.id ? { ...each, status: 'done', steps: each.steps.map(step => step.state === 'waiting' ? { ...step, state: status === 'denied' ? 'refused' as const : 'done' as const } : step) } : each),
        messages: [...detail.messages, { id: uuid(), seq: detail.messages.length + 1, author: 'bot', botId: bot.id, runId: run.id, text, at }] })
    }
  }
  news()
}

function stop(runId: string): void {
  const found = chatOf(chat => chat.runs.some(run => run.id === runId))
  if (!found) return
  const [chat, detail] = found, play = plays.get(chat)
  if (play) { play.over = true; play.wake() }
  chats.set(chat, { ...detail, thread: { ...detail.thread, activity: null }, asks: detail.asks.map(ask => ask.status === 'pending' ? { ...ask, status: 'closed' } : ask),
    runs: detail.runs.map(run => run.id === runId ? { ...run, status: 'cancelled', steps: run.steps.filter(step => step.state !== 'running') } : run) })
  news()
}

/** In a chat that already exists there is only one thing to say: how to see the story. */
function reply(chat: string, text: string): TeamMessage {
  const detail = chats.get(chat)
  if (!detail) throw new Problem(404, 'That chat does not exist any more.')
  const at = new Date().toISOString()
  const mine: TeamMessage = { id: uuid(), seq: detail.messages.length + 1, author: 'user', botId: null, runId: null, text, at }
  const run: JobRun = { id: uuid(), botId: bot.id, origin: 'message', status: 'running', goal: text, createdAt: at, steps: [] }
  chats.set(chat, { ...detail, thread: { ...detail.thread, activity: 'running', last: { author: 'user', text: brief(text, 120), at } }, messages: [...detail.messages, mine], runs: [...detail.runs, run] })
  news()
  void (async () => {
    const words = 'This is a demo with made-up data, so I have one story to tell. Start a new chat, say anything, and watch it play.'
    await sleep(PACE)
    await write(run.id, words)
    const now = chats.get(chat)
    if (!now) return
    const done = new Date().toISOString()
    chats.set(chat, { ...now, thread: { ...now.thread, activity: null, last: { author: 'bot', text: words, at: done } }, runs: now.runs.map(each => each.id === run.id ? { ...each, status: 'done' } : each),
      messages: [...now.messages, { id: uuid(), seq: now.messages.length + 1, author: 'bot', botId: bot.id, runId: run.id, text: words, at: done }] })
    news()
  })()
  return mine
}

/** What the computer would answer. Pictures are the ones the real run took, and only of steps that are done. */
function fromComputer(method: string, params: Record<string, unknown>): unknown {
  if (!computer.online) throw new Problem(503, 'Your computer is not connected.')
  const pictured = (runId: unknown) => (chatOf(chat => chat.runs.some(run => run.id === runId))?.[1].runs.find(run => run.id === runId)?.steps ?? [])
    .filter(step => step.state === 'done' && story.pictures[step.seq]).map(step => step.seq)
  switch (method) {
    case 'status': return story.status
    case 'shots': return { shots: pictured(params.runId) }
    case 'shot': {
      const image = pictured(params.runId).includes(Number(params.seq)) ? story.pictures[String(params.seq)] : undefined
      if (!image) throw new Problem(404, 'That picture is not on this computer any more.')
      return { image }
    }
    case 'screen': return { image: story.pictures[Object.keys(story.pictures)[0]], url: 'http://pretend-eats.localhost/checkout', ...story.screen }
    case 'files.list': return { files: Object.keys(files) }
    case 'files.read': return { content: files[String(params.path)] ?? '' }
    case 'model.list': return { models: ['pretend-model'] }
    case 'google.start': return { url: location.href }
    default: return {}
  }
}

function answer(method: string, path: string, body: Record<string, unknown>): unknown {
  const [, first, second, third, fourth] = path.split('?')[0].split('/')
  const on = `${method} /${[first, second].filter(Boolean).join('/')}`
  if (on === 'GET /health') return { status: 'UP', service: 'chomiii' }
  if (first === 'account') {
    if (method === 'GET') return { required: wishes.has('signin'), signups: 'open', email }
    email = second === 'logout' || method === 'DELETE' ? null : String(body.email ?? 'you@example.com')
    return undefined
  }
  if (first === 'memories') {
    const now = new Date().toISOString()
    if (method === 'GET') return memories
    if (method === 'DELETE') { memories = second ? memories.filter(memory => memory.id !== second) : []; return undefined }
    if (method === 'POST' && !second) { const memory = { id: uuid(), content: String(body.content), source: 'user_explicit', createdAt: now, updatedAt: now, status: 'active', confidence: 1, supersededBy: null }; memories = [memory, ...memories]; return memory }
    memories = memories.map(memory => memory.id === second ? { ...memory, content: typeof body.content === 'string' ? body.content : memory.content, status: 'active', updatedAt: now } : memory)
    return memories.find(memory => memory.id === second)
  }
  if (first !== 'team') throw new Problem(404, 'The demo does not know that one.')
  switch (second) {
    case 'begin': case 'state': return state()
    case 'threads':
      if (!third) {
        if (method === 'GET') return { threads: [], more: false }
        begin(String(body.id), String(body.text)); news()
        return { id: body.id }
      }
      if (fourth === 'messages') return reply(third, String(body.text))
      if (method === 'GET') { const chat = chats.get(third); if (!chat) throw new Problem(404, 'That chat does not exist any more.'); return chat }
      if (method === 'PUT') { const chat = chats.get(third); if (chat) chats.set(third, { ...chat, thread: { ...chat.thread, title: String(body.title) } }) }
      if (method === 'DELETE') { const play = plays.get(third); if (play) { play.over = true; play.wake() } chats.delete(third) }
      news()
      return undefined
    case 'asks': decide(body.askIds as string[], String(body.decision), typeof body.answer === 'string' ? body.answer : undefined); return undefined
    case 'runs': stop(third); return undefined
    case 'bots': {
      const at = bots.findIndex(each => each.id === third)
      if (method === 'DELETE') { if (at > 0) bots.splice(at, 1) } else if (at >= 0) bots[at] = { ...bots[at], ...body as Partial<Bot> }
      else bots.push({ id: uuid(), name: String(body.name), job: String(body.job), colour: String(body.colour), model: body.model ? String(body.model) : null, front: false })
      news()
      return method === 'POST' ? { id: bots.at(-1)!.id } : undefined
    }
    case 'rules':
      if (method === 'GET') return rules
      rules = rules.filter(rule => rule.id !== third)
      return undefined
    case 'computer':
      if (third === 'ask') return fromComputer(String(body.method), (body.params ?? {}) as Record<string, unknown>)
      computer = third === 'pair' ? { paired: true, name: 'Home PC', online: true, version: '0.2.0', details: { model: 'pretend-model', google: true, timezone: 'Africa/Johannesburg' } }
        : { paired: false, name: null, online: false, version: null, details: null }
      news()
      return third === 'pair' ? { name: 'Home PC' } : undefined
    default: throw new Problem(404, 'The demo does not know that one.')
  }
}

/** Puts the demo in the place of the server. Call it before the page starts. */
export function startDemo(): void {
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (!url.pathname.startsWith('/api/')) return real(input, init)
    await sleep(60)
    try {
      const sent = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) as Record<string, unknown> : {}
      const found = answer((init?.method ?? 'GET').toUpperCase(), url.pathname.slice(4) + url.search, sent)
      return found === undefined ? new Response(null, { status: 204 }) : new Response(JSON.stringify(found), { status: 200, headers: { 'Content-Type': 'application/json' } })
    } catch (failed) {
      if (!(failed instanceof Problem)) throw failed
      return new Response(JSON.stringify({ title: failed.message }), { status: failed.status, headers: { 'Content-Type': 'application/json' } })
    }
  }
  window.EventSource = Line as unknown as typeof EventSource
}
