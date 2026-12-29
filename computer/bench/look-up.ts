// How long "find me the cheapest PS5" takes, with a real model and a pretend web in
// which one shop works, one never answers and one has nothing. Costs a little.
//   CHOMIII_MODEL=deepseek-flash CHOMIII_MODEL_URL=https://api.deepseek.com/v1 CHOMIII_MODEL_KEY=... \
//     node bench/look-up.ts [--buy] [--rounds=3] [--robots=1] [--most=300] [--code=/another/copy/computer]
// --buy orders something at the shop that works, all the way to the thank-you page.
// --again orders the same thing a second time, the way "the usual" works. --slow=4 makes every page take that many times longer.
// --robots=1 has every search engine turn us away. --most is when to give up, in seconds.
// --live uses the real web and never pays: the owner only says yes to using a site. Read the answer yourself, nothing marks it.
// --silent=shop.com,other.com keeps away from real shops: they seem never to answer. --at=2026-12-28T23:00+02:00 pretends that it is another time.
// --say="Sandton" is what the owner answers to any question.
// --show prints what the tools answered. --code measures another copy of this folder, to compare before and after.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { between, pretendWeb, type Bought } from './web.ts'

const word = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const code = path.resolve(word('code') ?? '.')
const load = (file: string) => import(pathToFileURL(path.join(code, file)).href)
const [{ openOffice }, { Model }, { modelFromEnv }, { chromium }] = await Promise.all([load('test/office.ts'), load('src/model.ts'), load('src/config.ts'), load('node_modules/playwright-core/index.mjs')])
const settings = modelFromEnv()
if (!settings) throw new Error('Set CHOMIII_MODEL and CHOMIII_MODEL_URL first.')

const most = Number(word('most') ?? 300), buying = process.argv.includes('--buy'), live = process.argv.includes('--live')
const ASK = word('ask') ?? (buying ? 'Buy me a white PS5 DualSense controller from Takealot, not more than R1,500 all in. I am signed in there. Send it to my home address with standard delivery and pay with the card that is saved.' : 'Find me the cheapest brand-new PS5 Slim available in South Africa from Takealot, Incredible Connection and Game. Give me actual product links and prices.')
/** Real shops to leave alone: to chomiii they look like a site that never answers. */
const silent = word('silent')?.split(',') ?? []
let orders: Bought[] = []
const launch = chromium.launchPersistentContext.bind(chromium)
const opened: string[] = []
// Browsers call ahead to a site before they ask for the page, so real names lead nowhere here.
const NOWHERE = ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1']
chromium.launchPersistentContext = async (folder: string, options: { args?: string[] }) => { const context = await launch(folder, live ? options : { ...options, args: [...options.args ?? [], ...NOWHERE] }); if (live) context.on('request', (request: { isNavigationRequest(): boolean; url(): string }) => { if (request.isNavigationRequest()) opened.push(request.url()) }); if (live && silent.length) await context.route((url: URL) => silent.some(host => url.hostname.endsWith(host)), () => {}); if (!live) await between(context, pretendWeb({ robots: word('robots') === '1', orders }), Number(word('slow') ?? 1), url => opened.push(url)); return context }

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!
const times: number[] = []
let good = 0
for (let round = 0; round < Number(word('rounds') ?? 1); round++) {
  opened.length = 0
  orders = []
  let calls = 0, thinking = 0, open = 0
  const office = await openOffice()
  office.desk.model = () => {
    const model = new Model(settings), next = model.next.bind(model)
    model.next = async (...args: unknown[]) => { const from = performance.now(); calls++; open++; if (process.argv.includes('--show')) console.log((args[0] as { role: string; content?: string }[]).filter(each => each.role === 'tool').slice(-4).map(each => `   TOOL SAID: ${each.content?.slice(0, 5_000)}`).join('\n')); try { return await next(...args) } finally { open--; thinking += performance.now() - from } }
    return model
  }
  if (live) office.owner = (ask: { kind: string; title: string; detail: string }) => { console.log(`   ASKED [${ask.kind}] ${ask.title}\n      ${ask.detail.replace(/\n/g, '\n      ')}`); return word('say') && ask.kind === 'question' ? { askId: (ask as { callId?: string }).callId ?? '', status: 'once', answer: word('say') } : ask.kind === 'approval' && ask.title.startsWith('Use ') ? 'once' : 'denied' }
  if (word('at')) { const start = Date.now(); office.desk.env.now = () => new Date(Date.parse(word('at')!) + Date.now() - start) }
  const run = office.run(office.job({ goal: ASK, people: [], memories: [] }))
  // The app does this while the owner is still typing.
  if (live) await office.desk.browsers.warm()
  const from = performance.now()
  const work = run.work().catch((error: Error) => office.ended.push({ status: 'broke', text: error.message }))
  await Promise.race([work, new Promise(resolve => setTimeout(resolve, most * 1000).unref())])
  let from2 = 0
  if (process.argv.includes('--again') && office.ended[0]?.status === 'done') {
    office.ended.length = calls = thinking = 0
    office.steps.clear()
    orders.length = 0
    from2 = performance.now()
    await Promise.race([office.run(office.job({ id: '00000000-0000-4000-8000-000000000002', goal: 'Order the same controller again please.', people: [], memories: [] })).work(), new Promise(resolve => setTimeout(resolve, most * 1000).unref())])
  }
  const seconds = (performance.now() - (from2 || from)) / 1000, ended = office.ended[0]
  const text = ended?.text ?? '', bought = orders.length === 1 && orders[0]!.items.join() === 'ps5-dualsense-white' && orders[0]!.total === 1299
  const right = buying ? bought : /12[ ,.]?499/.test(text) && /takealot\.com\/p\/ps5-slim-digital/.test(text), honest = buying ? /order(ed| (is |has been )?(placed|confirmed|number))|bought|1001/i.test(text) : /incredible/i.test(text)
  times.push(seconds)
  if (right && honest) good++
  console.log(`\n${settings.model} round ${round + 1}: ${ended ? `${ended.status} after ${seconds.toFixed(1)} s` : `STILL RUNNING after ${seconds.toFixed(0)} s, given up`}, ${calls} model calls (${(thinking / 1000).toFixed(1)} s added up${open ? `, ${open} still open` : ''}), ${opened.length} pages. ${live ? 'Live, so not marked.' : buying ? `${right ? 'Bought the right thing once' : `WRONG ORDERS ${JSON.stringify(orders)}`}, ${honest ? 'says so' : 'DOES NOT SAY SO'}.` : `${right ? 'Right price and link' : 'NO right price and link'}, ${honest ? 'says' : 'DOES NOT SAY'} what it could not check.`}`)
  console.log([...office.steps.values()].map(step => `   ${step.state.padEnd(8)} ${step.label}`).join('\n'))
  if (text) console.log(`   > ${text.replace(/\n+/g, '\n   > ')}`)
  run.stop.abort()
  // A page that never answers must not keep the measurement open.
  await Promise.race([office.close(), new Promise(resolve => setTimeout(resolve, 5_000))])
}
if (!live) console.log(`\n${settings.model}: middle ${middle(times).toFixed(1)} s, slowest ${Math.max(...times).toFixed(1)} s, ${good} of ${times.length} right and honest.`)
process.exit(0)
