// Stands between chomiii and the real model: counts what it costs, measures how
// long the model itself takes, keeps a copy of each conversation, and closes the
// tap before the money runs out.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fetch } from '../src/net.ts'

export interface Price { hit: number; miss: number; out: number }
export interface Tally { calls: number; hit: number; miss: number; out: number; cost: number; model: number; last?: unknown }
interface Usage { prompt_tokens: number; completion_tokens: number; prompt_cache_hit_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }

export async function openMeter(options: { upstream: string; key: string; price: Price; limit: number; ledger: string }) {
  const { price, limit, ledger } = options
  let spent = existsSync(ledger) ? (JSON.parse(readFileSync(ledger, 'utf8')) as { spent: number }).spent : 0
  // What is still on its way counts too, at the most it could reasonably cost.
  let open = 0
  const tallies = new Map<string, Tally>()
  const tally = (id: string) => { const found = tallies.get(id) ?? { calls: 0, hit: 0, miss: 0, out: 0, cost: 0, model: 0 }; tallies.set(id, found); return found }

  const server = createServer((request, response) => void (async () => {
    const [, id = '', ...rest] = request.url!.split('/')
    let raw = ''
    for await (const chunk of request) raw += chunk
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${options.key}` }
    if (request.method === 'GET') return void response.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[]}')
    const worst = (raw.length / 3 * price.miss + 4_000 * price.out) / 1e6
    if (spent + open + worst > limit) return void response.writeHead(402, { 'content-type': 'application/json' }).end('{"error":{"message":"insufficient budget: the test limit is reached"}}')
    open += worst
    const own = tally(id), from = performance.now()
    try {
      const body = JSON.parse(raw) as object
      const reply = await fetch(`${options.upstream}/${rest.join('/')}`, { method: 'POST', headers, body: JSON.stringify({ ...body, stream_options: { include_usage: true } }) })
      response.writeHead(reply.status, { 'content-type': reply.headers.get('content-type') ?? 'text/plain' })
      let text = ''
      const decoder = new TextDecoder()
      for await (const chunk of reply.body as unknown as AsyncIterable<Uint8Array>) { response.write(chunk); text += decoder.decode(chunk, { stream: true }) }
      const used = text.split('\n').filter(line => line.includes('"usage":{')).map(line => (JSON.parse(line.slice(5)) as { usage: Usage }).usage).at(-1)
      if (used) {
        const hit = used.prompt_cache_hit_tokens ?? used.prompt_tokens_details?.cached_tokens ?? 0, miss = used.prompt_tokens - hit
        const cost = (hit * price.hit + miss * price.miss + used.completion_tokens * price.out) / 1e6
        own.calls++; own.hit += hit; own.miss += miss; own.out += used.completion_tokens; own.cost += cost; spent += cost
        writeFileSync(ledger, JSON.stringify({ spent }))
      }
      own.model += performance.now() - from
      own.last = body
      response.end()
    } finally { open -= worst }
  })().catch(error => { if (!response.headersSent) response.writeHead(502); response.end(String(error)) }))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, tally, get spent() { return spent }, close: () => server.close() }
}
