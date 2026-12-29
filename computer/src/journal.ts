// A diary of one job, written as it happens. After a crash or a restart the job
// carries on from here, and nothing that left the building is done twice.
import { appendFileSync, closeSync, existsSync, fsyncSync, openSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { Message } from './model.ts'
import type { Deal } from './tools.ts'

export type Entry =
  | { t: 'start'; seq: number; messages: Message[] }
  | { t: 'assistant'; message: Message; read: number }
  | { t: 'begin'; id: string }
  | { t: 'result'; id: string; content: string; outside?: boolean }
  | { t: 'note'; seq: number; text: string }
  | { t: 'deals'; deals: Deal[] }
  | { t: 'final'; status: 'done' | 'failed'; text: string }

export class Journal {
  readonly entries: Entry[] = []
  private readonly file: string

  constructor(folder: string, runId: string) {
    this.file = path.join(folder, `${runId}.jsonl`)
    if (!existsSync(this.file)) return
    for (const line of readFileSync(this.file, 'utf8').split('\n')) {
      // A power cut can leave half a line. That entry never counted, so it is skipped.
      try { if (line) this.entries.push(JSON.parse(line) as Entry) } catch { /* Half a line. */ }
    }
  }

  write(entry: Entry): void {
    this.entries.push(entry)
    // A cut-off last line gets its own newline, so it cannot swallow this entry.
    appendFileSync(this.file, `\n${JSON.stringify(entry)}`, { mode: 0o600 })
    if (entry.t !== 'begin') return
    // This one must be on disk before the outside world sees anything.
    const handle = openSync(this.file, 'r+') // Windows needs a writable handle to flush.
    try { fsyncSync(handle) } finally { closeSync(handle) }
  }

  find<T extends Entry['t']>(type: T): Extract<Entry, { t: T }>[] {
    return this.entries.filter((entry): entry is Extract<Entry, { t: T }> => entry.t === type)
  }

  /** The newest message from the owner this job already knows about. */
  seen(first: number): number { return Math.max(this.find('start')[0]?.seq ?? first, ...this.find('note').map(entry => entry.seq)) }
  remove(): void { rmSync(this.file, { force: true }) }
}
