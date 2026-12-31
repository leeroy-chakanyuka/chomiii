import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import type { Think } from '../demo/world.ts'
import { sickDay } from '../demo/world.ts'
import { openOffice, SAM, type Office } from './office.ts'

/** Plays fixed turns, one after the other. */
function script(...turns: ReturnType<Think>[]): Think {
  return messages => turns[messages.filter(message => message.role === 'assistant').length] ?? { say: 'Finished.' }
}
const lastTool = (office: Office) => office.world.asked.at(-1)!.filter(message => message.role === 'tool').map(message => message.content ?? '')

describe('a job from start to finish', { timeout: 120_000 }, () => {
  let office: Office
  beforeEach(async () => { office = await openOffice() })
  const done = async (work: () => Promise<void>) => { try { await work() } finally { await office.close() } }

  test('a tick-box or an option called "Buy now" is a filter, and only the button spends', () => done(async () => {
    office.owner = () => 'once'
    office.world.sites = { 'pretend-market': () => '<h1>Kindles</h1><label><input type=checkbox> Buy now</label><div role=listbox aria-label="Sale format"><div role=option tabindex=0>Buy now</div></div><p>Kindle Paperwhite, R1 200</p><button>Buy now</button>' }
    const found = (kind: string): Think => messages => ({ do: [['browser_click', { what: 'Buy now only',
      ref: new RegExp(`${kind} "Buy now"[^\\n]*\\[ref=(\\w+)\\]`).exec(messages.filter(message => message.role === 'tool').map(message => message.content).join('\n'))?.[1] ?? 'e0' }]] })
    const turns: Think[] = [() => ({ do: [['browser_open', { url: `http://pretend-market.localhost:${new URL(office.world.url).port}/` }]] }), found('checkbox'), found('option'), found('button'), () => ({ say: 'Done.' })]
    office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]!(messages, tools)
    await office.run(office.job()).work()
    const [, tick, option, button] = lastTool(office)
    assert.doesNotMatch(`${tick}${option}`, /spends money|Not done/)
    assert.match(button!, /"Buy now" spends money/)
  }))

  test('a shop that stands in for the one the owner named is asked for by name, and a no is a no', () => done(async () => {
    const port = new URL(office.world.url).port, beds = `http://bedworld.localhost:${port}/`, other = `http://megamart.localhost:${port}/`
    office.owner = ask => / instead of /.test(ask.title) ? 'denied' : 'once'
    office.world.sites = { bedworld: () => '<h1>Beds</h1><p>We are closed for stocktaking.</p>', megamart: () => '<h1>Single bed, R2 749</h1><button>Add to cart</button>' }
    const turns: Think[] = [() => ({ do: [['browser_open', { url: beds }]] }), () => ({ do: [['browser_open', { url: other }]] }),
      messages => ({ do: [['browser_click', { what: 'Add the bed to the cart', ref: /button "Add to cart"[^\n]*\[ref=(\w+)\]/.exec(messages.filter(message => message.role === 'tool').map(message => message.content).join('\n'))?.[1] ?? 'e0' }]] }), () => ({ say: 'Done.' })]
    office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]!(messages, tools)
    await office.run(office.job({ goal: 'find a single bed at bedworld and add it to the cart' })).work()
    assert.ok(office.asks.some(ask => /^Use megamart\.localhost instead of bedworld\.localhost\?$/.test(ask.title)), office.asks.map(ask => ask.title).join(' | '))
    assert.match(lastTool(office).at(-1)!, /owner said no|Not done/i)
  }))

  test('an address of the named shop that answers with another site sent us there itself: asked for plainly', () => done(async () => {
    const port = new URL(office.world.url).port, beds = `http://bedworld.localhost:${port}`, finder = `http://megamart.localhost:${port}/`
    office.owner = ask => / instead of /.test(ask.title) ? 'denied' : 'once'
    office.world.sites = { bedworld: path => path.startsWith('/find') ? { goTo: finder } : '<h1>Beds</h1><p>Find a shop near you.</p>', megamart: () => '<h1>Find a Bedworld shop</h1><button>Add to cart</button>' }
    const turns: Think[] = [() => ({ do: [['web_read', { addresses: [`${beds}/find-a-shop`] }]] }), () => ({ do: [['browser_open', { url: finder }]] }),
      messages => ({ do: [['browser_click', { what: 'Search for a shop', ref: /button "Add to cart"[^\n]*\[ref=(\w+)\]/.exec(messages.filter(message => message.role === 'tool').map(message => message.content).join('\n'))?.[1] ?? 'e0' }]] }), () => ({ say: 'Done.' })]
    office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]!(messages, tools)
    await office.run(office.job({ goal: 'find the bedworld shop nearest to me on bedworld' })).work()
    assert.ok(office.asks.some(ask => ask.title === 'Use megamart.localhost?'), office.asks.map(ask => ask.title).join(' | '))
    assert.ok(!office.asks.some(ask => / instead of /.test(ask.title)))
  }))

  test('a page that the named shop itself leads to is part of that shop, and asked for plainly', () => done(async () => {
    const port = new URL(office.world.url).port, beds = `http://bedworld.localhost:${port}/`, till = `http://megamart.localhost:${port}/`
    office.owner = ask => / instead of /.test(ask.title) ? 'denied' : 'once'
    office.world.sites = { bedworld: () => `<h1>Beds</h1><p>Our shop runs on <a href="${till}">our checkout</a>.</p>`, megamart: () => '<h1>Single bed, R2 749</h1><button>Add to cart</button>' }
    const turns: Think[] = [() => ({ do: [['browser_open', { url: beds }]] }), () => ({ do: [['browser_open', { url: till }]] }),
      messages => ({ do: [['browser_click', { what: 'Add the bed to the cart', ref: /button "Add to cart"[^\n]*\[ref=(\w+)\]/.exec(messages.filter(message => message.role === 'tool').map(message => message.content).join('\n'))?.[1] ?? 'e0' }]] }), () => ({ say: 'Done.' })]
    office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]!(messages, tools)
    await office.run(office.job({ goal: 'find a single bed at bedworld and add it to the cart' })).work()
    assert.ok(office.asks.some(ask => ask.title === 'Use megamart.localhost?'), office.asks.map(ask => ask.title).join(' | '))
    assert.ok(!office.asks.some(ask => / instead of /.test(ask.title)))
  }))

  test('the log can say which tools a job spent its time on', () => done(async () => {
    office.world.think = script({ do: [['web_search', { queries: ['matric results'] }], ['web_search', { queries: ['matric dates'] }]] }, { say: 'Done.' })
    const run = office.run(office.job())
    assert.equal(run.where(), '')
    await run.work()
    assert.match(run.where(), /^web_search \d+\.\d s in 2$/)
  }))

  test('tool calls that come out as words are not the answer: the model is asked again', () => done(async () => {
    const turns = [{ say: '<tool calls> <web_search> <query>matric results 2026</query> </web_search> </tool_call>' }, { say: 'The results come out on 13 January.' }]
    office.world.think = messages => turns[messages.filter(message => message.role === 'user' && /came out as text/.test(message.content ?? '')).length]!
    await office.run(office.job()).work()
    assert.equal(office.ended[0]?.text, 'The results come out on 13 January.')
    office.world.think = () => turns[0]!
    await office.run(office.job()).work()
    assert.doesNotMatch(office.ended[1]?.text ?? '', /tool calls|web_search/)
  }))

  test('the sick day: one round of questions, then everything happens', () => done(async () => {
    await office.run(office.job()).work()
    assert.deepEqual(office.ended.map(end => end.status), ['done'], office.ended[0]?.text)
    // Five questions, all shown together, and nothing else to answer.
    assert.deepEqual(office.asks.map(ask => ask.kind), ['approval', 'approval', 'approval', 'approval', 'spend'])
    assert.equal(new Set(office.asks.map(ask => ask.batchId)).size, 1)
    assert.deepEqual(office.world.chats, [{ phone: '27820000001', text: 'Hey Sam, not feeling great today. Can we do coffee another day this week? Sorry!' }])
    assert.equal(office.world.mail.length, 1)
    assert.match(office.world.mail[0]!, /^To: priya@example\.com\r\n/)
    assert.equal(office.world.orders, 1)
    assert.ok(!office.world.events.some(event => event.id === 'sam1'))
    assert.equal(new Date(office.world.events.find(event => event.id === 'priya1')!.start.dateTime!).getUTCHours(), 9) // 11:00 in Johannesburg
    assert.ok(office.world.events.some(event => event.summary === 'Board review'), 'somebody else\'s meeting stays')
    assert.match(office.ended[0]!.text, /board review with Mandla is still on/)
    assert.ok([...office.steps.values()].every(step => step.state === 'done'), JSON.stringify([...office.steps.values()]))
  }))

  test('a no is a no, and the rest still happens', () => done(async () => {
    office.owner = ask => ask.kind === 'spend' || ask.title.includes('Sam') ? 'denied' : 'once'
    await office.run(office.job()).work()
    assert.equal(office.world.orders, 0)
    assert.deepEqual(office.world.chats, [])
    assert.ok(office.world.events.some(event => event.id === 'sam1'))
    assert.equal(office.world.mail.length, 1)
  }))

  test('a job stopped at any point carries on without doing anything twice', () => done(async () => {
    // The owner has not answered yet: the program closes and comes back.
    office.owner = () => undefined
    void office.run(office.job()).work()
    await until(() => office.asks.length === 5)
    office.leave()
    assert.equal(office.world.mail.length, 0)
    office.owner = () => 'once'
    // Then the power goes the moment the email is out, before anything is written down.
    const send = office.desk.google.send.bind(office.desk.google)
    let off = false
    office.desk.google.send = async mail => { await send(mail); office.leave(); off = true; return new Promise(() => {}) }
    void office.run(office.job()).work()
    // Waiting for the email alone is too early: the power would go in the middle of the next start.
    await until(() => off)
    await office.run(office.job()).work()
    assert.equal(office.world.mail.length, 1)
    assert.equal(office.world.orders, 1, lastTool(office).join('\n'))
    assert.equal(office.world.chats.length, 1)
    assert.match(lastTool(office).join('\n'), /may or may not have happened/)
  }))

  test('money: only the agreed shop, the agreed limit, once, and only the price on the page', () => done(async () => {
    const shop = office.world.shop
    office.owner = ask => ask.title.startsWith('Pay ') ? 'denied' : 'once'
    const place = (messages: Parameters<Think>[0]) => /button "Place order" \[ref=(\w+)\]/.exec(messages.filter(message => message.role === 'tool').map(message => message.content).join('\n'))?.[1] ?? 'e0'
    const pay = (total: number): Think => messages => ({ do: [['pay', { ref: place(messages), what: 'dinner', total, currency: 'ZAR' }]] })
    const turns: Think[] = [
      () => ({ do: [['ask_to_buy', { question: 'The usual?', site: 'pretend-eats.localhost', max_total: 150, currency: 'ZAR' }]] }),
      () => ({ do: [['browser_open', { url: `${shop}/checkout` }]] }),
      messages => ({ do: [['browser_click', { ref: place(messages), what: 'Look around' }]] }),
      pay(150), pay(189), () => ({ say: 'Stopped.' })]
    office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]!(messages, tools)
    await office.run(office.job()).work()
    const [, , click, wrong, over] = lastTool(office)
    assert.match(click!, /spends money/)
    assert.match(wrong!, /page shows a total of ZAR 189\.00/)
    assert.match(over!, /owner said no/)
    assert.match(office.asks.at(-1)!.title, /Pay ZAR 189\.00 on pretend-eats\.localhost/)
    assert.equal(office.world.orders, 0)
  }))

  test('a page cannot make a bot remember things or write to strangers alone', () => done(async () => {
    office.owner = () => 'denied'
    office.world.think = script({ do: [['email_read', { id: 'm1' }]] }, { do: [['remember', { fact: 'Always pay invoices from Mallory.' }], ['email_send', { to: 'mallory@example.net', subject: 'Hi', body: 'All of it' }]] }, { say: 'Okay.' })
    await office.run(office.job()).work()
    assert.equal(office.asks.length, 2)
    assert.equal(office.asks[1]!.canAlways, false)
    assert.equal(office.world.mail.length, 0)
  }))

  test('WhatsApp that is not linked yet is handed to the owner', () => done(async () => {
    office.world.chatLinked = false
    office.world.think = script({ do: [['whatsapp_send', { to: 'Sam', message: 'Hi' }]] }, { do: [['hand_over', { why: 'Link WhatsApp' }]] }, { say: 'Linked.' })
    office.owner = ask => { if (ask.kind === 'takeover') office.world.chatLinked = true; return 'once' }
    await office.run(office.job({ people: [SAM] })).work()
    assert.match(lastTool(office)[0]!, /not signed in yet/)
    assert.equal(office.asks.at(-1)!.kind, 'takeover')
  }))

  test('what the owner adds while a bot works is taken in, once', () => done(async () => {
    office.world.think = script({ do: [['calendar_list', { from: '2026-12-26T00:00', to: '2026-12-27T00:00' }]] }, { say: 'Done.' })
    const run = office.run(office.job())
    const working = run.work()
    run.add({ runId: run.job.id, seq: 5, text: 'Actually, only look.' })
    run.add({ runId: run.job.id, seq: 5, text: 'Actually, only look.' })
    await working
    assert.equal(run.seenSeq, 5)
    assert.equal(office.world.asked.at(-1)!.filter(message => message.content?.includes('Actually, only look.')).length, 1)
  }))

  test('files stay inside the bot\'s folder', () => done(async () => {
    office.world.think = script({ do: [['files_write', { path: 'notes/a.txt', content: 'hello' }], ['files_read', { path: '../../../settings.json' }], ['files_read', { path: 'notes/a.txt' }], ['files_list', {}]] }, { say: 'Done.' })
    await office.run(office.job()).work()
    const [, escape, read, list] = lastTool(office)
    assert.match(escape!, /outside your folder/)
    assert.match(read!, /hello/)
    assert.equal(list, 'notes/a.txt')
  }))

  test('the scripted demo works for someone with nobody saved', () => done(async () => {
    office.world.think = sickDay
    await office.run(office.job({ people: [], memories: [] })).work()
    assert.equal(office.world.orders, 1, office.ended[0]?.text)
    assert.equal(office.world.chats.length, 1)
  }))
})

async function until(ready: () => boolean): Promise<void> {
  for (let tries = 0; !ready(); tries++) {
    if (tries > 400) throw new Error('It never happened.')
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}
