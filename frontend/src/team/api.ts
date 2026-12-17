import { healthUrl } from '../health'

export interface Bot { id: string; name: string; job: string; colour: string; model: string | null; front: boolean }
export interface Thread {
  id: string; title: string; botId: string
  last: { author: 'user' | 'bot' | 'system'; text: string; at: string } | null; activity: 'queued' | 'running' | 'waiting' | null
}
export interface Ask {
  id: string; runId: string; botId: string; threadId: string; batchId: string
  kind: 'approval' | 'question' | 'spend' | 'takeover'; title: string; detail: string; choices: string[]
  canAlways: boolean; status: 'pending' | 'once' | 'always' | 'denied' | 'answered' | 'closed'; answer: string | null; createdAt: string
}
export interface Computer {
  paired: boolean; name: string | null; online: boolean; version: string | null
  details: { model?: string; google?: boolean; timezone?: string } | null
}
export interface TeamState { revision: number; bots: Bot[]; threads: Thread[]; more: boolean; asks: Ask[]; computer: Computer }
export interface TeamMessage { id: string; seq: number; author: 'user' | 'bot' | 'system'; botId: string | null; runId: string | null; text: string; at: string }
export interface Step { seq: number; tool: string; label: string; state: 'running' | 'waiting' | 'done' | 'failed' | 'refused' }
export interface JobRun { id: string; botId: string; origin: string; status: string; goal: string; createdAt: string; steps: Step[] }
export interface ThreadDetail { thread: Thread; messages: TeamMessage[]; runs: JobRun[]; asks: Ask[]; more: boolean }
/** What a teammate is saying right now, before it is finished. */
export interface Words { runId: string; part: number; text: string }
/** Something the owner said "always" to, as a plain sentence. */
export interface Rule { id: string; label: string }
export interface Me { required: boolean; signups: 'open' | 'code' | 'closed'; email: string | null }

export class TeamError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** A free host can take a minute to wake up. After this long a message counts as not sent. */
const PATIENCE = 75_000
const root = () => healthUrl().replace(/\/health$/, '')

async function send<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response
  let text: string
  try {
    response = await fetch(root() + path, { method, credentials: 'same-origin', signal,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    text = await response.text()
  } catch {
    throw new TeamError(0, 'No connection to chomiii. A free host can take a minute to wake up.')
  }
  let reply: unknown
  try { reply = text ? JSON.parse(text) : undefined } catch { throw new TeamError(response.status, 'chomiii is not answering properly yet. Try again in a minute.') }
  if (!response.ok) throw new TeamError(response.status, (reply as { title?: string } | undefined)?.title ?? 'That did not work.')
  return reply as T
}

export const team = {
  me: () => send<Me>('GET', '/account'),
  signUp: (email: string, password: string, code: string) => send<void>('POST', '/account', { email, password, code }),
  signIn: (email: string, password: string) => send<void>('POST', '/account/login', { email, password }),
  signOut: () => send<void>('POST', '/account/logout'),
  deleteEverything: () => send<void>('DELETE', '/account'),

  begin: () => send<TeamState>('POST', '/team/begin'),
  state: () => send<TeamState>('GET', '/team/state'),
  live: (thread: string | null) => new EventSource(`${root()}/team/live${thread ? `?thread=${thread}` : ''}`),
  thread: (id: string, before?: number) => send<ThreadDetail>('GET', `/team/threads/${id}${before ? `?before=${before}` : ''}`),
  older: (before: string) => send<{ threads: Thread[]; more: boolean }>('GET', `/team/threads?before=${encodeURIComponent(before)}`),
  start: (id: string, text: string, botId?: string) => send<{ id: string }>('POST', '/team/threads', { id, botId, text }, AbortSignal.timeout(PATIENCE)),
  say: (id: string, text: string, key: string) => send<TeamMessage>('POST', `/team/threads/${id}/messages`, { text, key }, AbortSignal.timeout(PATIENCE)),
  rename: (id: string, title: string) => send<void>('PUT', `/team/threads/${id}`, { title }),
  remove: (id: string) => send<void>('DELETE', `/team/threads/${id}`),
  decide: (askIds: string[], decision: string, answer?: string) => send<void>('POST', '/team/asks', { askIds, decision, answer }),
  stop: (runId: string) => send<void>('POST', `/team/runs/${runId}/cancel`),
  saveBot: (id: string | null, bot: { name: string; job: string; colour: string; model: string }) =>
    send<{ id: string } | undefined>(id ? 'PUT' : 'POST', `/team/bots${id ? `/${id}` : ''}`, bot),
  removeBot: (id: string) => send<void>('DELETE', `/team/bots/${id}`),

  rules: () => send<Rule[]>('GET', '/team/rules'),
  removeRule: (id: string) => send<void>('DELETE', `/team/rules/${id}`),

  pair: (code: string) => send<{ name: string }>('POST', '/team/computer/pair', { code }),
  unpair: () => send<void>('DELETE', '/team/computer'),
  ask: <T,>(method: string, params: object = {}) => send<T>('POST', '/team/computer/ask', { method, params }),
}
