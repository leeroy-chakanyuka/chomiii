// Looking things up has to be quick, whatever the web does: a shop that never
// answers, a page that is mostly menu, a model that never stops looking.
import assert from 'node:assert/strict'
import dns from 'node:dns'
import { describe, test } from 'node:test'
import type { Think } from '../demo/world.ts'
import { squeeze } from '../src/browser.ts'
import { Model, untracked, type Message } from '../src/model.ts'
import { pageInWords, readPlain } from '../src/read.ts'
import type { Hit } from '../src/search.ts'
import { shopNamed } from '../src/shops.ts'
import { openOffice, type Office } from './office.ts'

// A browser knows that every name under .localhost is this computer. Node does not everywhere, and a proxy never does.
process.env.NO_PROXY = `${process.env.NO_PROXY ?? process.env.no_proxy ?? ''},.localhost`
const lookup = dns.lookup as unknown as (name: string, ...rest: unknown[]) => void
Object.assign(dns, { lookup: (name: string, ...rest: unknown[]) => lookup(name.endsWith('.localhost') ? '127.0.0.1' : name, ...rest) })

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
/** Gives the pretend model a search service, like the one that comes with DeepSeek. */
function serve(office: Office, knows: (words: string) => Hit[]): string[] {
  const model = office.desk.model, asked: string[] = []
  office.desk.model = () => {
    const mind = model()
    Object.defineProperty(mind, 'searches', { value: true })
    mind.search = async (words: string) => { asked.push(words); return knows(words) }
    return mind
  }
  return asked
}
/** Every page a browser opens, to show that there were none. */
function opened(office: Office): string[] {
  const pages: string[] = [], { browsers } = office.desk
  for (const name of ['products', 'searchedAt', 'hits'] as const) {
    const real = browsers[name].bind(browsers) as (...args: unknown[]) => Promise<never>
    Object.assign(browsers, { [name]: (...args: unknown[]) => { pages.push(`${name} ${String(args[1])}`); return real(...args) } })
  }
  return pages
}
/** A PDF with one line of words on each page, as small as the format allows. */
function pdf(pages: string[]): Uint8Array {
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_line, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for (const [index, line] of pages.entries()) {
    const drawn = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`
    parts.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`, `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`)
  }
  let file = '%PDF-1.4\n'
  const starts = parts.map((part, index) => { const start = file.length; file += `${index + 1} 0 obj\n${part}\nendobj\n`; return start })
  return new TextEncoder().encode(`${file}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${starts.map(start => `${String(start).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`)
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

  test('with a search service six shops are compared at once, and no browser is opened', () => inOffice(async (office) => {
    const shop = (words: string) => words.split('site:')[1]!
    const asked = serve(office, words => [
      { title: `Bright Kettle 1.7L at ${shop(words)}`, address: `https://www.${shop(words)}/bright-kettle`, about: 'In stock. R 399.00' },
      { title: 'Garden Hose', address: `https://www.${shop(words)}/hose`, about: 'R 99' }, { title: 'Bright Kettle elsewhere', address: 'https://other.example/kettle', about: 'R 1' }])
    const pages = opened(office), shops = ['one.example', 'two.example', 'three.example', 'four.example', 'five.example', 'six.example']
    office.world.think = script({ do: [['shop_find', { shops, items: ['kettle'] }]] })
    const took = await seconds(office.run(office.job()).work()), [found = ''] = results(office.world.asked.at(-1)!)
    assert.equal(asked.length, 6)
    for (const name of shops) assert.match(found, new RegExp(`kettle, at ${name}:\\n {2}From a search[^\\n]*\\n {2}- Bright Kettle 1.7L at ${name}, https://www.${name}/bright-kettle\\n {4}In stock. R 399.00`))
    assert.doesNotMatch(found, /Garden Hose|other\.example/)
    assert.deepEqual(pages, [])
    assert.ok(took < 3, `it took ${took} s`)
  }))

  test('when a shop keeps search services out, a price tracker that names the shop and a price will do', () => inOffice(async (office) => {
    const asked = serve(office, words => words.includes('site:') ? [] : [
      { title: 'Bright Kettle price history', address: 'https://tracker.example/bright-kettle', about: 'R 530.00 at Bigshop on 12 December' },
      { title: 'Bright Kettle at another shop', address: 'https://tracker.example/another', about: 'R 1 at Smallshop' }, { title: 'Bright Kettle on Bigshop, a review', address: 'https://words.example/review', about: 'We like it' }])
    const pages = opened(office)
    office.world.think = script({ do: [['shop_find', { shops: ['bigshop.example', 'one.example', 'two.example'], items: ['kettle'] }]] })
    await office.run(office.job()).work()
    const [found = ''] = results(office.world.asked.at(-1)!)
    assert.ok(asked.includes('kettle bigshop price'), asked.join(' | '))
    assert.match(found, /kettle, at bigshop\.example:\n {2}From a search, not from the shop itself[^\n]*\n {2}- Bright Kettle price history, https:\/\/tracker\.example\/bright-kettle\n {4}R 530\.00 at Bigshop on 12 December/)
    assert.doesNotMatch(found, /Smallshop|We like it/)
    assert.deepEqual(pages, [])
  }))

  test('a shop that never finishes loading does not cost the owner what the others said, and its page is closed', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-good': () => card('kettle', 'Bright Kettle', 'R 399'), 'pretend-stuck': () => '<p>Loading</p><script>setInterval(() => fetch("/more"), 50)</script>' }
    for (const name of ['pretend-good', 'pretend-stuck']) office.desk.shops.learnAddress(`${name}.localhost`, `${at(name)}/find?q={words}`)
    serve(office, () => [])
    office.world.think = script({ do: [['shop_find', { shops: [at('pretend-stuck'), at('pretend-good')], items: ['kettle'] }]] })
    const took = await seconds(office.run(office.job()).work()), [found = ''] = results(office.world.asked.at(-1)!)
    assert.match(found, /Bright Kettle, R 399/)
    assert.match(found, /pretend-stuck\.localhost:\n {2}COULD NOT CHECK THE SHOP ITSELF: it was still loading when the time was up/)
    assert.equal([...office.steps.values()][0]?.state, 'done')
    assert.ok(took < 9, `it took ${took} s`)
  }))

  test('a page that says "one moment" and sends you on by itself is waited for', () => inOffice(async (office, at) => {
    let visits = 0
    const story = 'The grant is paid from the fifth of the month at any post office. '.repeat(8)
    office.world.sites = { 'pretend-moment': () => visits++ ? `<h1>Payment dates</h1><p>${story}</p>` : '<p>One moment, please...</p><script>setTimeout(() => location.reload(), 3500)</script>' }
    office.world.think = script({ do: [['web_read', { addresses: [at('pretend-moment')] }]] })
    await office.run(office.job()).work()
    assert.match(results(office.world.asked.at(-1)!)[0] ?? '', /Payment dates[^]*The grant is paid from the fifth/)
  }))

  test('a long page gives up the lines that were asked for, however far down they are', () => inOffice(async (office, at) => {
    const filler = (about: string) => Array.from({ length: 150 }, (_none, index) => `<p>${about} number ${index} has nothing to do with it and goes on for a while to fill the page.</p>`).join('')
    office.world.sites = { 'pretend-routers': () => `<h1>Router logins</h1>${filler('Router model')}<p>Archer C6: the login is admin and the password is admin.</p>${filler('Another model')}` }
    const addresses = [at('pretend-routers')]
    office.world.think = script({ do: [['web_read', { addresses }]] }, { do: [['web_read', { addresses, find: 'Archer C6 password' }]] }, { do: [['web_read', { addresses, find: 'Huawei B315' }]] })
    await office.run(office.job()).work()
    const [plain = '', found = '', none = ''] = results(office.world.asked.at(-1)!)
    assert.doesNotMatch(plain, /Archer C6/)
    assert.match(found, /Router logins[^]*\[Further down the page, the lines that mention "Archer C6 password":\][^]*Archer C6: the login is admin and the password is admin\./)
    assert.ok(found.length < 11_000, 'still cut to size')
    assert.match(none, /Nothing further down it mentions "Huawei B315"/)
  }))

  test('a PDF is read in words, a few pages at a time, and its address says where to read on', () => inOffice(async (office, at) => {
    const fees = pdf(['Plan A costs R100 a month for one person.', 'Plan B costs R200 a month for one person.', 'Plan C costs R300 a month for one person.'])
    office.world.sites = { 'pretend-fees': () => ({ file: fees, type: 'application/pdf' }), 'pretend-scan': () => ({ file: pdf(['']), type: 'application/pdf' }) }
    const address = `${at('pretend-fees')}/fees-2027.pdf`
    office.world.think = script({ do: [['web_read', { addresses: [address, `${address}#page=3`, `${at('pretend-scan')}/scan.pdf`] }]] }, { do: [['browser_open', { url: address }]] })
    let tabs = 0
    const real = office.desk.browsers as unknown as { aside(tab: unknown): Promise<unknown> }, aside = real.aside.bind(real)
    real.aside = tab => { tabs++; return aside(tab) }
    await office.run(office.job()).work()
    const [read = '', inBrowser = ''] = results(office.world.asked.at(-1)!)
    const [whole = '', last = '', scan = ''] = read.split(/\n\n(?=<outside|http)/)
    assert.match(whole, /\[Page 1 of 3\]\nPlan A costs R100[^]*\[Page 3 of 3\]\nPlan C costs R300/)
    assert.doesNotMatch(last, /Plan A|Plan B/)
    assert.match(last, /\[Page 3 of 3\]\nPlan C costs R300/)
    assert.match(scan, /COULD NOT CHECK: .*gave a PDF with no words in it, only pictures/)
    assert.match(inBrowser, /Plan A costs R100/, 'a browser nobody looks at shows a PDF as an empty page')
    assert.equal(tabs, 0, 'no tab is needed for a PDF')
    const first = await readPlain(address, { signal: new AbortController().signal, privateNetwork: true, most: 30 })
    assert.doesNotMatch(first!.text, /Plan B/)
    assert.match(first!.text, /To read on from page 2, add #page=2 to its address\.\]$/)
  }))

  test('a page that says it all in its own text is read without the browser, and one that builds itself is not', () => inOffice(async (office, at) => {
    const story = 'Our kitchen is open until ten at night. '.repeat(30)
    office.world.sites = {
      'pretend-plain': () => `<nav><a href="/a">Menu</a></nav><main><h1>Hours &amp; prices</h1><p>${story}</p><a href="/order">Order here</a></main>`,
      'pretend-script': () => `<div id=root></div><script>root.innerHTML = '<h1>Drawn later</h1>'</script>`,
    }
    office.world.think = script({ do: [['web_read', { addresses: [at('pretend-plain'), at('pretend-script')] }]] })
    let tabs = 0
    const real = office.desk.browsers as unknown as { aside(tab: unknown): Promise<unknown> }, aside = real.aside.bind(real)
    real.aside = tab => { tabs++; return aside(tab) }
    await office.run(office.job()).work()
    const [found = ''] = results(office.world.asked.at(-1)!)
    assert.match(found, /Hours & prices\nOur kitchen is open until ten/)
    assert.match(found, /\[Order here\]\(http[^)]+\/order\)/)
    assert.match(found, /Drawn later/)
    assert.equal(tabs, 1, 'only the page that builds itself needs a tab')
  }))

  test('a timetable read without the browser comes with a warning about the clock', () => inOffice(async (office, at) => {
    const story = 'Every match of the season in one long list. '.repeat(20)
    office.world.sites = {
      'pretend-matches': () => `<main><h1>Fixtures</h1><p>Sundowns v Pirates 17:30</p><p>Chiefs v City 13:30</p><p>Milford v Gallants 16:00</p><p>${story}</p></main>`,
      'pretend-hours': () => `<main><h1>Hours</h1><p>Open 9:00 to 18:00</p><p>${story}</p></main>`,
    }
    office.world.think = script({ do: [['web_read', { addresses: [at('pretend-matches')] }]] }, { do: [['web_read', { addresses: [at('pretend-hours')] }]] })
    await office.run(office.job()).work()
    const [matches = '', hours = ''] = results(office.world.asked.at(-1)!)
    assert.match(matches, /may be in another time zone[^\n]+browser_open the same page/)
    assert.match(matches, /Sundowns v Pirates 17:30/)
    assert.doesNotMatch(hours, /time zone/)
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

  test('a page that answers is not shut because its www twin hangs', () => inOffice(async (office, at) => {
    office.world.sites = { 'pretend-twin': () => `<h1>Grant status</h1><p>${'If it was declined, you may appeal within ninety days. '.repeat(12)}</p>`, www: never }
    const twin = at('pretend-twin')
    office.world.think = script({ do: [['web_read', { addresses: [twin, twin.replace('//', '//www.')] }]] }, { do: [['web_read', { addresses: [`${twin}/#appeal`] }]] })
    await office.run(office.job()).work()
    const [both = '', again = ''] = results(office.world.asked.at(-1)!)
    assert.match(both, /COULD NOT CHECK: pretend-twin\.localhost did not answer a quick read within/)
    assert.match(again, /Grant status\nIf it was declined/)
  }))

  test('a page too slow for the quick read may still be opened in the browser', () => inOffice(async (office, at) => {
    let asked = 0
    office.world.sites = { 'pretend-heavy': () => asked++ ? '<h1>Data bundles</h1><p>One gigabyte for thirty days costs R85.</p>' : never() }
    const page = at('pretend-heavy')
    office.world.think = script({ do: [['web_read', { addresses: [page] }]] }, { do: [['web_read', { addresses: [page] }]] }, { do: [['browser_open', { url: page }]] })
    await office.run(office.job()).work()
    const [first = '', again = '', opened = ''] = results(office.world.asked.at(-1)!)
    assert.match(first, /did not answer a quick read within 1 seconds\. browser_open may still get it/)
    assert.match(again, /did not answer a moment ago/, 'the quick read is not repeated')
    assert.match(opened, /One gigabyte for thirty days costs R85/)
  }))

  test('a guessed address that is not there brings back the pages the site does have', () => inOffice(async (office, at) => {
    const front = `<h1>Pretend Mobile</h1><nav><a href="/shop/prepaid/data-bundles">Prepaid data bundles</a> <a href="/shop/contracts">Contracts</a> <a href="/help/coverage-map">Coverage map</a> <a href="/about">About us</a> <a href="/stores">Find a store</a></nav><p>${'Welcome to Pretend Mobile. '.repeat(30)}</p>`
    office.world.sites = { 'pretend-mobile': path => path === '/' ? front : path === '/shop/prepaid/data-bundles' ? `<h1>Prepaid data bundles</h1><p>${'One gigabyte for thirty days costs R85. '.repeat(15)}</p>` : { missing: '<h1>This page no longer exists.</h1>' } }
    const site = at('pretend-mobile')
    office.world.think = script({ do: [['web_read', { addresses: [`${site}/home/data-bundles`] }]] }, { do: [['web_read', { addresses: [`${site}/home/roaming`] }]] })
    await office.run(office.job()).work()
    const [close = '', far = ''] = results(office.world.asked.at(-1)!)
    assert.match(close, /has no such page\. Do not guess another address\. Pages it does have that come close:\n {2}- Prepaid data bundles: http:\/\/pretend-mobile\.localhost:\d+\/shop\/prepaid\/data-bundles/)
    assert.doesNotMatch(close, /About us/)
    assert.match(far, /Pages it does have:\n {2}- Prepaid data bundles: [^\n]+\n {2}- Contracts: /, 'nothing close, so the menu')
  }))

  test('a page that only says "not found" in words counts as not there, read plainly or in the browser', () => inOffice(async (office, at) => {
    const menu = '<nav><a href="/cover/funeral-plans">Funeral plans</a> <a href="/cover/life">Life cover</a> <a href="/branches">Branches</a></nav>'
    office.world.sites = {
      'pretend-wordy': path => path.startsWith('/cover/') ? `<h1>Funeral plans</h1><p>${'Cover from R55 a month. '.repeat(30)}</p>` : `<title>Pretend Cover</title>${menu}<main><h1>Oops! That page can't be found.</h1><p>${'Try the menu, or search the site. '.repeat(20)}</p></main>`,
      'pretend-scripted': path => path.startsWith('/cover/') ? '<h1>Funeral plans</h1>' : `${menu}<h2>This page no longer exists.</h2><script>document.title = 'Pretend Cover'</script>`,
    }
    office.world.think = script({ do: [['web_read', { addresses: [`${at('pretend-wordy')}/funeral-cover`, `${at('pretend-scripted')}/funeral-cover`] }]] })
    await office.run(office.job()).work()
    const [both = ''] = results(office.world.asked.at(-1)!)
    assert.match(both, /pretend-wordy\.localhost has no such page\. Do not guess another address\. Pages it does have that come close:\n {2}- Funeral plans: http:\/\/pretend-wordy\.localhost:\d+\/cover\/funeral-plans\n {2}- Life cover: /)
    assert.match(both, /pretend-scripted\.localhost has no such page\. Do not guess another address\. Pages it does have that come close:\n {2}- Funeral plans: http:\/\/pretend-scripted\.localhost:\d+\/cover\/funeral-plans/)
  }))

  test('a page that comes back empty is called empty, and one that is slow to draw itself gets a moment', () => inOffice(async (office, at) => {
    office.world.sites = {
      'pretend-bare': () => '<title>TAB</title><div id="app"></div>',
      'pretend-late': () => `<title>Races</title><div id="app"></div><script>setTimeout(() => { document.getElementById('app').innerHTML = '<h1>Today at Greyville</h1><p>${'Race 4 is off at 14:55. '.repeat(12)}</p>' }, 1500)</script>`,
    }
    office.world.think = script({ do: [['web_read', { addresses: [at('pretend-bare'), at('pretend-late')] }]] })
    await office.run(office.job()).work()
    const [both = ''] = results(office.world.asked.at(-1)!)
    assert.match(both, /COULD NOT CHECK: pretend-bare\.localhost showed an empty page here\./)
    assert.match(both, /Today at Greyville[^]*Race 4 is off at 14:55/)
  }))

  test('on a long page that is open, the words to find bring back their lines without scrolling', () => inOffice(async (office, at) => {
    const rows = (from: number) => Array.from({ length: 400 }, (_, index) => `<tr><td>${from + index}</td><td>Club number ${from + index}</td><td>${index % 9} points</td></tr>`).join('')
    office.world.sites = { 'pretend-table': () => `<h1>The log</h1><table>${rows(1)}<tr><td>401</td><td>Sandton Rovers</td><td><button>87 points</button></td></tr>${rows(402)}</table>` }
    office.world.think = script({ do: [['browser_open', { url: at('pretend-table') }]] }, { do: [['browser_read', { find: 'Sandton Rovers' }]] })
    await office.run(office.job()).work()
    const [first = '', second = ''] = results(office.world.asked.at(-1)!)
    assert.doesNotMatch(first, /Sandton Rovers/, 'the page is too long for the first part to reach it')
    assert.match(second, /lines that mention "Sandton Rovers"[^]*Sandton Rovers[^]*button "87 points" \[ref=e\d+\]/)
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
    assert.match(office.ended[0]!.text, /ran out of time[\s\S]*\[Console Slim\]\(http[^)]+\), R 12,499/)
    assert.ok(took < 10, `it took ${took} s`)
  }, { lookSeconds: 3 }))

  test('an answer that was half written when the time ran out is kept', () => inOffice(async office => {
    const half = 'Get the Bright Kettle at Pretend Shop for R 399. It holds 1.7 litres and switches itself off, and it is the cheapest of the three.'
    const model = office.desk.model
    office.desk.model = () => {
      const mind = model()
      mind.next = ((_messages: unknown, _tools: unknown, signal: AbortSignal, _name: unknown, speak?: (words: string) => void) => { speak?.(half); return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error))) }) as Model['next']
      return mind
    }
    await office.run(office.job()).work()
    assert.ok(office.ended[0]?.text.startsWith(`${half}...`), office.ended[0]?.text)
    assert.match(office.ended[0]!.text, /carry on/)
  }, { lookSeconds: 1 }))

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

  test('a list that loads its next rows only when scrolled is scrolled on before "nothing further down" is said', () => inOffice(async (office, at) => {
    const row = (day: string, index: number) => `<li><a href="/game/${day}-${index}">${day} game number ${index}: Home Town ${index} against Away City ${index}, kick-off at 15:00</a></li>`
    office.world.sites = { 'pretend-odds': () => `<h1>Football</h1><ul id=list>${Array.from({ length: 400 }, (_none, index) => row('Friday', index)).join('')}</ul>
      <script>let loaded = 0; addEventListener('scroll', () => { if (loaded++ < 2) document.getElementById('list').insertAdjacentHTML('beforeend', ${JSON.stringify(Array.from({ length: 30 }, (_none, index) => row('Saturday', index)).join(''))}) })</script>` }
    office.world.think = script({ do: [['browser_open', { url: at('pretend-odds') }]] }, { do: [['browser_read', { find: 'Saturday' }]] }, { say: 'Read.' })
    await office.run(office.job({ goal: 'what football is on pretend odds on saturday' })).work()
    const [first, second] = results(office.world.asked.at(-1)!)
    assert.doesNotMatch(first!, /Saturday game/)
    assert.match(second!, /Further down the page, the lines that mention "Saturday":[^]*Saturday game number 0: Home Town 0 against Away City 0/)
    assert.doesNotMatch(second!, /Nothing further down/)
  }))

  test('a price that only a search quoted is read on the named site itself before the answer', () => inOffice(async (office, at) => {
    office.world.sites = {
      'pretend-cars': path => path.startsWith('/prices') ? `<h1>Prices</h1><p>${'The Runabout starts from R 252 200 on the road. '.repeat(8)}</p>` : `<h1>Our cars</h1><p>${'The Runabout is our small car, with five seats. '.repeat(8)}</p>`,
      'pretend-search': () => `<ol><li><h2><a href="/go?uddg=${encodeURIComponent('https://dealers.example/runabout')}">Runabout deals</a></h2><p>Runabout from R 249 900 this month</p></li></ol>`,
    }
    office.desk.env.searchEngines = [`${at('pretend-search')}/?q={words}`]
    office.world.think = messages => {
      const told = messages.some(message => message.role === 'user' && /gives R249,900, but no page of pretend-cars\.localhost that you read shows it: it is from a search result/.test(message.content ?? ''))
      if (!messages.some(message => message.role === 'assistant')) return { do: [['web_search', { queries: ['runabout price'] }], ['web_read', { addresses: [at('pretend-cars')] }]] }
      return told && results(messages).length < 3 ? { do: [['web_read', { addresses: [`${at('pretend-cars')}/prices`] }]] } : { say: told ? 'On Pretend Cars the Runabout starts from R252,200.' : 'On Pretend Cars the Runabout starts from R249,900.' }
    }
    const run = office.run(office.job({ goal: 'what does a runabout start from on pretend cars' }))
    await run.work()
    assert.equal(office.ended.at(-1)?.text, 'On Pretend Cars the Runabout starts from R252,200.')
    assert.deepEqual(run.sentBack, ['R249,900 not on pretend-cars.localhost'])
  }))

  test('a site the owner pointed at, that a search only quoted, is read itself before the answer', () => inOffice(async (office, at) => {
    office.world.sites = {
      'pretend-ads': () => `<h1>Fridges</h1><p>${'Defy 300 litre fridge, R 1,900, Randburg. '.repeat(12)}</p>`,
      'pretend-search': () => `<ol><li><h2><a href="/go?uddg=${encodeURIComponent(`${at('pretend-ads')}/fridges`)}">Fridges for sale</a></h2><p>Second hand fridges from R 1,500</p></li></ol>`,
    }
    office.desk.env.searchEngines = [`${at('pretend-search')}/?q={words}`]
    office.world.think = messages => {
      const told = messages.some(message => message.role === 'user' && /You have not opened pretend-ads\.localhost itself/.test(message.content ?? ''))
      if (!messages.some(message => message.role === 'assistant')) return { do: [['web_search', { queries: ['second hand fridge'] }]] }
      return told && results(messages).length < 2 ? { do: [['web_read', { addresses: [`${at('pretend-ads')}/fridges`] }]] } : { say: told ? 'A Defy for R 1,900.' : 'From R 1,500.' }
    }
    await office.run(office.job({ goal: 'find me a second hand fridge on pretend ads' })).work()
    assert.equal(office.ended.at(-1)?.text, 'A Defy for R 1,900.')
    assert.match(results(office.world.asked.at(-1)!).at(-1)!, /Defy 300 litre fridge/)
    // Asked without pointing at a site, the same search is answered as it is.
    await office.run(office.job({ goal: 'find me a second hand fridge' })).work()
    assert.equal(office.ended.at(-1)?.text, 'From R 1,500.')
  }))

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
  assert.equal(shopNamed('mrdfood.com'), 'mrd.com')
  assert.equal(shopNamed('debonairs.co.za'), 'debonairspizza.co.za')
  assert.equal(shopNamed('KFC'), 'order.kfc.co.za')
  assert.equal(shopNamed('amazon.com'), null, 'the American shop is another shop')
  assert.equal(shopNamed('takealot.example'), null)
  assert.equal(shopNamed('Some Shop'), null)
})

test('a page in words keeps its links and what it sells, and leaves out the rest', () => {
  const { title, text, facts } = pageInWords(`<head><title>Kettles &ndash; Shop</title></head><body><header><a href="/x">Skip me</a></header><script>var hidden = 1</script>
    <script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Bright Kettle","offers":{"price":"399.00","priceCurrency":"ZAR","availability":"https://schema.org/OutOfStock"}}]}</script>
    <table><tr><td>Monday</td><td>09:00&nbsp;to 21:00</td></tr></table><p>See <a data-x="a > b" href='/more?a=1&amp;b=2'><b>more</b> kettles</a></p></body>`, 'https://shop.example/kettles')
  assert.equal(title, 'Kettles - Shop')
  assert.equal(text, 'Monday | 09:00 to 21:00\nSee [more kettles](https://shop.example/more?a=1&b=2)')
  assert.deepEqual(facts, ['Bright Kettle, ZAR 399.00, SOLD OUT'])
})

test('links lose the parts that only say where somebody came from', () => {
  assert.equal(untracked('https://www.shop.example/p/1?pid=7&utm_source=x&__cf_chl_rt_tk=y#2'), 'https://www.shop.example/p/1?pid=7')
  assert.equal(untracked('https://www.amazon.co.za/Kettle/dp/B0C5/ref=zg_bs_g_1'), 'https://www.amazon.co.za/Kettle/dp/B0C5')
})
