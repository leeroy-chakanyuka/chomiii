// One small client for any model that speaks the "chat completions" format,
// which is nearly all of them, hosted or local.
import { json } from './api.ts'
import { env, type ModelSettings } from './config.ts'
import { fetch, type Response } from './net.ts'
import type { Hit } from './search.ts'

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
  [extra: string]: unknown
}
export interface ToolSpec { type: 'function'; function: { name: string; description: string; parameters: object } }

/**
 * `quick` is for answers that need no deep thought. `thought` is where the provider keeps what a model thought: each of its
 * own messages has to come back with one, even an empty one. `search` is the provider's own web search, on the same key.
 */
interface Preset { name: string; baseUrl: string; keyUrl: string; options?: object; quick?: object; thought?: string; search?: string }
/** Base addresses only. The model names come live from each provider's own list. */
export const PRESETS: Record<string, Preset> = {
  gemini: { name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey' },
  openai: { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic Claude', baseUrl: 'https://api.anthropic.com/v1', keyUrl: 'https://console.anthropic.com/settings/keys' },
  xai: { name: 'xAI Grok', baseUrl: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai' },
  openrouter: { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys' },
  groq: { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
  deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', 
    options: { thinking: { type: 'enabled' } }, quick: { thinking: { type: 'disabled' } }, thought: 'reasoning_content', search: 'https://api.deepseek.com/v1/tools/search' },
  ollama: { name: 'Ollama (on this computer, free)', baseUrl: 'http://127.0.0.1:11434/v1', keyUrl: '' },
}

/** A problem worth showing to the owner in these exact words. */
export class Friendly extends Error {}

const TRANSIENT = new Set([408, 409, 429, 500, 502, 503, 504, 529])
const SILENCE = 120_000
/** Providers need these back word for word to continue a chain of tool calls. */
const KEEP = ['reasoning_content', 'reasoning_details', 'reasoning', 'extra_content', 'thinking_blocks']
/** A tool call that the model wrote out as words in place of making it. Nothing was done, and it is no answer for the owner. */
const SPILLED = /^\s*<[^<>\n]{0,20}(?:tool_calls?|function_calls?|invoke)\b[^<>\n]{0,60}>|<[｜|]+\s*DSML\s*[｜|]+/i

export class Model {
  private readonly settings: ModelSettings
  private readonly backup: Model | undefined
  private readonly pause: (ms: number) => Promise<void>
  private readonly preset: Preset | undefined

  constructor(settings: ModelSettings, backup?: Model, pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))) {
    this.settings = settings
    this.backup = backup
    this.pause = pause
    this.preset = Object.values(PRESETS).find(preset => preset.baseUrl.split('/')[2] === settings.baseUrl.split('/')[2])
  }

  private headers(): Record<string, string> {
    return { 'content-type': 'application/json',
      ...(this.settings.apiKey ? { authorization: `Bearer ${this.settings.apiKey}` } : {}) }
  }

  /** The model's next message. `speak` hears the words so far, each time there are more. `quick` skips the long thinking. The backup steps in when this model cannot answer. */
  async next(messages: Message[], tools: ToolSpec[], signal: AbortSignal, model = this.settings.model, speak?: (words: string) => void, quick = false): Promise<Message> {
    try {
      return await this.answer(messages, tools, signal, model, speak, quick)
    } catch (error) {
      if (!this.backup || !(error instanceof Friendly)) throw error
      // One provider's private notes mean nothing to another, and some refuse them.
      return this.backup.next(messages.map(message => Object.fromEntries(Object.entries(message).filter(([key]) => !KEEP.includes(key))) as unknown as Message), tools, signal, undefined, speak, quick)
    }
  }

  /** Whether the provider has a search of its own, on the same key. */
  get searches(): boolean { return !!this.preset?.search || !!this.backup?.searches }

  /** Searches the web with the provider's own search. Null when it has none. */
  async search(words: string, signal: AbortSignal): Promise<Hit[] | null> {
    if (!this.preset?.search) return this.backup?.search(words, signal) ?? null
    const response = await fetch(this.preset.search, { method: 'POST', headers: this.headers(), body: JSON.stringify({ query: words.slice(0, 1_000), count: 8 }), signal })
    if (!response.ok) return null
    const { results = [] } = await response.json() as { results?: { title: string; url: string; summary?: string; snippet?: string; date?: string | null }[] }
    return results.map(({ title, url, summary, snippet, date }) => ({ title, address: untracked(url), about: `${date ? `(${date.slice(0, 10)}) ` : ''}${(summary || snippet || '').replace(/\s+/g, ' ').slice(0, 450)}` }))
  }

  private async answer(messages: Message[], tools: ToolSpec[], signal: AbortSignal, model: string, speak?: (words: string) => void, quick = false): Promise<Message> {
    const options = { ...(env.modelOptions ?? this.preset?.options), ...(quick ? this.preset?.quick : {}) }
    const thought = this.preset?.thought
    const told = thought ? messages.map(message => message.role === 'assistant' ? { [thought]: '', ...message } : message) : messages
    const body = json({ model, messages: told, ...(tools.length ? { tools, tool_choice: 'auto' } : {}), stream: true, ...options })
    for (let attempt = 0; ; attempt++) {
      let response: Response
      const quiet = new AbortController()
      // A model may think for minutes, but a line with nothing on it for this long is dead.
      let timer = setTimeout(() => quiet.abort(), SILENCE)
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), SILENCE) }
      try {
        response = await fetch(`${this.settings.baseUrl}/chat/completions`, { method: 'POST', headers: this.headers(), body, signal: AbortSignal.any([signal, quiet.signal]) })
        if (response.ok) {
          const message = await read(response, alive, speak)
          const spilled = !message.tool_calls?.length && SPILLED.test(message.content ?? '')
          if (!spilled && (message.content || message.tool_calls?.length)) return message
          if (attempt >= 2) throw new Friendly(spilled ? 'Your model wrote its next step out as text three times, in place of doing it. Try again, or pick another model in Settings.' : 'Your model sent back an empty answer three times. Try again, or pick another model in Settings.')
          await this.pause(500)
          continue
        }
      } catch (error) {
        if (signal.aborted || error instanceof Friendly) throw error
        if (attempt >= 4) throw new Friendly('I could not reach your model. Check the internet connection, or that the model app is running.')
        await this.pause(500 * 2 ** attempt)
        continue
      } finally { clearTimeout(timer) }
      const detail = await problem(response)
      const spent = /insufficient|exceeded your current quota|billing|credit balance/i.test(detail)
      if (!TRANSIENT.has(response.status) || spent || attempt >= 5) throw new Friendly(explain(response.status, detail, spent))
      const wait = Number(response.headers.get('retry-after')) * 1000
      await this.pause(Math.min(wait > 0 ? wait : 1000 * 2 ** attempt, 60_000))
    }
  }

  /** Opens the line to the model ahead of time. */
  async warm(): Promise<void> {
    await fetch(`${this.settings.baseUrl}/models`, { headers: this.headers(), signal: AbortSignal.timeout(10_000) }).then(response => response.text()).catch(() => {})
  }

  async list(): Promise<string[]> {
    const response = await fetch(`${this.settings.baseUrl}/models`, { headers: { ...this.headers(),
      // Anthropic's list endpoint reads its own headers rather than the shared one.
      ...(this.settings.baseUrl.includes('api.anthropic.com')
        ? { 'x-api-key': this.settings.apiKey, 'anthropic-version': '2023-06-01' } : {}) },
      signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Friendly('Could not reach that provider.') })
    if (!response.ok) throw new Friendly(explain(response.status, await problem(response), false))
    const reply = await response.json() as { data?: { id: string }[] }
    return (reply.data ?? []).map(item => item.id.replace(/^models\//, ''))
      .filter(id => !/embed|whisper|tts|dall-e|image|moderation|audio|realtime|transcri|imagen|veo|guard|sora/i.test(id)).sort()
  }
}

interface Piece { choices?: { delta?: Partial<Message> & { tool_calls?: (Partial<ToolCall> & { index?: number })[] }; message?: Message }[]; error?: { message?: string } }

/** Puts a message together from the pieces it arrives in. */
async function read(response: Response, alive: () => void, speak?: (words: string) => void): Promise<Message> {
  // Some local model servers ignore the wish for pieces and send it whole.
  if (!response.headers.get('content-type')?.includes('event-stream')) {
    const whole = await response.json() as Piece
    const message = whole.choices?.[0]?.message
    if (message?.content && !SPILLED.test(message.content)) speak?.(message.content)
    return clean(message ?? { role: 'assistant', content: null })
  }
  const message: Message = { role: 'assistant', content: null }
  const calls: ToolCall[] = []
  const take = (line: string) => {
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') return
    const piece = JSON.parse(data) as Piece
    if (piece.error) throw new Error(piece.error.message ?? 'The model stopped in the middle.')
    const delta = piece.choices?.[0]?.delta
    if (!delta) return
    if (delta.content) { message.content = (message.content ?? '') + delta.content; if (!SPILLED.test(message.content)) speak?.(message.content) }
    for (const key of KEEP) if (delta[key]) message[key] = joined(message[key], delta[key])
    for (const part of delta.tool_calls ?? []) {
      // Most providers number the calls. Some send each one whole and number them all zero.
      let at = part.index ?? calls.length
      if (calls[at]?.id && part.id && part.id !== calls[at].id) at = calls.length
      const call = calls[at] ??= { id: '', type: 'function', function: { name: '', arguments: '' } }
      const { index: _index, id, function: named, type: _type, ...extra } = part
      if (id) call.id = id
      if (named?.name) call.function.name = named.name
      if (named?.arguments) call.function.arguments += named.arguments
      Object.assign(call, extra)
    }
  }
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of response.body!) {
    alive()
    const lines = (rest + decoder.decode(chunk as Uint8Array, { stream: true })).split(/\r?\n/)
    rest = lines.pop()!
    lines.forEach(take)
  }
  take(rest)
  return clean({ ...message, tool_calls: calls.filter(Boolean) })
}

function joined(before: unknown, more: unknown): unknown {
  if (typeof before === 'string' && typeof more === 'string') return before + more
  if (Array.isArray(before) && Array.isArray(more)) return [...before, ...more]
  return more
}

function clean(message: Message): Message {
  const kept: Message = { role: 'assistant', content: message.content ?? null }
  if (message.tool_calls?.length) {
    kept.tool_calls = message.tool_calls.map((call, index) => ({ ...call, type: 'function',
      id: call.id || `call_${Date.now()}_${index}` }))
  }
  for (const key of KEEP) if (message[key]) kept[key] = message[key]
  return kept
}

async function problem(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(text)
    const error = (Array.isArray(parsed) ? parsed[0] : parsed)?.error
    return String(error?.message ?? error ?? '').slice(0, 300)
  } catch { return '' }
}

function explain(status: number, detail: string, spent: boolean): string {
  const said = detail ? ` It said: "${detail.replace(/(sk|key|AIza|xai|gsk)[-_A-Za-z0-9*]{6,}/g, '[key]')}"` : ''
  if (spent) return `Your model account has no credit or free allowance left.${said}`
  if (status === 401 || status === 403) return `Your model key was refused. Check it in Settings.${said}`
  if (status === 404) return `That model name was not found. Pick another in Settings.${said}`
  if (status === 429) return `Your model is limiting how often it can be asked. Wait a bit and try again.${said}`
  return `Your model could not answer (error ${status}).${said}`
}

/** An address without the parts that only say where somebody came from. */
export function untracked(address: string): string {
  try {
    const url = new URL(address)
    for (const name of [...url.searchParams.keys()]) if (/^(utm_|__cf|gclid|fbclid|srsltid|p[fd]_rd|ref_?$|otracker|content-id)/i.test(name)) url.searchParams.delete(name)
    if (/^#\d+$/.test(url.hash)) url.hash = ''
    return url.href.replace(/\/ref=[^/?]*(?=$|\?)/, '')
  } catch { return address }
}
