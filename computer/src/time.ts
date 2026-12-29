/** Local wall-clock time in a zone, as an instant. */
export function toUtc(local: string, zone: string): string {
  const guess = Date.parse(`${local}Z`)
  const shown = (at: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at).map(part => [part.type, part.value]))
    return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`)
  }
  const first = guess - (shown(guess) - guess)
  return new Date(first - (shown(first) - guess)).toISOString()
}

export class Late extends Error { constructor() { super('That took too long.') } }

export const after = (ms: number) => AbortSignal.timeout(Math.max(1, Math.ceil(ms)))

/** Waits for the work, but not for ever. What comes in late is thrown away. */
export function within<T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(() => reject(new Late())), Math.max(ms, 1))
    const stop = () => done(() => reject(signal!.reason))
    const done = (end: () => void) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); end() }
    if (signal?.aborted) return stop()
    signal?.addEventListener('abort', stop)
    work.then(value => done(() => resolve(value)), error => done(() => reject(error)))
  })
}
