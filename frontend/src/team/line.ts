import { team, TeamError, type TeamState, type ThreadDetail, type Words } from './api'

export interface Hear {
  state: (state: TeamState) => void
  /** Everything about the chat being read. Null when that chat does not exist any more. */
  view: (state: TeamState, chat: string | null, detail: ThreadDetail | null) => void
  words: (words: Words) => void
  error: (message: string) => void
  signedOut: () => void
}

/** The one open line to the server. It moves along when another chat is opened, and comes back by itself. */
export class Line {
  private readonly hear: Hear
  private source: EventSource | null = null
  private chat: string | null | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private begun = false
  private opening = false
  private over = false

  constructor(hear: Hear) {
    this.hear = hear
    document.addEventListener('visibilitychange', this.turned)
  }

  watch(chat: string | null): void {
    if (this.chat === chat) return
    this.chat = chat
    this.close()
    void this.open()
  }

  stop(): void {
    this.over = true
    this.close()
    document.removeEventListener('visibilitychange', this.turned)
  }

  /** A hidden tab stays quiet, unless the owner asked to be told when chomiii needs them. */
  private wanted = () => !this.over && (!document.hidden || (typeof Notification !== 'undefined' && Notification.permission === 'granted'))
  private turned = () => { if (this.wanted()) void this.open(); else this.close() }

  private close(): void {
    clearTimeout(this.timer)
    this.source?.close()
    this.source = null
  }

  private async open(): Promise<void> {
    if (this.source || this.opening || !this.wanted()) return
    clearTimeout(this.timer)
    if (!this.begun) {
      this.opening = true
      try {
        const first = await team.begin()
        this.begun = true
        if (!this.over) this.hear.state(first)
      } catch (failed) { return this.lost(failed) } finally { this.opening = false }
      if (!this.wanted()) return
    }
    const chat = this.chat ?? null
    const source = team.live(chat)
    this.source = source
    source.addEventListener('view', event => {
      if (source !== this.source) return
      this.failures = 0
      const { state, thread } = JSON.parse((event as MessageEvent<string>).data) as { state: TeamState; thread: ThreadDetail | null }
      this.hear.view(state, chat, thread)
    })
    source.addEventListener('words', event => {
      if (source === this.source) this.hear.words(JSON.parse((event as MessageEvent<string>).data) as Words)
    })
    source.onerror = () => { if (source === this.source) { this.close(); void this.lost() } }
  }

  /** A line does not say why it broke, so ask in the ordinary way. */
  private async lost(failed?: unknown): Promise<void> {
    if (!this.wanted()) return
    this.failures++
    if (!failed) {
      try {
        const next = await team.state()
        if (!this.over) this.hear.state(next)
      } catch (reason) { failed = reason }
    }
    if (this.over) return
    if (failed instanceof TeamError && failed.status === 401) { this.hear.signedOut(); return }
    if (failed && this.failures > 1) this.hear.error(failed instanceof Error ? failed.message : 'Something went wrong.')
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.open(), Math.min(250 * 2 ** this.failures, 15_000))
  }
}
