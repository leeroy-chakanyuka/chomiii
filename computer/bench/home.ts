// A whole chomiii for measuring: a pretend world, a computer, an owner, and as
// much internet between them and the hosted half as you ask for.
import { mkdtempSync } from 'node:fs'
import { connect, createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { startWorld } from '../demo/world.ts'
import { Api } from '../src/api.ts'
import { env, Store, type ModelSettings } from '../src/config.ts'
import { Computer } from '../src/loop.ts'
import { Owner } from './owner.ts'

export const option = (name: string, fallback: number) => Number(process.argv.find(arg => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback)
export const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!
export const ZONE = 'Africa/Johannesburg'

/** A stretch of internet: everything that goes through arrives half a round trip later. */
async function farAway(server: URL, delay: number): Promise<number> {
  const later = (from: Socket, to: Socket) => {
    from.on('data', chunk => setTimeout(() => { if (!to.destroyed) to.write(chunk) }, delay / 2))
    from.on('close', () => setTimeout(() => to.destroy(), delay / 2))
    from.on('error', () => to.destroy())
  }
  const line = createServer(near => {
    const far = connect({ port: Number(server.port || 80), host: server.hostname, noDelay: true })
    near.setNoDelay(true)
    later(near, far)
    later(far, near)
  })
  await new Promise<void>(resolve => line.listen(0, '127.0.0.1', resolve))
  return (line.address() as { port: number }).port
}

/** The pretend world is all there is. Without this, a chat that looks further ends up in real shops. */
export function onlyPretend(): void {
  const launch = chromium.launchPersistentContext.bind(chromium)
  chromium.launchPersistentContext = (folder, options) => launch(folder, { ...options,
    args: [...options?.args ?? [], '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE *.localhost , EXCLUDE 127.0.0.1'] })
}

export async function openHome(model?: ModelSettings) {
  const server = new URL(process.argv.find(arg => /^https?:/.test(arg)) ?? 'http://127.0.0.1:8080')
  const delay = option('delay', 0)
  const near = `http://127.0.0.1:${await farAway(server, delay)}`
  onlyPretend()
  const world = await startWorld(ZONE)
  process.env.CHOMIII_DEMO_SHOP = new URL(world.shop).host
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'chomiii-bench-')))
  store.save({ google: { clientId: 'x', clientSecret: 'x', refreshToken: 'x', email: 'you@example.com' },
    model: model ?? { provider: 'custom', baseUrl: `${world.url}/v1`, apiKey: '', model: 'pretend-model' } })
  Object.assign(env, { timezone: ZONE, privateNetwork: true, googleApi: world.url, gmailApi: world.url, googleToken: `${world.url}/token`, whatsappWeb: world.chat })

  const owner = new Owner(near, server.origin)
  const api = new Api(near)
  const { secret, code } = await api.send<{ secret: string; code: string }>('/api/computer/pair', { name: 'Bench' })
  await owner.begin()
  await owner.pair(code)
  api.token = (await api.send<{ token: string }>('/api/computer/pair/claim', { secret })).token
  const computer = new Computer({ api, store, env, mcp: [], log: () => {} })
  void computer.work()
  await owner.until(() => owner.state?.computer.online === true)
  return { world, owner, delay, close: () => computer.close() }
}
