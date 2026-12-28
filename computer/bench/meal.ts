// How long "order me a meal under 1000 calories" takes, from the message to the order, in a pretend supermarket that is as
// slow as you say. Costs a little: a real model does the ordering.
//   CHOMIII_MODEL=deepseek-flash CHOMIII_MODEL_URL=https://api.deepseek.com CHOMIII_MODEL_KEY=... \
//     node bench/meal.ts [http://127.0.0.1:8080] [--rounds=5] [--page=450] [--shelf=1900] [--add=300] [--picture=300]
import { GOODS, market, type Sale } from '../demo/market.ts'
import { modelFromEnv } from '../src/config.ts'
import { Model } from '../src/model.ts'
import { packCalories } from '../src/shops.ts'
import { middle, openHome, option } from './home.ts'

const LIMIT = 1000
const settings = modelFromEnv()
if (!settings) throw new Error('Set CHOMIII_MODEL and CHOMIII_MODEL_URL first.')
const pace = { page: option('page', 450), shelf: option('shelf', 1900), add: option('add', 300), picture: option('picture', 300) }
const { owner, world, close } = await openHome(settings)
const sales: Sale[] = []
world.sites['pretend-market'] = market(sales, pace)
const shop = `http://pretend-market.localhost:${new URL(world.url).port}`
await owner.call('/memories', 'POST', { content: `I order all my food from ${shop}.` })

let calls = 0, thinking = 0
const next = Model.prototype.next
Model.prototype.next = async function (...all) {
  const from = performance.now()
  calls++
  try { return await next.apply(this, all) } finally { thinking += performance.now() - from }
}

let asked = 0
const answered = new Set<string>()
owner.watch(() => {
  const open = owner.asks().filter(ask => !answered.has(ask.id))
  for (const ask of open) answered.add(ask.id)
  if (open.some(ask => ask.kind === 'spend')) asked ||= performance.now()
  if (open.length) void owner.decide(open.map(ask => ask.id), open[0]!.kind === 'question' ? 'answered' : 'once', open[0]!.kind === 'question' ? 'You choose.' : undefined).catch(() => {})
})

const lines: { asked: number; ordered: number; over: number }[] = []
for (let round = 0; round < option('rounds', 5); round++) {
  const before = sales.length, from = performance.now()
  calls = thinking = asked = 0
  let ordered = 0
  const watch = setInterval(() => { if (sales.length > before) ordered ||= performance.now() }, 5)
  owner.fresh()
  await owner.say(`order me a meal under ${LIMIT} cals. do not use an old order`)
  await owner.until(() => owner.quiet(), 120)
  clearInterval(watch)
  const line = { asked: (asked - from) / 1000, ordered: (ordered - from) / 1000, over: (performance.now() - from) / 1000 }, sold = sales.slice(before).flatMap(sale => sale.items)
  const energy = sold.reduce((sum, item) => sum + item.quantity * (packCalories(item.name, GOODS.find(goods => goods.name === item.name)?.label ?? NaN) || NaN), 0)
  if (process.env.SHOW) console.log(owner.thread!.runs.at(-1)!.steps.map(step => `   ${step.state} ${step.label}`).join('\n'), '\n  ', owner.thread!.messages.at(-1)!.text)
  lines.push(line)
  console.log(`${sold.map(item => `${item.quantity} ${item.name}`).join(', ') || 'nothing'}, ${energy} calories${energy > 250 && energy <= LIMIT && sales.length === before + 1 ? '' : '  WRONG'}: asked after ${line.asked.toFixed(1)} s, ordered after ${line.ordered.toFixed(1)} s, over after ${line.over.toFixed(1)} s, ${calls} model calls (${(thinking / 1000).toFixed(1)} s)`)
}
console.log(`\nMiddle of ${lines.length}: asked after ${middle(lines.map(line => line.asked)).toFixed(1)} s, ordered after ${middle(lines.map(line => line.ordered)).toFixed(1)} s, over after ${middle(lines.map(line => line.over)).toFixed(1)} s. The owner says yes at once.`)
await close()
process.exit(0)
