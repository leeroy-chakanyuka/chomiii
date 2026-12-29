// How long a shopping list takes, three ways, in a pretend supermarket that is as
// slow as you say. Costs a little: a real model does the shopping.
//   CHOMIII_MODEL=deepseek-flash CHOMIII_MODEL_URL=https://api.deepseek.com CHOMIII_MODEL_KEY=... \
//     node bench/shop.ts [http://127.0.0.1:8080] [--rounds=3] [--page=600] [--shelf=500] [--add=300] [--picture=300] [--yes=5000]
// --yes is how long the owner takes to answer.
import { market, type Sale } from '../demo/market.ts'
import { modelFromEnv } from '../src/config.ts'
import { Model, type Message } from '../src/model.ts'
import { middle, openHome, option } from './home.ts'

const settings = modelFromEnv()
if (!settings) throw new Error('Set CHOMIII_MODEL and CHOMIII_MODEL_URL first.')
const pace = { page: option('page', 600), shelf: option('shelf', 500), add: option('add', 300), picture: option('picture', 300) }
const home = await openHome(settings)
const { owner, world } = home
const sales: Sale[] = []
world.sites['pretend-market'] = market(sales, pace)
const shop = `http://pretend-market.localhost:${new URL(world.url).port}`

// The slow way is the same bot without the tools that work on a whole list.
const QUICK = ['shop_find', 'basket_add', 'buy_again']
let slow = false, calls = 0, thinking = 0, last: Message[] = []
const next = Model.prototype.next
Model.prototype.next = async function (messages, tools, ...rest) {
  const from = performance.now()
  calls++
  last = messages
  try {
    return await next.call(this, !slow ? messages : messages.map(message => message.role !== 'system' ? message
      : { ...message, content: message.content!.split('\n').filter(line => !QUICK.some(name => line.includes(name))).join('\n') }), slow ? tools.filter(tool => !QUICK.includes(tool.function.name)) : tools, ...rest)
  } finally { thinking += performance.now() - from }
}

let yes = 0
const answered = new Set<string>()
owner.watch(() => {
  const open = owner.asks().filter(ask => !answered.has(ask.id))
  if (!open.length) return
  for (const ask of open) answered.add(ask.id)
  const spend = open.some(ask => ask.kind === 'spend')
  setTimeout(() => { if (spend) yes = performance.now(); void owner.decide(open.map(ask => ask.id), 'always').catch(() => owner.decide(open.map(ask => ask.id), 'once')) }, spend ? option('yes', 5_000) : 0)
})

const LIST = 'okay oat milk 1l, bananas 1kg, large eggs 6 pack, brown bread 700g, instant coffee 200g and tissues 180s'
const results = new Map<string, { all: number; after: number; thinking: number; calls: number; right: boolean }[]>()
async function order(name: string, words: string): Promise<void> {
  const before = sales.length, from = performance.now()
  calls = thinking = 0
  let done = 0
  const watch = setInterval(() => { if (sales.length > before) done ||= performance.now() }, 5)
  await owner.say(words)
  await owner.until(() => owner.quiet(), 300)
  clearInterval(watch)
  const bought = sales[before]?.items.map(item => `${item.quantity} ${item.name}`).toSorted().join(', ') ?? 'nothing'
  const right = bought === '1 Bananas 1kg, 1 Brown Bread 700g, 1 Instant Coffee 200g, 1 Large Eggs 6 Pack, 1 Okay Oat Milk 1L, 1 Tissues 180s'
  const line = { all: (done - from) / 1000, after: (done - yes) / 1000, thinking: thinking / 1000, calls, right }
  if (process.env.SHOW) console.log(owner.thread!.runs.at(-1)!.steps.map(step => `   ${step.state} ${step.label}`).join('\n'), '\n', last.filter(message => message.role === 'tool').map(message => message.content!.slice(0, 260)).join('\n~~ '))
  results.set(name, [...results.get(name) ?? [], line])
  console.log(`${name.padEnd(28)} ordered after ${line.all.toFixed(1)} s, ${line.after.toFixed(1)} s after the yes, ${calls} model calls (${line.thinking.toFixed(1)} s)${right ? '' : `  WRONG: ${bought}`}`)
}
for (let round = 0; round < option('rounds', 3); round++) {
  slow = true
  await order('one page at a time', `Order from ${shop}, one of each, R400 at most: ${LIST}.`)
  slow = false
  // Its own search box has been used by now, so the shop can be searched by address.
  await order('the whole list at once', `Order from ${shop}, one of each, R400 at most: ${LIST}. Do not use an old order, look everything up fresh.`)
  await order('the same again', `The same groceries from ${shop} again please, R400 at most.`)
}
console.log(`\nMiddle of ${option('rounds', 3)}, in seconds. Pages take ${pace.page} ms, their products ${pace.shelf}, each thing in the basket ${pace.add}. The owner takes ${option('yes', 5_000) / 1000} s to answer.\n${''.padEnd(28)}ordered  after the yes  model calls`)
for (const [name, lines] of results) console.log(`${name.padEnd(28)}${middle(lines.map(line => line.all)).toFixed(1).padStart(7)}${middle(lines.map(line => line.after)).toFixed(1).padStart(15)}${String(middle(lines.map(line => line.calls))).padStart(13)}   ${lines.filter(line => line.right).length} of ${lines.length} right`)
await home.close()
process.exit(0)
