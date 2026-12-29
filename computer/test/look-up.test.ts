// Looking things up has to be quick, whatever the web does: a shop that never
// answers, a page that is mostly menu, a model that never stops looking.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Think } from '../demo/world.ts'
import { squeeze } from '../src/browser.ts'
import type { Message } from '../src/model.ts'
import { shopNamed } from '../src/shops.ts'
import { openOffice, type Office } from './office.ts'

const never = () => new Promise<string>(() => {})
const menu = (many: number) => `<nav>${Array.from({ length: many }, (_none, index) => `<a href="/department/${index}">Department number ${index}</a>`).join(' ')}</nav>`
const card = (id: string, name: string, price: string) => `<article><a href="/p/${id}">${name}</a> <span>${price}</span></article>`
const results = (messages: Message[]) => messages.filter(message => message.role === 'tool').map(message => message.content ?? '')
/** Plays fixed turns, one after the other. */
const script = (...turns: ReturnType<Think>[]): Think => messages => turns[messages.filter(message => message.role === 'assistant').length] ?? { say: 'Finished.' }

async function inOffice(work: (office: Office, at: (name: string) => string) => Promise<void>, change: Partial<Office['desk']['env']> = {}): Promise<void> {
  const office = await openOffice()
  Object.assign(office.desk.env, { pageSeconds: 1, ...change })
  try { await work(office, name => `http://${name}.localhost:${new URL(office.world.url).port}`) } finally { await office.close() }
}
const seconds = async (work: Promise<unknown>) => { const from = performance.now(); await work; return (performance.now() - from) / 1000 }

describe('looking something up', { timeout: 60_000 }, () => {
  test('one shop works, one is silent and one has nothing: a quick and honest answer', () => inOffice(async (office, at) => {
    const search = `<form action="/find"><input type=search name=q></form>`
    office.world.sites = {
      'pretend-good': path => path.startsWith('/find') ? `${menu(700)}<main>${card('slim', 'Console Slim', 'R 12,499')}${card('stand', 'Stand for Console', 'R 499')}${card('old', 'Console Slim <em>Refurbished</em>', 'R 8,999')}</main>` : `${menu(700)}${search}`,
      'pretend-silent': never,
      'pretend-empty': path => path.startsWith('/find') ? '<h1>Sorry, 0 results</h1>' : search,
    }
    office.world.think = script({ do: [['shop_find', { shops: [at('pretend-good'), at('pretend-silent'), at('pretend-empty')], items: ['console slim'] }]] })
    const took = await seconds(office.run(office.job()).work())
    const [found = ''] = results(office.world.asked.at(-1)!)
    assert.match(found, /Console Slim, R 12,499.*\/p\/slim/)
    assert.match(found, /Refurbished/)
    assert.match(found, /pretend-silent\.localhost:\n {2}COULD NOT CHECK THE SHOP ITSELF: pretend-silent\.localhost did not answer within 1 seconds/)
    assert.match(found, /pretend-empty\.localhost:\n {2}This shop has nothing under those words/)
    assert.ok(took < 8, `it took ${took} s`)
    assert.equal(office.asks.length, 0, 'looking needs no permission')
  }))

  test('a silent site is not waited for twice', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-silent': never }
    office.world.think = script({ do: [['browser_open', { url: at('pretend-silent') }]] }, { do: [['web_read', { addresses: [at('pretend-silent'), `${at('pretend-silent')}/other`] }]] }, { do: [['browser_read', {}]] })
    const took = await seconds(office.run(office.job()).work())
    assert.match(results(office.world.asked.at(-1)!)[1]!, /did not answer a moment ago/)
    assert.ok(took < 6, `it took ${took} s`)
  }))

  test('one shop with a name that means nothing here does not hold up the others', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-shelf': address => new URL(address, 'http://x').pathname === '/' ? '<form action="/search"><input type=search name=q></form>' : card('slim', 'Console Slim', 'R 12,499') }
    office.world.think = script({ do: [['shop_find', { shops: ['Shop Nobody Knows', at('pretend-shelf')], items: ['console'] }]] })
    await office.run(office.job()).work()
    const [found] = results(office.world.asked.at(-1)!)
    assert.match(found!, /I do not know "Shop Nobody Knows" by name/)
    assert.match(found!, /Console Slim, R 12,499/)
  }))

  test('a page that is mostly menu still shows what it is about, and a long one can be read to its end', () => inOffice(async (office, at) => {
    office.world.sites = {
      'pretend-menu': () => `${menu(700)}<main><h1>Results</h1>${card('slim', 'Console Slim', 'R 12,499')}</main>`,
      'pretend-long': () => `<main>${Array.from({ length: 900 }, (_none, index) => `<p>Paragraph ${index} about nothing in particular.</p>`).join('')}<p>The very last words.</p></main>`,
    }
    office.world.think = script({ do: [['browser_open', { url: at('pretend-menu') }]] }, { do: [['browser_open', { url: at('pretend-long') }]] },
      ...Array.from({ length: 4 }, () => ({ do: [['browser_scroll', { direction: 'down' }]] as [string, object][] })))
    await office.run(office.job()).work()
    const pages = results(office.world.asked.at(-1)!)
    assert.match(pages[0]!, /Console Slim/)
    assert.doesNotMatch(pages[1]!, /The very last words/)
    assert.ok(pages.slice(2).some(page => page.includes('The very last words')), 'scrolling gets to the end')
  }))

  test('a model that never stops looking is told to answer', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-page': () => '<p>Nothing new here.</p>' }
    office.world.think = (_messages, tools) => tools.length ? { do: [['web_read', { addresses: [at('pretend-page')] }]] } : { say: 'This is what I have.' }
    const took = await seconds(office.run(office.job()).work())
    assert.deepEqual(office.ended.map(end => [end.status, end.text]), [['done', 'This is what I have.']])
    assert.match(office.world.asked.at(-1)!.at(-1)!.content!, /time for looking is up/)
    assert.ok(took < 8, `it took ${took} s`)
  }, { lookSeconds: 2 }))

  test('a model that never answers does not keep the owner waiting, and what was found is not lost', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-good': path => path.startsWith('/find') ? `<main>${card('slim', 'Console Slim', 'R 12,499')}</main>` : '<form action="/find"><input type=search name=q></form>' }
    office.world.think = messages => messages.at(-1)!.role === 'user' && messages.length === 2 ? { do: [['shop_find', { shops: [at('pretend-good')], items: ['console'] }]] } : 'silence'
    const took = await seconds(office.run(office.job()).work())
    assert.equal(office.ended[0]?.status, 'done', office.ended[0]?.text)
    assert.match(office.ended[0]!.text, /too slow[\s\S]*Console Slim, R 12,499: http/)
    assert.ok(took < 10, `it took ${took} s`)
  }, { lookSeconds: 3 }))

  test('stop means now, also in the middle of a slow page', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-silent': never }
    office.world.think = script({ do: [['web_read', { addresses: [at('pretend-silent')] }]] })
    const run = office.run(office.job()), work = run.work()
    while (![...office.steps.values()].some(step => step.state === 'running')) await new Promise(resolve => setTimeout(resolve, 10))
    const took = await seconds((run.stop.abort(), work))
    assert.equal(office.ended[0]?.status, 'cancelled')
    assert.ok(took < 2, `it took ${took} s`)
  }, { pageSeconds: 20 }))

  test('the time the owner takes to answer does not count', () => inOffice(async office => {
    office.owner = () => undefined
    office.world.think = script({ do: [['ask_owner', { question: 'Black or white?' }]] }, { say: 'White it is.' })
    const work = office.run(office.job()).work()
    while (!office.asks.length) await new Promise(resolve => setTimeout(resolve, 10))
    await new Promise(resolve => setTimeout(resolve, 1_500))
    office.answer(office.asks[0]!, 'once')
    await work
    assert.equal(office.ended[0]?.text, 'White it is.')
    assert.ok(office.world.asked.at(-1)!.every(message => !message.content?.includes('time for looking')))
  }, { lookSeconds: 1 }))

  test('without a search of its own, the web is searched like a person would', () => inOffice(async (office, at) => {
    office.world.sites = {
      'pretend-robots': () => '<title>Are you a robot?</title><p>Solve this puzzle.</p>',
      'pretend-search': path => `<ol><li><h2><a href="/go?uddg=${encodeURIComponent('https://shop.example/slim')}">Console Slim</a></h2><p>From R 12,499 for ${new URL(path, 'http://x').searchParams.get('q')}</p></li></ol>`,
    }
    office.desk.env.searchEngines = [`${at('pretend-robots')}/?q={words}`, `${at('pretend-search')}/?q={words}`]
    office.world.think = script({ do: [['web_search', { queries: ['console slim'] }]] })
    await office.run(office.job()).work()
    assert.match(results(office.world.asked.at(-1)!)[0]!, /Console Slim, https:\/\/shop\.example\/slim\n {4}From R 12,499 for console slim/)
  }))
})

test('only menus are shortened, and never the basket, the account or the search box', () => {
  const links = Array.from({ length: 50 }, (_none, index) => `    - link "Department ${index}" [ref=e${index}]:\n      - /url: /d/${index}`).join('\n')
  const short = squeeze(`- banner:\n${links}\n    - searchbox "Search" [ref=e90]\n    - link "Basket R0.00" [ref=e91]\n- main:\n${links}`)
  const [before = '', main = ''] = short.split('- main:')
  assert.match(before, /Department 7"/)
  assert.doesNotMatch(before, /Department 8"|\/d\/8\n/)
  assert.match(before, /searchbox "Search"[\s\S]*Basket R0\.00[\s\S]*42 more links/)
  assert.match(main, /Department 49/)
})

test('shops go by their names', () => {
  assert.equal(shopNamed('Incredible Connection'), 'incredible.co.za')
  assert.equal(shopNamed('incredibleconnection.co.za'), 'incredible.co.za')
  assert.equal(shopNamed('Dis-Chem'), 'dischem.co.za')
  assert.equal(shopNamed('https://www.game.co.za/'), 'game.co.za')
  assert.equal(shopNamed('takealot.example'), null)
  assert.equal(shopNamed('Some Shop'), null)
})
