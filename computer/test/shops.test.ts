import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { market, type Goods, type Sale } from '../demo/market.ts'
import type { Think } from '../demo/world.ts'
import { inWords } from '../src/browser.ts'
import { Store } from '../src/config.ts'
import { packCalories, shortest, Shops } from '../src/shops.ts'
import { openOffice, type Office } from './office.ts'

test('an element is found again by its words, not its number', () => {
  const page = `- generic [ref=f2e1]:
  - button "Add" [ref=f2e2]
  - button "Add" [ref=f2e3]
  - iframe [ref=f2e4]:
    - button "Add" [ref=f3e1]
  - button "Add" [ref=f2e5]
  - 'button "Say \\"hi\\": now" [ref=f2e6]'`
  assert.deepEqual(inWords(page, 'f2e3'), { role: 'button', name: 'Add', nth: 1 })
  assert.deepEqual(inWords(page, 'f2e5'), { role: 'button', name: 'Add', nth: 2 })
  assert.deepEqual(inWords(page, 'f2e6'), { role: 'button', name: 'Say "hi": now', nth: 0 })
  assert.equal(inWords(page, 'f3e1'), null)
  assert.equal(inWords(page, 'f2e1'), null)
})

test('how to search a shop is learned from its address', () => {
  const shops = new Shops(new Store(mkdtempSync(path.join(tmpdir(), 'chomiii-shops-'))))
  assert.equal(shops.searchAddress('checkers.co.za', 'oat milk'), 'https://www.checkers.co.za/search?Search=oat%20milk')
  assert.equal(shops.searchAddress('shop.example', 'tea'), null)
  shops.learnSearch('oat milk', 'https://www.shop.example/find?q=oat+milk&page=1')
  assert.equal(shops.searchAddress('shop.example', 'tea'), 'https://www.shop.example/find?q={words}'.replace('{words}', 'tea'))
  shops.learnSearch('oat milk', 'https://other.example/s/oat%20milk')
  assert.equal(shops.searchAddress('other.example', 'green tea'), 'https://other.example/s/green%20tea')
  shops.learnSearch('oat milk', 'https://third.example/home')
  assert.equal(shops.searchAddress('third.example', 'tea'), null)
})

test('pages that were only passed through are left out', () => {
  const open = (url: string) => ({ act: 'open' as const, url })
  assert.deepEqual(shortest([open('a'), open('b'), { act: 'back' }, open('c')]), [open('b'), { act: 'back' }, open('c')])
})

test('the calories in a whole pack come from its label and its size', () => {
  assert.equal(packCalories('Cottage Pie 350g', 532), 445)
  assert.equal(packCalories('Family Lasagne 1.2 kg', 600), 1721)
  assert.equal(packCalories('Yoghurt Drink 6 x 100ml', 300), 430)
  // Without a size nothing can be worked out, and a guess is worse than nothing.
  assert.equal(packCalories('Broccoli Salad Per kg', 200), null)
  assert.equal(packCalories('Sushi Combo 4 (11 Piece)', 700), null)
})

describe('ordering the same again', { timeout: 60_000 }, () => {
  const place = (messages: Parameters<Think>[0], label: string) => messages.filter(message => message.role === 'tool').map(message => new RegExp(`(?:button|link) "${label}" \\[ref=(\\w+)\\]`).exec(message.content ?? '')?.[1]).findLast(Boolean) ?? 'e0'
  /** Buys the usual once, the long way, and then asks for it again. */
  async function twice(between: (office: Office) => void, check: (office: Office, results: string[]) => void): Promise<void> {
    const office = await openOffice()
    try {
      const shop = office.world.shop
      const first: Think[] = [
        () => ({ do: [['ask_to_buy', { question: 'The usual?', site: shop, max_total: 250, currency: 'ZAR' }]] }),
        messages => ({ do: [['browser_click', { ref: place(messages, 'Reorder the usual'), what: 'Reorder' }]] }),
        messages => ({ do: [['pay', { ref: place(messages, 'Place order'), what: 'butter chicken', total: 189, currency: 'ZAR' }]] })]
      const turn = (messages: Parameters<Think>[0]) => messages.filter(message => message.role === 'assistant').length
      office.world.think = (messages, tools) => first[turn(messages)]?.(messages, tools) ?? { say: 'Ordered.' }
      await office.run(office.job()).work()
      assert.equal(office.world.orders, 1, office.ended[0]?.text)
      between(office)
      office.world.think = messages => turn(messages) ? { say: 'Ordered again.' }
        : { do: [['buy_again', { order: /\[(\w+)\] butter chicken, from/.exec(messages[0]!.content ?? '')?.[1] ?? '', question: 'The usual again?', max_total: 250, currency: 'ZAR' }]] }
      await office.run(office.job({ id: '00000000-0000-4000-8000-000000000002' })).work()
      check(office, office.world.asked.at(-1)!.filter(message => message.role === 'tool').map(message => message.content ?? ''))
    } finally { await office.close() }
  }

  test('one yes, and no thinking in between', () => twice(() => {}, (office, results) => {
    assert.equal(office.world.orders, 2, results.join('\n'))
    assert.match(results[0]!, /Order placed/)
    assert.equal(office.asks.filter(ask => ask.kind === 'spend').length, 2)
  }))

  test('a no buys nothing', () => twice(office => { office.owner = () => 'denied' }, (office, results) => {
    assert.equal(office.world.orders, 1)
    assert.match(results[0]!, /owner said no/)
  }))
})

describe('a whole list at once', { timeout: 60_000 }, () => {
  async function shop(options: { goods?: Goods[]; address?: boolean }, wanted: string[], pick: (found: string) => { id: string; quantity: number }[]): Promise<{ office: Office; sales: Sale[]; results: string[] }> {
    const office = await openOffice(), sales: Sale[] = []
    const at = `http://pretend-market.localhost:${new URL(office.world.url).port}`
    office.world.sites['pretend-market'] = market(sales, { page: 20, shelf: 40, add: 20, picture: 50 }, options)
    // As if its search box had been used before.
    office.desk.shops.learnSearch('oat milk', `${at}/search?q=oat+milk`)
    const last = (messages: Parameters<Think>[0]) => messages.at(-1)!.content ?? ''
    const turns: Think[] = [
      () => ({ do: [['shop_find', { shops: [at], items: wanted }]] }),
      messages => ({ do: [['basket_add', { items: pick(last(messages)) }]] })]
    office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]?.(messages, tools) ?? { say: 'Ready.' }
    await office.run(office.job()).work()
    return { office, sales, results: office.world.asked.at(-1)!.filter(message => message.role === 'tool').map(message => message.content ?? '') }
  }
  const idOf = (found: string, name: string) => new RegExp(`\\[(p\\d+)\\] ${name}`).exec(found)?.[1] ?? name

  test('found, priced and in the basket', async () => {
    const { office, results } = await shop({}, ['oat milk', 'eggs', 'unicorns'], found => [{ id: idOf(found, 'Okay Oat Milk 1L'), quantity: 2 }, { id: idOf(found, 'Large Eggs 6 Pack'), quantity: 1 }])
    try {
      assert.match(results[0]!, /Okay Oat Milk 1L, R39\.99/)
      assert.match(results[0]!, /unicorns, at pretend-market\.localhost:\n {2}This shop has nothing/)
      assert.match(results[1]!, /2 x Okay Oat Milk 1L: added\n- 1 x Large Eggs 6 Pack: added/)
      assert.match(results[1]!, /2 x Okay Oat Milk 1L, R79\.98/)
      assert.match(results[1]!, /Subtotal R106\.97/)
    } finally { await office.close() }
  })

  test('with something picked for the till, the basket goes straight on to the last button, and stops there', async () => {
    const office = await openOffice(), sales: Sale[] = []
    try {
      const at = `http://pretend-market.localhost:${new URL(office.world.url).port}`
      office.world.sites['pretend-market'] = market(sales, { page: 20, shelf: 40, add: 20, picture: 50 })
      office.desk.shops.learnSearch('oat milk', `${at}/search?q=oat+milk`)
      const results = (messages: Parameters<Think>[0]) => messages.filter(message => message.role === 'tool').map(message => message.content ?? '')
      const turns: Think[] = [
        () => ({ do: [['shop_find', { shops: [at], items: ['oat milk'] }]] }),
        messages => ({ do: [['ask_to_buy', { question: 'Oat milk?', site: at, max_total: 100, currency: 'ZAR' }],
          ['basket_add', { items: [{ id: idOf(results(messages).at(-1)!, 'Okay Oat Milk 1L'), quantity: 1 }], till: ['home address'] }]] })]
      office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]?.(messages, tools) ?? { say: 'Ready.' }
      await office.run(office.job()).work()
      const basket = results(office.world.asked.at(-1)!).at(-1)!
      assert.match(basket, /1 x Okay Oat Milk 1L: added/)
      assert.match(basket, /This is the last page\..*use pay on "Place order" \[ref=\w+\]/)
      assert.match(basket, /Total R75\.99/)
      assert.equal(sales.length, 0, 'nothing is bought without pay')
    } finally { await office.close() }
  })

  test('asking for the same thing twice does not put it in the basket twice', async () => {
    const office = await openOffice(), sales: Sale[] = []
    try {
      const at = `http://pretend-market.localhost:${new URL(office.world.url).port}`
      office.world.sites['pretend-market'] = market(sales, { page: 20, shelf: 40, add: 20, picture: 50 })
      office.desk.shops.learnSearch('oat milk', `${at}/search?q=oat+milk`)
      const results = (messages: Parameters<Think>[0]) => messages.filter(message => message.role === 'tool').map(message => message.content ?? '')
      const put = (...wanted: [string, number][]): Think => messages => ({ do: [['basket_add', { items: wanted.map(([name, quantity]) => ({ id: idOf(results(messages)[0]!, name), quantity })) }]] })
      const turns: Think[] = [() => ({ do: [['shop_find', { shops: [at], items: ['oat milk', 'cheddar cheese'] }]] }),
        put(['Okay Oat Milk 1L', 1]), put(['Okay Oat Milk 1L', 1], ['Cheddar Cheese 400g', 1]), put(['Okay Oat Milk 1L', 3])]
      office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]?.(messages, tools) ?? { say: 'Ready.' }
      await office.run(office.job()).work()
      const [, , both = '', more = ''] = results(office.world.asked.at(-1)!)
      assert.match(both, /1 x Okay Oat Milk 1L: already in the basket/)
      assert.match(both, /1 x Okay Oat Milk 1L, R39\.99/)
      assert.match(both, /1 x Cheddar Cheese 400g, R74\.99/)
      assert.match(more, /3 x Okay Oat Milk 1L, /)
    } finally { await office.close() }
  })

  test('a shop that wants a sign-in first gets the owner, in one short line, and then the order goes on', async () => {
    const office = await openOffice(), options = { signIn: true }, sales: Sale[] = []
    try {
      const at = `http://pretend-market.localhost:${new URL(office.world.url).port}`
      office.world.sites['pretend-market'] = market(sales, { page: 20, shelf: 40, add: 20, picture: 50 }, options)
      office.desk.shops.learnSearch('oat milk', `${at}/search?q=oat+milk`)
      office.owner = ask => { if (ask.kind === 'takeover') options.signIn = false; return ask.kind === 'takeover' ? 'answered' : 'once' }
      const results = (messages: Parameters<Think>[0]) => messages.filter(message => message.role === 'tool').map(message => message.content ?? '')
      const add = (messages: Parameters<Think>[0]): ReturnType<Think> => ({ do: [['basket_add', { items: [{ id: idOf(results(messages)[0]!, 'Okay Oat Milk 1L'), quantity: 1 }], till: [] }]] })
      const turns: Think[] = [() => ({ do: [['shop_find', { shops: [at], items: ['oat milk'] }]] }), add, () => ({ do: [['hand_over', { why: 'Please sign in.' }]] }), add]
      office.world.think = (messages, tools) => turns[messages.filter(message => message.role === 'assistant').length]?.(messages, tools) ?? { say: 'Ready.' }
      await office.run(office.job()).work()
      const [, first = '', , second = ''] = results(office.world.asked.at(-1)!)
      assert.match(first, /The shop wants the owner to sign in first\. Use hand_over now, and then basket_add again\./)
      assert.ok(first.length < 500, `${first.length} letters`)
      assert.match(second, /This is the last page/)
    } finally { await office.close() }
  })

  test('a button behind a box that covers the page is not pushed at for long, and the box is named', async () => {
    const office = await openOffice(), tab = { chat: 'c' }
    try {
      const page = await office.desk.browsers.page(tab)
      await page.context().route('http://covered.localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<button>Add</button><dialog open role=dialog style="position:fixed;inset:0;width:100%;height:100%">Choose your store first <button>Sandton</button></dialog>' }))
      const seen = await office.desk.browsers.goto(tab, 'http://covered.localhost/'), from = performance.now()
      await assert.rejects(office.desk.browsers.click(tab, /button "Add" \[ref=(\w+)\]/.exec(seen.text)![1]!), /Something lies over the page and comes first: "Choose your store first Sandton"/)
      assert.ok(performance.now() - from < 6_000)
    } finally { await office.close() }
  })

  test('a card with one empty link over it, a brand to filter by and an advert in front, the way Takealot builds them', async () => {
    const office = await openOffice(), tab = { chat: 'c', run: 'r' }, asked: string[] = []
    const card = (id: number, name: string, price: string, extra = '') => `<article aria-labelledby=n${id}><a href="/${id}/PLID${id}" aria-label="Go to product details"></a>${extra}<h4 id=n${id}>${name}</h4>
      <a href="/all?filter=Brand:Sony">Sony PlayStation</a><ul><li>${price}</li></ul><p>In stock</p><button onclick="fetch('/added/${id}')">Add to Cart</button><button>Add to wishlist</button></article>`
    try {
      const page = await office.desk.browsers.page({ ...tab, run: undefined })
      await page.context().route('http://shop.localhost/**', route => { asked.push(new URL(route.request().url()).pathname); return route.fulfill({ contentType: 'text/html', body: `<a href="/all?filter=Brand:Sony">R 5 off</a>
        ${card(1, 'Cooling Stand for PS5 Slim', 'R 599', '<small>Sponsored</small>')}${card(2, 'PlayStation 5 Slim Console', 'R 17,889 R 17,999')}${card(3, 'PlayStation 5 Slim Digital', 'From R 15,179')}` }) })
      const address = 'http://shop.localhost/all?qsearch=ps5', found = await office.desk.browsers.products(tab, address)
      assert.deepEqual(found.map(({ name, price, address: at }) => [name, price, at]), [
        ['PlayStation 5 Slim Console', 'R 17,889', 'http://shop.localhost/2/PLID2'],
        ['PlayStation 5 Slim Digital', 'R 15,179', 'http://shop.localhost/3/PLID3'],
        ['Cooling Stand for PS5 Slim', 'R 599', 'http://shop.localhost/1/PLID1']])
      assert.deepEqual(await office.desk.browsers.addToBasket(tab, found[1]!.address, 1), {})
      assert.ok(asked.includes('/added/3') && !asked.includes('/added/2'))
    } finally { await office.close() }
  })

  test('a shop that takes a breath before it fetches its products is not given up on', async () => {
    const office = await openOffice(), tab = { chat: 'c', run: 'r' }
    try {
      const page = await office.desk.browsers.page({ ...tab, run: undefined })
      // Two pauses in which nothing is being fetched, and a while in which the page is too busy to answer.
      await page.context().route('http://slow.localhost/**', route => route.fulfill({ contentType: 'text/html', body: `<main id=shelf>Loading</main><script>
        setTimeout(() => { for (const until = Date.now() + 1500; Date.now() < until;); setTimeout(() => { shelf.innerHTML = '<article><a href="/p/1">Kettle</a> R 499</article>' }, 1300) }, 1300)</script>` }))
      assert.deepEqual((await office.desk.browsers.products(tab, 'http://slow.localhost/all?q=kettle')).map(each => each.name), ['Kettle'])
    } finally { await office.close() }
  })

  test('sold out is said, and a shop that wants an address first gets the bot\'s attention', async () => {
    const { office, results } = await shop({ address: false, goods: [{ name: 'Oat Milk 1L', price: 40, soldOut: true }, { name: 'Oat Milk Large 2L', price: 70 }] }, ['oat milk'], found => [{ id: idOf(found, 'Oat Milk Large 2L'), quantity: 1 }])
    try {
      assert.match(results[0]!, /Oat Milk 1L, R40\.00, SOLD OUT/)
      assert.match(results[1]!, /the shop wants something first/)
      assert.match(results[1]!, /Where should we deliver\?/)
    } finally { await office.close() }
  })
})
