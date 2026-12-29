// chomiii next to a direct call to the same model with the same words. Costs a
// little: every round asks a real model twice.
//   CHOMIII_MODEL=deepseek-flash CHOMIII_MODEL_URL=https://api.deepseek.com CHOMIII_MODEL_KEY=... \
//     node bench/model.ts [http://127.0.0.1:8080] [--delay=150] [--rounds=10]
import { modelFromEnv } from '../src/config.ts'
import { Model, type Message, type ToolSpec } from '../src/model.ts'
import { middle, openHome, option } from './home.ts'

const rounds = option('rounds', 10)
const settings = modelFromEnv()
if (!settings) throw new Error('Set CHOMIII_MODEL and CHOMIII_MODEL_URL first.')
const home = await openHome(settings)
const { owner } = home

// Everything that goes to the model passes here on its way, so both sides ask exactly the same.
let last: { messages: Message[]; tools: ToolSpec[] } | undefined
const next = Model.prototype.next
Model.prototype.next = function (messages, tools, ...rest) { last = { messages, tools }; return next.call(this, messages, tools, ...rest) }

const QUESTIONS = ['Give me one tip for better sleep.', 'What is a good name for a goldfish?', 'Why is the sky blue? Two sentences.', 'Suggest a quick lunch.', 'Tell me one fact about octopuses.',
  'How do I get a coffee stain out of a shirt?', 'What rhymes with orange?', 'Name a good stretch for a stiff neck.', 'What should I watch out for when buying a used bike?', 'Give me a short pep talk.']
const direct: number[][] = [[], []], through: number[][] = [[], []]
await owner.wake()
for (let round = 0; round <= rounds; round++) {
  const from = performance.now()
  await owner.say(QUESTIONS[round % QUESTIONS.length]!)
  await owner.until(() => owner.quiet())
  const seen = [owner.firstWordAt - from, owner.seenAt - from]

  const start = performance.now()
  let first = 0
  await next.call(new Model(settings), last!.messages, last!.tools, AbortSignal.timeout(60_000), undefined, () => { first ||= performance.now() - start })
  if (!round) continue
  direct[0]!.push(first); direct[1]!.push(performance.now() - start)
  through[0]!.push(seen[0]!); through[1]!.push(seen[1]!)
}
console.log(`\n${settings.model}, ${home.delay} ms of internet to the hosted half. Middle of ${rounds} rounds, in milliseconds.\n\n${''.padEnd(16)}   direct  chomiii`)
for (const [index, name] of ['first word', 'whole answer'].entries()) console.log(`${name.padEnd(16)}${Math.round(middle(direct[index]!)).toString().padStart(9)}${Math.round(middle(through[index]!)).toString().padStart(9)}`)
await home.close()
process.exit(0)
