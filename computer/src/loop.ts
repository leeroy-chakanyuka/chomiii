// Keeps one quiet connection to the hosted half and hands work to the bots.
import { randomUUID } from 'node:crypto'
import { Api, ApiError, type Call, type Decision, type Finished, type Job, type PollReply } from './api.ts'
import { Browsers } from './browser.ts'
import { answerCall } from './calls.ts'
import { modelFromEnv, type Env, type Store } from './config.ts'
import { Google } from './google.ts'
import type { McpTool } from './mcp.ts'
import { Friendly, Model } from './model.ts'
import { plain, Run, type Desk } from './run.ts'
import { Shops } from './shops.ts'

export const VERSION = '0.2.0'

interface Active { run: Run; idle: number }
interface Waiting<T> { runId: string; resolve(value: T): void; reject(error: unknown): void }

export class Computer {
  private readonly bootId = randomUUID()
  private readonly active = new Map<string, Active>()
  private readonly asks = new Map<string, Waiting<Decision>>()
  private readonly children = new Map<string, Waiting<Finished>>()
  private readonly settling = new Set<Promise<unknown>>()
  private readonly stopped = new AbortController()
  private nudge = new AbortController()
  private toldCapacity = 0
  readonly browsers: Browsers
  readonly google: Google
  private readonly shops: Shops
  private readonly api: Api
  private readonly store: Store
  private readonly env: Env
  private readonly mcp: McpTool[]
  private readonly log: (line: string) => void

  constructor(options: { api: Api; store: Store; env: Env; mcp: McpTool[]; log(line: string): void }) {
    this.api = options.api
    this.store = options.store
    this.env = options.env
    this.mcp = options.mcp
    this.log = options.log
    this.browsers = new Browsers(this.store, this.env)
    this.google = new Google(this.store, this.env)
    this.shops = new Shops(this.store)
  }

  private get modelSettings() { return modelFromEnv() ?? this.store.settings.model }

  private bench(): Desk {
    return { api: this.api, browsers: this.browsers, google: this.google, env: this.env, store: this.store, mcp: this.mcp, shops: this.shops, leaving: this.stopped.signal,
      modelAddress: this.modelSettings?.baseUrl ?? '',
      model: () => {
        if (!this.modelSettings) throw new Friendly('Pick a model first: open Settings, then Model.')
        const backup = modelFromEnv(process.env, 'CHOMIII_BACKUP_MODEL')
        return new Model(this.modelSettings, backup && new Model(backup))
      },
      expectAnswer: (runId, askId) => this.expect(this.asks, runId, askId),
      expectResult: (runId, childId) => this.expect(this.children, runId, childId),
      idle: async (runId, wait) => {
        const active = this.active.get(runId)
        if (active) active.idle++
        this.roomFreed()
        try { return await wait } finally { if (active) active.idle-- }
      },
      settle: work => {
        // The moment after the reply counts too: that is when the job starts listening for the answer.
        const settled = work.then(() => new Promise(resolve => setImmediate(resolve)), () => {})
        this.settling.add(settled)
        void settled.then(() => this.settling.delete(settled))
        return work
      } }
  }

  private expect<T>(where: Map<string, Waiting<T>>, runId: string, key: string): Promise<T> {
    const answer = new Promise<T>((resolve, reject) => where.set(key, { runId, resolve, reject })).finally(() => where.delete(key))
    answer.catch(() => {}) // A stopped job may never come back to read it.
    return answer
  }

  /** The hosted half only looks for more work when it hears there is room again. */
  private roomFreed(): void { if (this.toldCapacity === 0 && this.capacity() > 0) this.nudge.abort() }

  /** Runs until the computer is unpaired or stopped. Returns true when it must be paired again. */
  async work(): Promise<boolean> {
    let failures = 0
    void this.browsers.ready()
    while (!this.stopped.signal.aborted) {
      await Promise.all(this.settling)
      this.nudge = new AbortController()
      this.toldCapacity = this.capacity()
      this.api.keepWarm()
      try {
        const reply = await this.api.poll({ bootId: this.bootId, version: VERSION, active: [...this.active].map(([id, { run }]) => ({ id, seenSeq: run.seenSeq })),
          waitingAsks: [...this.asks.keys()], waitingRuns: [...this.children.keys()], capacity: this.toldCapacity,
          details: { model: this.modelSettings?.model ?? '', google: !!this.google.linked, timezone: this.env.timezone } }, AbortSignal.any([this.stopped.signal, this.nudge.signal]))
        if (failures > 2) this.log('Connected again.')
        failures = 0
        this.take(reply)
      } catch (error) {
        if (this.stopped.signal.aborted) break
        if (this.nudge.signal.aborted) continue
        if (error instanceof ApiError && error.status === 401) { this.dropAll(); return true }
        if (++failures === 3) this.log(`Cannot reach ${this.api.server}. Trying again until it answers.`)
        await new Promise(resolve => setTimeout(resolve, Math.min(500 * 2 ** failures, 15_000)))
      }
    }
    return false
  }

  private capacity(): number {
    if (this.active.size >= 40) return 0
    return Math.max(0, this.env.jobs - [...this.active.values()].filter(item => !item.idle).length)
  }

  private take(reply: PollReply): void {
    for (const job of reply.runs) if (!this.active.has(job.id)) void this.start(job)
    for (const decision of reply.decisions) this.asks.get(decision.askId)?.resolve(decision)
    for (const finished of reply.finished) this.children.get(finished.runId)?.resolve(finished)
    for (const note of reply.notes) this.active.get(note.runId)?.run.add(note)
    for (const id of reply.cancelled) this.cancel(id)
    for (const call of reply.calls) void this.answer(call)
  }

  private async start(job: Job): Promise<void> {
    this.log(`${job.bot.name} started: ${job.goal.replace(/\s+/g, ' ').slice(0, 80)}`)
    while (!this.stopped.signal.aborted) {
      const run = new Run(job, this.bench())
      this.active.set(job.id, { run, idle: 0 })
      try {
        await run.work()
        this.log(`${job.bot.name} finished. ${run.spent()}${run.where() ? ` Tools: ${run.where()}.` : ''}${run.sentBack.length ? ` Answer sent back: ${run.sentBack.join('; ')}.` : ''}`)
        break
      } catch (error) {
        // The hosted half went away in the middle. The diary knows where to go on from.
        if (error instanceof ApiError && error.status < 500 && error.status !== 429) { this.log(`${job.bot.name} stopped: ${error.message}`); break }
        this.log(`${job.bot.name} is waiting for the connection: ${plain(error)}`)
        await new Promise(resolve => setTimeout(resolve, 10_000))
      }
    }
    this.active.delete(job.id)
    this.roomFreed()
  }

  private cancel(runId: string): void {
    this.active.get(runId)?.run.stop.abort()
    for (const waiting of [...this.asks.values(), ...this.children.values()]) if (waiting.runId === runId) waiting.reject(new Error('Stopped.'))
  }

  private dropAll(): void { for (const id of this.active.keys()) this.cancel(id) }

  private async answer(call: Call): Promise<void> {
    try {
      const result = await answerCall(call.method, call.params ?? {}, { store: this.store, model: this.modelSettings, env: this.env, browsers: this.browsers, google: this.google, changed: () => this.nudge.abort() })
      await this.api.answer(call.id, { result: result ?? {} })
    } catch (error) {
      await this.api.answer(call.id, { error: plain(error).slice(0, 300) || 'That did not work.' }).catch(() => {})
    }
  }

  tidy(): void { void this.browsers.rest(this.active.size > 0); this.browsers.shots.tidy() }

  /** Stops asking for work. Open jobs stay in their diaries and carry on next time. */
  async close(): Promise<void> {
    this.stopped.abort()
    await this.browsers.close()
  }
}
