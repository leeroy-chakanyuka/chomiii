// chomiii's computer. Start it with: npm start -- https://your-chomiii.example
import { Api, ApiError } from './api.ts'
import { env, Store } from './config.ts'
import { Computer, VERSION } from './loop.ts'
import { connectMcp } from './mcp.ts'
import { createServer, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

const log = (line: string) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${line}`)

async function pair(api: Api, store: Store): Promise<void> {
  // Only the local launcher can offer in-browser renewal. Never send the claim secret to the page.
  const origin = new URL(env.app).origin
  const nonce = randomUUID()
  let pending: ServerResponse | undefined
  const local = createServer((request, response) => {
    if (request.headers.origin !== origin || request.method !== 'POST' || request.url !== `/renew/${nonce}`) {
      response.writeHead(403).end()
      return
    }
    response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Cache-Control', 'no-store')
    if (pending) { response.writeHead(409).end(); return }
    pending = response
  })
  let renewal = ''
  if (new URL(origin).hostname === '127.0.0.1') {
    local.listen(0, '127.0.0.1')
    await once(local, 'listening')
    const address = local.address()
    if (address && typeof address !== 'string') renewal = `/${address.port}/${nonce}`
  }
  try {
    await waitForPair(api, store, renewal, () => pending !== undefined, (link) => {
      pending?.end(link)
      pending = undefined
    })
  } finally {
    pending?.writeHead(410).end()
    local.close()
  }
}

async function waitForPair(api: Api, store: Store, renewal: string, requested: () => boolean, publish: (link: string) => void) {
  let told = false
  for (;;) {
    try {
      const { code, secret, expiresAt } = await api.send<{ code: string; secret: string; expiresAt: string }>('/api/computer/pair', { name: env.name }, { tries: 1 })
      const link = `#/pair/${code}/${Date.parse(expiresAt)}${renewal}`
      publish(link)
      // The launcher opens this page by itself.
      if (process.send) process.send({ page: link })
      else console.log(`\n  Connect this computer to your chomiii.\n\n  Open:  ${env.app}/${link}\n  Code:  ${code}\n\n  Only do this if you started this program yourself. The code works for 10 minutes.\n`)
      while (Date.now() < Date.parse(expiresAt)) {
        await new Promise(resolve => setTimeout(resolve, 2_500))
        const claim = await api.send<{ status: string; token?: string }>('/api/computer/pair/claim', { secret }, { tries: 3 })
        if (claim.token) {
          store.save({ token: claim.token })
          api.token = claim.token
          log('Connected.')
          return
        }
        if (requested()) break
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 410) continue
      if (!told) log(`Waiting for ${env.server}. A free host can take a minute to wake up.`)
      told = true
      await new Promise(resolve => setTimeout(resolve, 5_000))
    }
  }
}

const store = new Store(env.data)
env.server ||= store.settings.server ?? 'http://127.0.0.1:8080'
env.app ||= env.server === 'http://127.0.0.1:8080' ? 'http://127.0.0.1:5173' : env.server
// A key belongs to the place it came from and is never shown to another address.
if (store.settings.server && store.settings.server !== env.server) store.save({ token: undefined })
store.save({ server: env.server })
const api = new Api(env.server, process.env.CHOMIII_COMPUTER_TOKEN ?? store.settings.token ?? '')
if (/^http:\/\/(?!localhost|127\.|\[::1\]|backend[:/]|chomiii[:/])/.test(env.server)) log('Warning: that address is not https, so others on the network could read along.')
log(`chomiii computer ${VERSION}, talking to ${env.server}`)
if (api.token) process.send?.({ page: '' })
const mcp = await connectMcp(store.root, log)
const computer = new Computer({ api, store, env, mcp: mcp.tools, log })
setInterval(() => computer.tidy(), 60_000).unref()

let closing = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  if (closing) process.exit(1)
  closing = true
  log('Stopping. Unfinished jobs carry on next time.')
  void Promise.all([computer.close(), mcp.close()]).finally(() => process.exit(0))
})
// A page or tool that misbehaves must not take the other bots down with it.
process.on('unhandledRejection', error => log(`Something failed in the background: ${String((error as Error)?.message ?? error).split('\n')[0]}`))

for (;;) {
  if (!api.token) await pair(api, store)
  if (!await computer.work()) break
  log('This computer was disconnected in the app.')
  api.token = ''
  store.save({ token: undefined })
}
