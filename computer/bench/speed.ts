// How much time chomiii itself adds. The model here answers at once, so every
// millisecond measured is ours. Start a local server first, then:
//   node bench/speed.ts [http://127.0.0.1:8080] [--delay=150] [--rounds=5]
// --delay adds that many milliseconds of internet to every trip there and back.
import { sickDay, type Think } from '../demo/world.ts'
import { middle, openHome, option } from './home.ts'

const rounds = option('rounds', 5)
const home = await openHome()
const { world, owner, delay } = home

// Every moment the model is asked something, and every moment it has answered.
const asked: number[] = [], answered: number[] = []
let think: Think = sickDay
world.think = (messages, tools) => { asked.push(performance.now()); const next = think(messages, tools); answered.push(performance.now()); return next }

const results: Record<string, number[]> = {}
const note = (name: string, ms: number) => (results[name] ??= []).push(ms)

// 1. A plain question. What is left after the model is all ours.
think = () => ({ say: `The answer is ${rounds}.` })
for (let round = 0; round <= rounds; round++) {
  asked.length = answered.length = 0
  await new Promise(resolve => setTimeout(resolve, 300))
  const from = performance.now()
  await owner.say('What is two and three?')
  await owner.until(() => owner.quiet())
  if (!round) continue // The first one warms everything up.
  note('question: until the model has it', asked[0]! - from)
  note('question: until the owner sees the first word', (owner.firstWordAt || owner.seenAt) - answered.at(-1)!)
  note('question: until the owner has the whole answer', owner.seenAt - answered.at(-1)!)
  note('question: all of our time', owner.seenAt - from - (answered.at(-1)! - asked[0]!))
}

// 2. The bad day: nine actions, five questions, four websites and services.
think = sickDay
for (let round = 0; round <= rounds; round++) {
  world.reset()
  asked.length = answered.length = 0
  await new Promise(resolve => setTimeout(resolve, 300))
  const from = performance.now()
  await owner.say('Hey chomiii, feeling bad today.')
  await owner.until(() => owner.asks().length === 5)
  const shown = owner.seenAt
  const yes = performance.now(), thoughts = answered.length
  await owner.yes()
  await owner.until(() => owner.quiet())
  if (!round) continue
  note('bad day: until all five questions show', shown - from)
  note('bad day: looking at the calendar', asked[1]! - answered[0]!)
  const WORK = ['calendar, email and WhatsApp done', 'the shop is open', 'the basket is open', 'the order is paid']
  WORK.forEach((what, index) => note(`bad day: ${what}`, asked[thoughts + index]! - (index ? answered[thoughts + index - 1]! : yes)))
  note('bad day: from yes until all done', owner.seenAt - yes)
}

console.log(`\nInternet: ${delay} ms there and back. Middle of ${rounds} rounds, in milliseconds.\n`)
for (const [name, values] of Object.entries(results)) console.log(`${name.padEnd(46)}${Math.round(middle(values)).toString().padStart(7)}`)
await home.close()
process.exit(0)
