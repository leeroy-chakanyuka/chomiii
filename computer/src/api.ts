// Everything this computer says to the hosted half. It only ever calls out.
import { fetch } from './net.ts'

export interface Person { id: string; name: string; relation?: string; email?: string; phone?: string; notes?: string; flexible: boolean; trusted: boolean }
export interface Bot { id: string; name: string; job: string; model?: string; front: boolean }
export interface Job {
  id: string; origin: 'message' | 'routine' | 'teammate'; goal: string; depth: number; attempts: number; seenSeq: number
  bot: Bot; threadId: string
  history: { author: string; text: string; at: string }[]
  teammates: { id: string; name: string; job: string }[]
  memories: string[]; people: Person[]; skills: { name: string; useWhen: string }[]
}
export interface Decision { askId: string; status: string; answer?: string }
export interface Finished { runId: string; status: string; result?: string }
export interface Note { runId: string; seq: number; text: string }
export interface Call { id: string; method: string; params: Record<string, unknown> }
export interface PollReply { runs: Job[]; decisions: Decision[]; cancelled: string[]; finished: Finished[]; notes: Note[]; calls: Call[] }
export interface PollBody {
  bootId: string; version: string; active: { id: string; seenSeq: number }[]
  waitingAsks: string[]; waitingRuns: string[]; capacity: number; details: unknown
}
export interface AskBody {
  callId: string; batchId: string; kind: 'approval' | 'question' | 'spend' | 'takeover'; title: string; detail: string
  choices?: string[]; ruleKey?: string; canAlways: boolean
}

export interface Step { seq: number; tool: string; label: string; state: string }

/** Long texts are cut off somewhere, and that may be in the middle of an emoji. Half an emoji makes the whole message unreadable to others. */
export const json = (value: unknown): string => JSON.stringify(value, (_key, each: unknown) => typeof each === 'string' ? each.replace(/\p{Surrogate}/gu, '') : each)

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export class Api {
  readonly server: string
  token: string
  constructor(server: string, token = '') { this.server = server; this.token = token }

  /** Every call can be repeated safely, so a dropped connection is simply tried again. */
  async send<T>(path: string, body: unknown, options: { tries?: number; timeout?: number; signal?: AbortSignal } = {}): Promise<T> {
    const tries = options.tries ?? 8
    for (let attempt = 1; ; attempt++) {
      try {
        const limits = [AbortSignal.timeout(options.timeout ?? 60_000), ...(options.signal ? [options.signal] : [])]
        const response = await fetch(this.server + path, { method: 'POST', signal: AbortSignal.any(limits),
          headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` }, body: json(body) })
        const text = await response.text()
        if (response.ok) return (text ? JSON.parse(text) : undefined) as T
        let title = ''
        try { title = JSON.parse(text).title ?? '' } catch { /* A proxy page, not our API. */ }
        const error = new ApiError(response.status, title || `The server answered ${response.status}.`)
        if (response.status < 500 && response.status !== 429) throw error
        if (attempt >= tries) throw error
      } catch (error) {
        if (error instanceof ApiError && error.status < 500 && error.status !== 429) throw error
        if (options.signal?.aborted || attempt >= tries) throw error
      }
      // A free host can take about a minute to wake up.
      await new Promise(resolve => setTimeout(resolve, Math.min(500 * 2 ** attempt, 15_000)))
    }
  }

  /** The waiting question keeps one connection busy. This keeps a few more open for whatever comes next. */
  keepWarm(spare = 3): void {
    for (let line = 0; line < spare; line++) {
      void fetch(`${this.server}/api/health`, { signal: AbortSignal.timeout(10_000) }).then(response => response.text()).catch(() => {})
    }
  }

  poll(body: PollBody, signal?: AbortSignal) {
    return this.send<PollReply>('/api/computer/poll', body, { tries: 1, timeout: 90_000, ...(signal ? { signal } : {}) })
  }
  steps(run: string, steps: Step[]) { return this.send<void>(`/api/computer/runs/${run}/steps`, { steps }) }
  words(run: string, part: number, text: string) { return this.send<void>(`/api/computer/runs/${run}/words`, { part, text }, { tries: 1, timeout: 10_000 }) }
  say(run: string, key: string, text: string) { return this.send<void>(`/api/computer/runs/${run}/messages`, { key, text }) }
  ask(run: string, asks: AskBody[]) { return this.send<Decision[]>(`/api/computer/runs/${run}/asks`, { asks }) }
  child(run: string, body: { callId: string; botId: string; task: string }) { return this.send<{ runId: string }>(`/api/computer/runs/${run}/children`, body) }
  tool<T = unknown>(run: string, callId: string, name: string, args: unknown) { return this.send<T>(`/api/computer/runs/${run}/tools`, { callId, name, args }) }
  finish(run: string, body: { status: string; text: string; seenSeq: number; steps: Step[] }) { return this.send<void>(`/api/computer/runs/${run}/finish`, body, { tries: 30 }) }
  answer(call: string, body: { result?: unknown; error?: string }) { return this.send<void>(`/api/computer/calls/${call}`, body, { tries: 2 }) }
}
