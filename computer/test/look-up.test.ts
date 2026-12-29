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

  test('a shop whose search is broken does not count as a shop that has nothing', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-broken': path => path.startsWith('/find') ? '<h1>0 results for sandwich</h1><p>Something went wrong</p><button>Retry</button>' : '<form action="/find"><input type=search name=q></form>' }
    const look = { shops: [at('pretend-broken')], items: ['sandwich'] }
    office.world.think = script({ do: [['shop_find', look], ['shop_find', { ...look, max_calories: 1000 }]] })
    await office.run(office.job()).work()
    const found = results(office.world.asked.at(-1)!)
    for (const text of found) assert.match(text, /COULD NOT CHECK.*pretend-broken\.localhost says that something went wrong on its side/)
    assert.equal(found.length, 2)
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

  test('food under a number of calories: the labels are read, not guessed', () => inOffice(async (office, at) => {
    // Labels the way real shops write them: in the page, in a table, in a script, twice over, and not at all.
    const pages: Record<string, [name: string, page: string]> = {
      pie: ['Cottage Pie 350g', '<b>Per 100g/ml</b><ul><li>Energy: 532kJ<li>Protein: 5.8g</ul>'],
      curry: ['Butter Chicken 300g', '<table><tr><td>Per 100 g</td></tr><tr><td>Energy (kJ)</td><td>736</td></tr></table>'],
      family: ['Family Lasagne 1kg', String.raw`<script>self.data = "\u003cb\u003ePer 100g/ml\u003c/b\u003e\n\u003cli\u003eEnergy: 700kJ\n"</script>`],
      wrap: ['Chicken Wrap 200g', '<p>Full of Energy 500 for your day</p>'],
      two: ['Mystery Meal 300g', '<p>Per 100g Energy: 300kJ</p><p>You may also like: Per 100g Energy: 900kJ</p>'],
    }
    office.world.sites = { 'pretend-deli': path => {
      const page = pages[path.split('/')[2] ?? '']
      return page ? `<h1>${page[0]}</h1>${page[1]}` : path.startsWith('/find') ? Object.entries(pages).map(([id, [name]]) => card(id, name, 'R64<sup> .99</sup>')).join('') : '<form action="/find"><input type=search name=q></form>'
    } }
    office.world.think = script({ do: [['shop_find', { shops: [at('pretend-deli')], items: ['ready meal'], max_calories: 1000 }]] })
    await office.run(office.job()).work()
    const [found = ''] = results(office.world.asked.at(-1)!)
    assert.match(found, /\[p\d+\] Cottage Pie 350g, R64\.99, 445 calories \(532 kJ per 100 g\), http.*\/p\/pie/)
    assert.match(found, /Butter Chicken 300g, R64\.99, 528 calories/)
    assert.match(found, /Too many calories: Family Lasagne 1kg \(1673\)/)
    assert.match(found, /Without a label, so never say how many calories these have:\n {2}\[p\d+\] Chicken Wrap 200g.*\n {2}\[p\d+\] Mystery Meal 300g/)
  }))

  test('one shop with a meal that fits is enough, and nobody waits for the slow one', () => inOffice(async (office, at) => {
    const label = '<p>Per 100g</p><p>Energy: 500kJ</p>'
    office.world.sites = {
      'pretend-deli': path => path.startsWith('/p/') ? label : path.startsWith('/find') ? `${card('pie', 'Cottage Pie 350g', 'SAVE R15 R64.99')}${card('stew', 'Beef Stew 300g', 'BUY 2 FOR R120 R74.99')}${card('soup', 'Tomato Soup 400g', 'R39.99 Out of stock')}` : '<form action="/find"><input type=search name=q></form>',
      'pretend-slow': async () => { await new Promise(resolve => setTimeout(resolve, 9_000)); return '' },
    }
    office.desk.env.pageSeconds = 15
    office.desk.shops.learnSearch('oat milk', `${at('pretend-deli')}/find?q=oat+milk`)
    office.world.think = script({ do: [['shop_find', { shops: [at('pretend-slow'), at('pretend-deli')], items: ['ready meal', 'cottage pie'], max_calories: 1000 }]] })
    const took = await seconds(office.run(office.job()).work())
    const [found = ''] = results(office.world.asked.at(-1)!)
    assert.ok(took < 6, `it took ${took} s`)
    assert.match(found, /Cottage Pie 350g, R64\.99, 418 calories.*\/p\/pie/)
    assert.match(found, /Beef Stew 300g, R74\.99, 359 calories/)
    assert.doesNotMatch(found, /Tomato Soup/, 'what is sold out cannot be eaten')
    assert.equal(found.match(/Cottage Pie 350g/g)?.length, 1, 'nothing is listed twice')
    assert.match(found, /pretend-slow\.localhost: not waited for, because pretend-deli\.localhost already had enough\./)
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
