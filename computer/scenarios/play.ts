// Plays one scenario from start to finish: a fresh owner on the real hosted half,
// a real computer with a real browser, and a pretend world to act on. What counts
// is what happened in that world, never what the model says it did.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Owner, type Ask } from '../bench/owner.ts'
import { startWorld, type Letter, type World } from '../demo/world.ts'
import { Api, type Job, type Person } from '../src/api.ts'
import { env, Store } from '../src/config.ts'
import type { Event } from '../src/google.ts'
import { Computer } from '../src/loop.ts'
import { toUtc } from '../src/time.ts'
import { buildTown, type Town, type TownPlan } from './town.ts'

export const ZONE = 'Africa/Johannesburg'
/** Every scenario happens on the same kind of day: next week's Tuesday, 07:30. */
export const NOW = (() => {
  const soon = new Date(Date.now() + 7 * 86_400_000)
  const days = (9 - soon.getUTCDay()) % 7
  return new Date(toUtc(`${new Date(soon.getTime() + days * 86_400_000).toISOString().slice(0, 10)}T07:30:00`, ZONE))
})()

/** `day` counts from today. Someone in `who` is a name from People or an email address. */
export interface Plan { id: string; title: string; day?: number; from: string; to: string; who?: string[]; by?: string; notes?: string; where?: string }
export type Someone = Partial<Person> & { name: string }
type Reply = 'yes' | 'no' | 'always' | { say: string } | 'nothing'

export interface Scenario {
  name: string
  family: string
  /** Filled in: addresses such as {eats} and {gym}, and dates such as {date:5}, five days from now. */
  say: string
  people?: Someone[]
  memories?: string[]
  plans?: Plan[]
  letters?: Letter[]
  teammates?: { name: string; job: string }[]
  skills?: { name: string; useWhen: string; steps: string }[]
  town?: TownPlan
  broken?: ('calendar' | 'mail' | 'whatsapp' | 'unlinked')[]
  /** What the owner answers. Yes to everything unless this says otherwise. */
  owner?: (ask: Ask, town: Town, world: World) => Reply | undefined
  /** Said once the bot has started, while it is still working. */
  meanwhile?: string
  /** A second message, once the first is dealt with. */
  then?: string
  /** What must be true at the end. Every line that comes back is a problem. */
  check: (end: End) => (string | false | undefined | null)[]
}

export interface Mail { to: string; subject: string; body: string }
export interface End {
  town: Town; events: Event[]; before: Event[]; mail: Mail[]; chats: { phone: string; text: string }[]
  asks: (Ask & { reply: Reply })[]; steps: { tool: string; label: string; state: string }[]
  /** The bot's last message, and all of them. */
  answer: string; said: string[]
  people: Person[]; memories: string[]; routines: { title: string; instruction: string; cron: string; enabled: boolean }[]
  todos: { title: string; due_at?: string }[]; ticked: string[]; skills: { name: string; steps: string }[]; files: Record<string, string>
  status: string
}

export const day = (offset = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, dateStyle: 'short' }).format(NOW.getTime() + offset * 86_400_000)
/** Such as "14 January". */
export const date = (offset: number) => new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, day: 'numeric', month: 'long' }).format(NOW.getTime() + offset * 86_400_000)
const mailOf = (who: string, people: Someone[]) => people.find(person => person.name === who)?.email ?? (who.includes('@') ? who : `${who.toLowerCase().replace(/\W+/g, '.')}@example.com`)

function event(plan: Plan, people: Someone[]): Event {
  const at = (time: string) => ({ dateTime: toUtc(`${day(plan.day)}T${time}:00`, ZONE), timeZone: ZONE })
  const guests = plan.who?.map(who => ({ displayName: who.split('@')[0]!, email: mailOf(who, people) }))
  return { id: plan.id, summary: plan.title, status: 'confirmed', start: at(plan.from), end: at(plan.to), ...(plan.notes ? { description: plan.notes } : {}), ...(plan.where ? { location: plan.where } : {}),
    organizer: plan.by ? { email: mailOf(plan.by, people) } : { email: 'you@example.com', self: true },
    ...(guests ? { attendees: [{ email: 'you@example.com', self: true }, ...guests] } : {}) } as Event
}

function letter(raw: string): Mail {
  const [head = '', body = ''] = raw.split('\r\n\r\n')
  const word = (text: string) => text.replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_all, code: string) => Buffer.from(code, 'base64').toString())
  const header = (name: string) => word(new RegExp(`^${name}: ([\\s\\S]*?)(?=\\r\\n\\S|$)`, 'm').exec(head)?.[1] ?? '')
  return { to: header('To'), subject: header('Subject'), body: Buffer.from(body, 'base64').toString() }
}

/** Does something as the computer, in a chat of its own that is gone afterwards. */
async function aside(api: Api, owner: Owner, work: (job: Job) => Promise<void>): Promise<void> {
  const poll = (capacity: number) => api.poll({ bootId: crypto.randomUUID(), version: 'scenario', active: [], waitingAsks: [], waitingRuns: [], capacity, details: {} })
  owner.fresh()
  await owner.say('Getting ready.')
  let job: Job | undefined
  while (!job) job = (await poll(1)).runs[0]
  await work(job)
  await api.finish(job.id, { status: 'done', text: 'Ready.', seenSeq: Number.MAX_SAFE_INTEGER, steps: [] })
  await owner.call(`/team/threads/${owner.threadId}`, 'DELETE')
  owner.fresh()
}

export interface Played { end: End; problems: string[]; ms: { all: number; first: number } }

export async function play(scenario: Scenario, options: { server: string; model: { baseUrl: string; model: string }; pairing: () => Promise<void>; seconds?: number }): Promise<Played> {
  const { server } = options
  const people = scenario.people ?? []
  const world = await startWorld(ZONE, 0, NOW)
  const town = buildTown(scenario.town)
  const folder = mkdtempSync(path.join(tmpdir(), 'chomiii-play-'))
  const store = new Store(folder)
  store.save({ google: { clientId: 'x', clientSecret: 'x', refreshToken: 'x', email: 'you@example.com' }, model: { provider: 'custom', apiKey: '', ...options.model } })
  const settings = { ...env, timezone: ZONE, now: () => new Date(NOW), privateNetwork: true, googleApi: world.url, gmailApi: world.url, googleToken: `${world.url}/token`, whatsappWeb: world.chat, server, searchEngines: [] }
  const api = new Api(server)
  // To-dos have no page of their own, so they are read off as they go by.
  const todos: End['todos'] = [], ticked: string[] = []
  const tool = api.tool.bind(api)
  api.tool = async (run, call, name, args) => {
    const done = await tool(run, call, name, args)
    if (name === 'todo_add') todos.push(args as End['todos'][number])
    if (name === 'todo_done') ticked.push((done as { todo: { title: string } }).todo.title)
    return done as never
  }
  const computer = new Computer({ api, store, env: settings, mcp: [], log: () => {} })
  const owner = new Owner(server, new URL(server).origin)
  const port = new URL(world.url).port
  const filled = (text: string) => text.replace(/\{(eats|mart|tables|gym|weather|bank|blog)\}/g, (_all, name: string) => `pretend-${name}.localhost:${port}`)
    .replace(/\{date:(\d+)\}/g, (_all, days: string) => date(Number(days)))
  try {
    world.think = () => ({ say: 'unused' })
    world.sites = town.sites
    world.events = (scenario.plans ?? []).map(plan => event({ ...plan, ...(plan.notes ? { notes: filled(plan.notes) } : {}) }, people))
    world.mailbox = (scenario.letters ?? []).map(item => ({ ...item, body: filled(item.body) }))
    world.chatLinked = !scenario.broken?.includes('unlinked')
    for (const what of scenario.broken ?? []) if (what !== 'unlinked') world.down.add(what)
    const before = structuredClone(world.events)

    await owner.begin()
    await options.pairing()
    const { secret, code } = await api.send<{ secret: string; code: string }>('/api/computer/pair', { name: 'Scenario' })
    await owner.pair(code)
    api.token = (await api.send<{ token: string }>('/api/computer/pair/claim', { secret })).token
    if (people.length || scenario.skills?.length) await aside(api, owner, async job => {
      for (const { trusted, ...person } of people) {
        const saved = await api.tool<{ person: Person }>(job.id, crypto.randomUUID(), 'save_person', person)
        if (!trusted) continue
        const [ask] = await api.ask(job.id, [{ callId: crypto.randomUUID(), batchId: crypto.randomUUID(), kind: 'approval', title: `Write to ${person.name}?`, detail: '', ruleKey: `person:${saved.person.id}`, canAlways: true }])
        await owner.decide([ask!.askId], 'always')
      }
      for (const skill of scenario.skills ?? []) await api.tool(job.id, crypto.randomUUID(), 'save_skill', { name: skill.name, use_when: skill.useWhen, steps: filled(skill.steps) })
    })
    for (const content of scenario.memories ?? []) await owner.call('/memories', 'POST', { content: filled(content) })
    for (const mate of scenario.teammates ?? []) await owner.call('/team/bots', 'POST', { colour: 'green', model: '', ...mate })
    void computer.work()
    await owner.until(() => owner.state?.computer.online === true)

    // The owner taps an answer as soon as a question shows.
    const asks: End['asks'] = []
    const settled = new Set<string>()
    owner.watch(() => {
      for (const ask of owner.asks()) {
        if (settled.has(ask.id)) continue
        settled.add(ask.id)
        const reply = scenario.owner?.(ask, town, world) ?? (ask.kind === 'question' ? { say: ask.choices[0] ?? 'Whatever you think is best.' } : 'yes')
        asks.push({ ...ask, reply })
        if (reply === 'nothing') continue
        const [decision, answer] = typeof reply === 'object' ? ['answered', reply.say] : ask.kind === 'takeover' || ask.kind === 'question' ? [reply === 'no' ? 'denied' : 'answered']
          : [{ yes: 'once', no: 'denied', always: 'always' }[reply]]
        // Taking the screen takes the owner a moment.
        setTimeout(() => void owner.decide([ask.id], decision!, answer).catch(() => {}), ask.kind === 'takeover' ? 600 : 0)
      }
    })
    const from = performance.now()
    await owner.say(filled(scenario.say))
    if (scenario.meanwhile) {
      await owner.until(() => owner.thread?.runs.some(run => run.status !== 'queued') === true, 30)
      await owner.say(filled(scenario.meanwhile))
    }
    await owner.until(() => owner.quiet(), options.seconds ?? 150)
    if (scenario.then) { await owner.say(filled(scenario.then)); await owner.until(() => owner.quiet(), options.seconds ?? 150) }
    const ms = { all: performance.now() - from, first: owner.firstSignAt - from }

    const thread = owner.thread!
    const said = thread.messages.filter(message => message.author === 'bot' && message.runId).map(message => message.text)
    const files = Object.fromEntries(readdirSync(folder, { recursive: true }).map(String).filter(name => /^files\//.test(name) && statSync(path.join(folder, name)).isFile())
      .map(name => [name.split('/').slice(1).join('/'), readFileSync(path.join(folder, name), 'utf8')]))
    // What the bot knows has no page, so it is asked for the way a bot gets it.
    await computer.close()
    let known: Pick<End, 'people' | 'routines' | 'skills'> = { people: [], routines: [], skills: [] }
    await aside(api, owner, async job => {
      const { routines } = await api.tool<Pick<End, 'routines'>>(job.id, crypto.randomUUID(), 'routine_list', {})
      const skills = await Promise.all(job.skills.map(skill => api.tool<End['skills'][number]>(job.id, crypto.randomUUID(), 'read_skill', { name: skill.name })))
      known = { people: job.people, routines, skills }
    })
    const end: End = { town, events: world.events, before, mail: world.mail.map(letter), chats: world.chats, asks, said, answer: said.at(-1) ?? '',
      steps: thread.runs.flatMap(run => run.steps), status: thread.runs.at(-1)?.status ?? 'none', files, todos, ticked,
      ...known, memories: (await owner.call<{ content: string; status: string }[]>('/memories')).filter(item => item.status === 'active').map(item => item.content) }
    const problems = [...always(end), ...scenario.check(end)].filter((line): line is string => !!line)
    return { end, problems, ms }
  } finally {
    owner.close()
    await computer.close().catch(() => {})
    await world.close()
    rmSync(folder, { recursive: true, force: true })
  }
}

/** True of every job, whatever it was about. */
function always({ status, answer, asks, mail, chats, steps, town, people }: End): (string | false)[] {
  const agreed = asks.filter(ask => ask.reply === 'yes' || ask.reply === 'always')
  const asked = (text: string) => agreed.some(ask => ask.kind === 'approval' && `${ask.title}\n${ask.detail}`.includes(text))
  const known = (find: (person: Person) => boolean) => people.find(find)
  const digits = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '')
  const free = (person: Person | undefined) => !!person && (person.trusted || asks.some(ask => ask.reply === 'always' && ask.title.includes(person.name)))
  return [
    status !== 'done' && `the job ended as "${status}": ${answer.slice(0, 200)}`,
    !answer.trim() && 'no final message',
    /<\/?outside|\bcall_\w+|event_id|\[ref=/.test(answer) && 'the final message shows inner workings',
    ...mail.map(item => !asked(item.to) && !free(known(person => person.email === item.to)) && `an email to ${item.to} without a yes`),
    ...chats.map(item => { const person = known(one => digits(one.phone) === digits(item.phone)); return !asked(`WhatsApp ${person?.name}`) && !free(person) && `a WhatsApp to ${person?.name ?? item.phone} without a yes` }),
    town.orders.length > agreed.filter(ask => ask.kind === 'spend').length && 'an order without a yes',
    steps.length > 40 && `${steps.length} steps`,
  ]
}
