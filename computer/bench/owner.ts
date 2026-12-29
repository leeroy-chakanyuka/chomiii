// The owner's web page, without the page: sends messages, taps yes, watches for changes.
export interface Ask { id: string; kind: string; title: string; detail: string; status: string; choices: string[]; runId: string }
interface Thread { messages: { id: string; author: string; runId: string | null; text: string }[]; runs: { id: string; status: string; steps: { tool: string; label: string; state: string }[] }[]; asks: Ask[] }
export interface State { revision: number; computer: { online: boolean }; bots: { id: string; front: boolean }[]; threads: { id: string; title: string; botId: string; activity: string | null }[]; asks: Ask[] }

const OVER = ['done', 'failed', 'cancelled']

export class Owner {
  state?: State
  thread?: Thread
  /** The chat being watched. The first message starts it. */
  threadId = ''
  /** When the page last had something new to show. */
  seenAt = 0
  /** When the first words of the newest answer were on the page. */
  firstWordAt = 0
  /** The same, or its first step if that came sooner. */
  firstSignAt = 0
  private page?: AbortController
  private cookie = ''
  private readonly watchers = new Set<() => void>()
  private readonly server: string
  private readonly origin: string

  constructor(server: string, origin: string) { this.server = server; this.origin = origin }

  async call<T>(route: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(`${this.server}/api${route}`, { method, headers: { origin: this.origin, cookie: this.cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
    const fresh = response.headers.getSetCookie().map(item => item.split(';')[0]!)
    if (fresh.length) this.cookie = fresh.join('; ')
    const text = await response.text()
    if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${text.slice(0, 200)}`)
    return (text ? JSON.parse(text) : undefined) as T
  }

  async begin(): Promise<void> {
    await this.call('/account')
    this.state = await this.call<State>('/team/begin', 'POST', {})
    void this.listen(this.page = new AbortController())
  }

  /** Leaves the chat for a new one, or opens the one just started. */
  private turn(threadId: string): void {
    this.page?.abort()
    this.threadId = threadId
    this.thread = undefined
    void this.listen(this.page = new AbortController())
  }
  fresh(): void { this.turn('') }

  private async listen(page: AbortController): Promise<void> {
    const response = await fetch(`${this.server}/api/team/live${this.threadId ? `?thread=${this.threadId}` : ''}`, { headers: { cookie: this.cookie }, signal: page.signal }).catch(error => { if (!page.signal.aborted) throw error })
    if (!response) return
    const decoder = new TextDecoder()
    let rest = ''
    try { for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      const events = (rest + decoder.decode(chunk, { stream: true })).split('\n\n')
      rest = events.pop()!
      for (const event of events) {
        const [, name] = /^event:(.*)$/m.exec(event) ?? [], [, data] = /^data:(.*)$/m.exec(event) ?? []
        if (name === 'words') this.firstSignAt ||= this.firstWordAt ||= performance.now()
        if (name === 'view') { const { state, thread } = JSON.parse(data!); this.show(state, thread) }
      }
    } } catch (error) { if (!page.signal.aborted) throw error }
  }

  private show(state: State, thread?: Thread): void {
    this.state = state
    this.thread = thread
    this.seenAt = performance.now()
    if (thread && thread.runs.length > this.sent && thread.runs.at(-1)!.steps.length) this.firstSignAt ||= this.seenAt
    for (const look of [...this.watchers]) look()
  }

  until(ready: () => boolean, seconds = 60): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.watchers.delete(look); reject(new Error('Waited too long.')) }, seconds * 1000)
      const look = () => { if (ready()) { clearTimeout(timer); this.watchers.delete(look); resolve() } }
      this.watchers.add(look)
      look()
    })
  }

  watch(look: () => void): void { this.watchers.add(look) }
  close(): void { this.page?.abort() }

  private sent = 0
  async say(text: string): Promise<void> {
    // A message to a job that is still going joins that job.
    this.sent = this.thread?.runs.filter(run => OVER.includes(run.status)).length ?? 0
    this.firstWordAt = this.firstSignAt = 0
    if (this.threadId) return this.call(`/team/threads/${this.threadId}/messages`, 'POST', { text, key: crypto.randomUUID() })
    const id = crypto.randomUUID()
    await this.call('/team/threads', 'POST', { id, text })
    this.turn(id)
  }
  /** What the page does when somebody starts typing. */
  wake() { return this.call('/team/computer/ask', 'POST', { method: 'warm', params: {} }) }
  pair(code: string) { return this.call('/team/computer/pair', 'POST', { code }) }
  asks(): Ask[] { return (this.thread?.asks ?? []).filter(ask => ask.status === 'pending') }
  /** The newest job is over and its answer is on the page. */
  quiet(): boolean { return !!this.thread && this.thread.runs.length > this.sent && this.thread.runs.every(run => OVER.includes(run.status)) }
  decide(ids: string[], decision: string, answer?: string) { return this.call('/team/asks', 'POST', { askIds: ids, decision, answer }) }
  async yes(): Promise<void> { await this.decide(this.asks().map(ask => ask.id), 'once') }
}
