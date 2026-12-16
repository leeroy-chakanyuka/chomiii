// A stand-in for the hosted half that keeps everything in memory.
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ApiError, type AskBody, type Decision, type Finished, type Job, type Person, type Step } from '../src/api.ts'
import { Browsers } from '../src/browser.ts'
import { env, Store } from '../src/config.ts'
import { Google } from '../src/google.ts'
import { Model } from '../src/model.ts'
import { Run, type Desk } from '../src/run.ts'
import { Shops } from '../src/shops.ts'
import { startWorld, type World } from '../demo/world.ts'

export const ZONE = 'Africa/Johannesburg'
export const SAM: Person = { id: 'p-sam', name: 'Sam', relation: 'friend', phone: '+27 82 000 0001', flexible: true, trusted: false }
export const PRIYA: Person = { id: 'p-priya', name: 'Priya', email: 'priya@example.com', flexible: true, trusted: false }

export interface Office {
  world: World; desk: Desk; asks: AskBody[]; steps: Map<number, { tool: string; label: string; state: string }>; ended: { status: string; text: string }[]; said: string[]
  /** What the owner taps. Return nothing to leave the question open. */
  owner(ask: AskBody): Decision['status'] | Decision | undefined
  /** The owner answers a question they had left open. */
  answer(ask: AskBody, status: Decision['status']): void
  job(change?: Partial<Job>): Job
  run(job: Job): Run
  leave(): void
  close(): Promise<void>
}

export async function openOffice(): Promise<Office> {
  const world = await startWorld(ZONE)
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'chomiii-test-')))
  store.save({ google: { clientId: 'x', clientSecret: 'x', refreshToken: 'x', email: 'you@example.com' } })
  const known = '/opt/pw-browsers/chromium'
  const browserPath = process.env.CHOMIII_BROWSER_PATH ?? (existsSync(known) ? known : undefined)
  const settings = { ...env, timezone: ZONE, privateNetwork: true, googleApi: world.url, gmailApi: world.url, googleToken: `${world.url}/token`, whatsappWeb: world.chat, browserPath, searchEngines: [`${world.url}/search?q={words}`] }
  const browsers = new Browsers(store, settings)
  const answers = new Map<string, Decision>()
  const waiting = new Map<string, (decision: Decision) => void>()
  let leaving = new AbortController()
  const office: Office = {
    world, asks: [], steps: new Map(), ended: [], said: [], owner: () => 'once', desk: {} as Desk,
    job: change => ({ id: '00000000-0000-4000-8000-000000000001', origin: 'message', goal: `Hey chomiii, feeling bad today. Check my calendar and move around what you can. (${new URL(world.shop).host})`,
      depth: 0, attempts: 1, seenSeq: 1, bot: { id: '00000000-0000-4000-8000-00000000000a', name: 'chomiii', job: 'Look after the owner.', front: true }, threadId: '00000000-0000-4000-8000-0000000000cc',
      history: [], teammates: [], memories: ['The usual is butter chicken with garlic naan from Pretend Eats.'], people: [{ ...SAM }, { ...PRIYA }], skills: [], ...change }),
    run: job => new Run(job, office.desk),
    answer: (ask, status) => { const decision = { askId: ask.callId, status }; answers.set(ask.callId, decision); waiting.get(ask.callId)?.(decision) },
    leave: () => { leaving.abort(); leaving = new AbortController(); office.desk = desk() },
    close: async () => { await browsers.close(); await world.close() },
  }
  const server = {
    steps: async (_run: string, steps: Step[]) => { for (const step of steps) office.steps.set(step.seq, step) },
    words: async () => {},
    say: async (_run: string, _key: string, text: string) => { office.said.push(text) },
    ask: async (run: string, bodies: AskBody[]) => bodies.map(asked => {
      // One question per call of one job, like the server.
      const body = { ...asked, callId: `${run}/${asked.callId}` }, earlier = answers.get(body.callId)
      if (earlier) return earlier
      office.asks.push(body)
      const reply = office.owner(body)
      const decision = typeof reply === 'object' ? reply : { askId: body.callId, status: reply ?? 'pending' }
      if (decision.status !== 'pending') answers.set(body.callId, decision)
      return decision
    }),
    tool: async (_run: string, _call: string, name: string, args: Record<string, unknown>) => name === 'save_person' ? { person: { id: `p-${String(args.name)}`, trusted: false, flexible: false, ...args } } : { ok: true },
    child: async () => { throw new ApiError(409, 'No teammates here.') },
    finish: async (_run: string, { steps, ...end }: { status: string; text: string; steps: Step[] }) => { for (const step of steps) office.steps.set(step.seq, step); office.ended.push(end) },
  }
  const desk = (): Desk => ({ api: server as unknown as Desk['api'], browsers, google: new Google(store, settings), env: settings, store, shops: new Shops(store), mcp: [], leaving: leaving.signal, modelAddress: '',
    model: () => new Model({ provider: 'custom', baseUrl: `${world.url}/v1`, apiKey: '', model: 'pretend-model' }, undefined, async () => {}),
    expectAnswer: (_run, askId) => new Promise(resolve => { 
      const ask = office.asks.find(each => each.callId === askId), reply = ask && office.owner(ask)
      const known = answers.get(askId) ?? (typeof reply === 'object' ? reply : reply && { askId, status: reply })
      if (known) resolve(known)
      else waiting.set(askId, resolve)
    }), expectResult: async (): Promise<Finished> => ({ runId: '', status: 'done', result: '' }), idle: (_run, wait) => wait, settle: work => work })
  office.desk = desk()
  return office
}
