// Where the computer keeps its own things. Everything here stays on this machine.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import path from 'node:path'

export interface ModelSettings { provider: string; baseUrl: string; apiKey: string; model: string }
export interface GoogleSettings { clientId: string; clientSecret: string; refreshToken: string; email: string }
export interface Settings { server?: string; token?: string; model?: ModelSettings; google?: GoogleSettings }

export const env = {
  /** `npm start -- https://your-chomiii` wins, then the environment, then the address used last time. */
  server: [process.argv[2], process.env.CHOMIII_SERVER].find(address => /^https?:\/\//.test(address ?? ''))?.replace(/\/+$/, '') ?? '',
  /** The address people open in a browser, for the pairing link. */
  app: process.env.CHOMIII_APP_URL?.replace(/\/+$/, '') ?? '',
  name: (process.env.CHOMIII_COMPUTER_NAME ?? hostname()).slice(0, 80) || 'My computer',
  data: process.env.CHOMIII_COMPUTER_DATA ?? path.join(process.env.LOCALAPPDATA ?? homedir(),
    process.env.LOCALAPPDATA ? 'chomiii/computer' : '.chomiii/computer'),
  jobs: Math.min(Math.max(Number(process.env.CHOMIII_JOBS ?? 3) || 3, 1), 8),
  showBrowser: process.env.CHOMIII_SHOW_BROWSER === '1',
  browserPath: process.env.CHOMIII_BROWSER_PATH,
  /** Extra fields for every model request, as JSON, such as {"reasoning_effort":"low"}. */
  modelOptions: process.env.CHOMIII_MODEL_OPTIONS ? JSON.parse(process.env.CHOMIII_MODEL_OPTIONS) as object : undefined,
  /** A quicker or cheaper model for the helpers, from the same provider. Left empty, they use the bot's own. */
  helperModel: process.env.CHOMIII_HELPER_MODEL ?? '',
  /** How long a job that only looks things up may take before it answers with what it has, in seconds. */
  lookSeconds: Number(process.env.CHOMIII_LOOK_SECONDS) || 45,
  /** How long any job may go on without a word from the owner, in seconds. */
  workSeconds: (Number(process.env.CHOMIII_WORK_MINUTES) || 8) * 60,
  /** How long a site may stay silent before we go on without it, in seconds. */
  pageSeconds: 8,
  /** Where to search when the model's own provider has no search. */
  searchEngines: ['https://html.duckduckgo.com/html/?q={words}', 'https://www.bing.com/search?q={words}'],
  shell: process.env.CHOMIII_SHELL === '1',
  privateNetwork: process.env.CHOMIII_ALLOW_PRIVATE_NETWORK === '1',
  timezone: process.env.CHOMIII_TIMEZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  now: () => new Date(),
  googleApi: process.env.CHOMIII_GOOGLE_API ?? 'https://www.googleapis.com',
  gmailApi: process.env.CHOMIII_GMAIL_API ?? process.env.CHOMIII_GOOGLE_API ?? 'https://gmail.googleapis.com',
  googleToken: process.env.CHOMIII_GOOGLE_TOKEN ?? 'https://oauth2.googleapis.com/token',
  whatsappWeb: process.env.CHOMIII_WHATSAPP_WEB ?? 'https://web.whatsapp.com',
}
export type Env = typeof env

export class Store {
  readonly root: string
  private current: Settings

  constructor(root: string) {
    this.root = root
    mkdirSync(root, { recursive: true, mode: 0o700 })
    try {
      this.current = JSON.parse(readFileSync(this.file, 'utf8')) as Settings
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new Error(`The settings file cannot be read: ${this.file}`)
      }
      this.current = {}
    }
    for (const kind of ['browser', 'files']) this.adopt(kind)
  }

  /** Each bot used to have its own browser and files. The ones used last become everybody's, so nobody has to sign in again. */
  private adopt(kind: string): void {
    const old = path.join(this.root, 'bots'), here = path.join(this.root, kind)
    if (existsSync(here) || !existsSync(old)) return
    const [last] = readdirSync(old).map(bot => path.join(old, bot, kind)).filter(folder => existsSync(folder)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    if (last) renameSync(last, here)
  }

  private get file() { return path.join(this.root, 'settings.json') }

  get settings(): Readonly<Settings> { return this.current }

  save(change: { [key in keyof Settings]?: Settings[key] | undefined }): void {
    this.current = { ...this.current, ...change } as Settings
    const next = `${this.file}.new`
    writeFileSync(next, JSON.stringify(this.current, null, 2), { mode: 0o600 })
    renameSync(next, this.file)
  }

  folder(...parts: string[]): string {
    const folder = path.join(this.root, ...parts)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    return folder
  }
}

/**
 * Settings from the environment win, so a container can run without the setup page.
 * CHOMIII_BACKUP_MODEL and its _URL and _KEY name a second model for when the first one cannot answer.
 */
export function modelFromEnv(source = process.env, name = 'CHOMIII_MODEL'): ModelSettings | undefined {
  const model = source[name]
  const baseUrl = source[`${name}_URL`]
  if (!model || !baseUrl) return undefined
  return { provider: 'custom', baseUrl: baseUrl.replace(/\/+$/, ''), apiKey: source[`${name}_KEY`] ?? '', model }
}
