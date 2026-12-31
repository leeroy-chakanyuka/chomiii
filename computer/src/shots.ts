// Pictures of what a job saw, for the owner's chat. They stay on this computer and are deleted after a few days.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** How long a picture is kept. */
export const KEEP = 3 * 24 * 60 * 60_000
/** How often the old ones are looked for. */
const EVERY = 60 * 60_000
/** A job's name comes from the server. Only a name of this shape becomes part of a path here. */
const JOB = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PICTURE = /^(\d{1,9})\.jpg$/

export class Shots {
  private readonly root: string
  private readonly now: () => number
  private looked = 0

  constructor(root: string, now: () => number = Date.now) { this.root = root; this.now = now }

  private file(job: string, step: number): string | undefined {
    return JOB.test(job) && Number.isSafeInteger(step) && step >= 0 ? path.join(this.root, job, `${step}.jpg`) : undefined
  }

  save(job: string, step: number, picture: Uint8Array): void {
    const file = this.file(job, step)
    if (!file) return
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, picture, { mode: 0o600 })
  }

  /** The steps of a job that have a picture, oldest first. */
  list(job: string): number[] {
    if (!JOB.test(job)) return []
    try {
      return readdirSync(path.join(this.root, job)).flatMap(name => { const found = PICTURE.exec(name); return found ? [Number(found[1])] : [] }).sort((a, b) => a - b)
    } catch { return [] }
  }

  read(job: string, step: number): string | undefined {
    const file = this.file(job, step)
    if (!file) return undefined
    try { return readFileSync(file).toString('base64') } catch { return undefined }
  }

  /** Deletes the pictures of every job that got its last one more than a few days ago. Asked every minute, it looks once an hour. */
  tidy(): void {
    if (this.now() - this.looked < EVERY) return
    this.looked = this.now()
    let jobs: string[]
    try { jobs = readdirSync(this.root) } catch { return }
    for (const job of jobs) {
      if (!JOB.test(job)) continue
      const folder = path.join(this.root, job)
      // A folder is as old as the last picture put in it.
      try { if (this.now() - statSync(folder).mtimeMs > KEEP) rmSync(folder, { recursive: true, force: true }) } catch { /* It is tried again in an hour. */ }
    }
  }
}
