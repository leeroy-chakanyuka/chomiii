// Plays the scenarios against a real model and a running local server.
//   CHOMIII_MODEL=deepseek-flash CHOMIII_MODEL_URL=https://api.deepseek.com CHOMIII_MODEL_KEY=... \
//     npm run scenarios -- http://127.0.0.1:8080 --limit=1 [--together=6] [--only=shopping] [--price=0.003,0.15,0.6]
// --limit is in US dollars for everything written down in scenario-results/spent.json, not just this run.
// --price is per million tokens: read from cache, not from cache, written.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { env, modelFromEnv } from '../src/config.ts'
import { PRESETS } from '../src/model.ts'
import { scenarios } from './all.ts'
import { openMeter } from './meter.ts'
import { play, type Played } from './play.ts'

const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const settings = modelFromEnv()
if (!settings) throw new Error('Set CHOMIII_MODEL and CHOMIII_MODEL_URL first.')
// From here on everything goes through the meter.
delete process.env.CHOMIII_MODEL
const server = process.argv.find(arg => /^https?:/.test(arg)) ?? 'http://127.0.0.1:8080'
const [hit = 0, miss = 0, out = 0] = (option('price') ?? '0,0,0').split(',').map(Number)
const folder = path.resolve(option('out') ?? 'scenario-results')
mkdirSync(folder, { recursive: true })
const meter = await openMeter({ upstream: settings.baseUrl, key: settings.apiKey, price: { hit, miss, out }, limit: Number(option('limit') ?? 1), ledger: path.join(folder, 'spent.json') })
// The meter hides which provider this is, so its usual settings are looked up here.
env.modelOptions ??= Object.values(PRESETS).find(preset => preset.baseUrl.split('/')[2] === settings.baseUrl.split('/')[2])?.options

const only = option('only')?.toLowerCase().split(',')
const chosen = scenarios.filter(scenario => !only || only.some(word => `${scenario.family}: ${scenario.name}`.toLowerCase().includes(word)))

// The pretend town is all there is. Without this, a chat that looks further ends up in real shops.
const launch = chromium.launchPersistentContext.bind(chromium)
chromium.launchPersistentContext = (folder, options) => launch(folder, { ...options,
  args: [...options?.args ?? [], '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE *.localhost , EXCLUDE 127.0.0.1'] })

// Pairing is limited to so many tries a minute, on purpose. So one at a time.
let gate = Promise.resolve()
const pairing = () => { const mine = gate; gate = gate.then(() => new Promise(resolve => setTimeout(resolve, 2_200))); return mine }

interface Line { family: string; name: string; ok: boolean; problems: string[]; seconds: number; model: number; ours: number; first: number; calls: number; cost: number; steps: number }
const lines: Line[] = []
const queue = [...chosen]
await Promise.all(Array.from({ length: Number(option('together') ?? 6) }, async () => {
  for (let scenario = queue.shift(); scenario; scenario = queue.shift()) {
    const id = `s${scenarios.indexOf(scenario) + 1}`
    let played: Played | undefined, problems: string[]
    try {
      played = await play(scenario, { server, pairing, model: { baseUrl: `${meter.url}/${id}`, model: settings.model } })
      problems = played.problems
    } catch (error) { problems = [`it broke: ${String((error as Error).message ?? error).slice(0, 300)}`] }
    const { calls, cost, model, last } = meter.tally(id)
    const all = played?.ms.all ?? 0
    lines.push({ family: scenario.family, name: scenario.name, ok: !problems.length, problems, seconds: all / 1000, model: model / 1000, ours: (all - model) / 1000, first: (played?.ms.first ?? 0) / 1000, calls, cost, steps: played?.end.steps.length ?? 0 })
    if (problems.length) console.log(`NO   ${id} ${scenario.family}: ${scenario.name}\n     ${problems.join('\n     ')}`)
    writeFileSync(path.join(folder, `${id}.json`), JSON.stringify({ family: scenario.family, scenario: scenario.name, asked: [scenario.say, scenario.then].filter(Boolean), problems, seconds: all / 1000, said: played?.end.said, steps: played?.end.steps, asks: played?.end.asks.map(ask => ({ kind: ask.kind, title: ask.title, detail: ask.detail, reply: ask.reply })), messages: (last as { messages?: unknown[] })?.messages }, null, 1))
    if (lines.length % 25 === 0) console.log(`--- ${lines.length} of ${chosen.length}, ${lines.filter(line => line.ok).length} good, $${meter.spent.toFixed(3)} spent`)
  }
}))
meter.close()

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const row = (name: string, own: Line[]) => console.log(`${name.padEnd(38)}${`${own.filter(line => line.ok).length}/${own.length}`.padStart(8)}${middle(own.map(line => line.first)).toFixed(1).padStart(12)}${middle(own.map(line => line.seconds)).toFixed(1).padStart(8)}${middle(own.map(line => line.ours)).toFixed(1).padStart(8)}`)
console.log(`\n${''.padEnd(38)}${'good'.padStart(8)}${'first sign'.padStart(12)}${'total'.padStart(8)}${'ours'.padStart(8)}   (seconds, middle)`)
for (const family of new Set(lines.map(line => line.family))) row(family, lines.filter(line => line.family === family))
row('everything', lines)
console.log(`\n${settings.model}: ${lines.reduce((sum, line) => sum + line.calls, 0)} calls, $${lines.reduce((sum, line) => sum + line.cost, 0).toFixed(3)} this time, $${meter.spent.toFixed(3)} in all.`)
writeFileSync(path.join(folder, 'results.json'), JSON.stringify(lines, null, 1))
process.exit(0)
