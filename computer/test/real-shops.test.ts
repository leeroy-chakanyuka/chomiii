// What went wrong on the live sites of real shops, built again in small: the wrong button, a box at
// the end of a long page, a list that comes a second late, a slow front page and a chat that waits.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, mock, test } from 'node:test'
import type { Think } from '../demo/world.ts'
import { json } from '../src/api.ts'
import { inFront } from '../src/browser.ts'
import { Store } from '../src/config.ts'
import type { Message } from '../src/model.ts'
import type { Hit } from '../src/search.ts'
import { asksToSignIn, Shops, type Box } from '../src/shops.ts'
import { openOffice, type Office } from './office.ts'

const tab = { chat: 'c', run: 'r' }
const results = (messages: Message[]) => messages.filter(message => message.role === 'tool').map(message => message.content ?? '')
const script = (...turns: ReturnType<Think>[]): Think => messages => turns[messages.filter(message => message.role === 'assistant').length] ?? { say: 'Finished.' }
const refOf = (text: string, what: RegExp) => new RegExp(`${what.source}[^\\n]*?\\[ref=(\\w+)\\]`).exec(text)?.[1] ?? ''

async function on(site: string, answer: (url: URL) => string | Promise<string | null>, work: (office: Office, asked: string[]) => Promise<void>): Promise<void> {
  const office = await openOffice(), asked: string[] = []
  try {
    const page = await office.desk.browsers.page({ chat: tab.chat })
    await page.context().route(`http://${site}.localhost/**`, async route => {
      const url = new URL(route.request().url())
      asked.push(url.pathname)
      const body = await answer(url)
      return body === null ? undefined : route.fulfill({ contentType: 'text/html', body })
    })
    await work(office, asked)
  } finally { await office.close() }
}

describe('the right product', { timeout: 60_000 }, () => {
  const card = (id: number, name: string) => `<article><a href="/${name.toLowerCase().replaceAll(' ', '-')}/PLID${id}" aria-label="Go to product details"></a><h4>${name}</h4><b>R ${id}</b><button onclick="fetch('/added/${id}')">Add to Cart</button></article>`
  const console = (own: string) => `<div style="display:flex"><main><h1>PlayStation 5 Slim Digital</h1><section style="margin-top:400px"><h3>You might also like</h3>${card(14499, 'Ps5 Slim with Sticker')}${card(844, 'Skin for PS4 Pro')}</section></main>
    <aside><b>R 15,180</b><a href="/seller/the-cool-shop">The Cool Shop</a><button>Add to List</button>${own}</aside></div>`
  const address = 'http://shop.localhost/playstation-5-slim-digital/PLID95228802'

  test('the button of an advert is never pressed, also when it comes first', () => on('shop', () => console('<button onclick="fetch(\'/added/own\')">Add to Cart</button>'), async (office, asked) => {
    assert.deepEqual(await office.desk.browsers.addToBasket(tab, address, 1), {})
    assert.deepEqual(asked.filter(each => each.startsWith('/added')), ['/added/own'])
  }))

  test('the real button may take a while, and without one nothing is pressed', async () => {
    await on('shop', () => console('<i id=late></i><script>setTimeout(() => { late.innerHTML = `<button onclick="fetch(\'/added/own\')">Add to Cart</button>` }, 1500)</script>'), async (office, asked) => {
      assert.deepEqual(await office.desk.browsers.addToBasket(tab, address, 1), {})
      assert.deepEqual(asked.filter(each => each.startsWith('/added')), ['/added/own'])
    })
    await on('shop', () => console('Sold out'), async (office, asked) => {
      assert.match((await office.desk.browsers.addToBasket(tab, address, 1)).wrong ?? '', /no button/)
      assert.deepEqual(asked.filter(each => each.startsWith('/added')), [])
    })
  })

  test('a shop whose addresses are only names', () => on('shop', () => `<h1>Kettle</h1><ul><li><a href="/products/toaster"><img alt=Toaster></a><button onclick="fetch('/added/toaster')">Add to cart</button></li></ul><form><a href="/pages/delivery">Delivery</a><button type=button onclick="fetch('/added/kettle')">Add to cart</button></form>`, async (office, asked) => {
    await office.desk.browsers.addToBasket(tab, 'http://shop.localhost/products/kettle', 1)
    assert.deepEqual(asked.filter(each => each.startsWith('/added')), ['/added/kettle'])
  }))

  test('a basket with something else in it is noticed', () => on('shop', () => '<h1>Shopping Cart</h1><h3>Ps5 Slim Digital (E) with Sticker</h3><b>R 14,499</b>', async office => {
    const { browsers } = office.desk
    await browsers.goto(tab, 'http://shop.localhost/cart')
    assert.deepEqual(await browsers.missing(tab, ['PlayStation 5 Slim Digital Edition Console', 'PS5 Slim Digital E with Sticker']), ['PlayStation 5 Slim Digital Edition Console'])
  }))
})

describe('a box that comes up when something is added', { timeout: 60_000 }, () => {
  const add = (box: string, work: (asks: Box) => void) => on('shop', () => `<h1>Milk</h1><form><button type=button onclick="box.show()">Add to cart</button></form><dialog id=box role=dialog>${box}</dialog>`, async office => {
    const { asks } = await office.desk.browsers.addToBasket(tab, 'http://shop.localhost/p/milk', 1)
    assert.ok(asks)
    work(asks)
  })

  test('log-in as one of several ways on is not a sign-in box', () => add('To view product availability and local pricing for your area, please add your delivery details before you start shopping. <button>Do this later</button><button>Add delivery details</button><button>Log in to see your saved addresses</button><input type=password hidden>', asks => {
    assert.match(asks.says, /Log in to see/)
    assert.equal(asksToSignIn(asks), false)
  }))

  test('a box that asks for your number to log in is one', () => add("We've made logging in safer by using a One-Time Pin sent to your mobile to verify you <input type=tel placeholder='Mobile number'><button>Let's Go!</button>", asks => assert.equal(asksToSignIn(asks), true)))

  test('a box with a number to fill in but no word of signing in is not one', () => add('Where should we deliver? <input type=tel><button>Save</button>', asks => assert.equal(asksToSignIn(asks), false)))
})

describe('the screen is only handed over for what the owner alone may type', { timeout: 60_000 }, () => {
  const handOver = (body: string, why: string, path = '') => on('shop', () => body, async office => {
    office.world.think = script({ do: [['browser_open', { url: `http://shop.localhost/${path}` }]] }, { do: [['hand_over', { why }]] })
    await office.run(office.job()).work()
    told = results(office.world.asked.at(-1)!).at(-1)!
    asks = office.asks.filter(ask => ask.kind === 'takeover').length
  })
  let told = '', asks = 0
  const over = (inside: string) => `<div role=dialog aria-modal=true style="position:fixed;inset:0;background:#fff">${inside}</div>`
  const refused = () => { assert.equal(asks, 0, told); assert.match(told, /^Not done\. Typing an address is your job.*ask_owner.*pick it from the list/) }
  const handed = () => { assert.equal(asks, 1, told); assert.match(told, /The owner says it is done/) }
  const address = 'The shop needs your delivery address before it shows stock, please add it (and sign in if you have an account)'

  test('an address box over the page is for the bot, also with a sign-in behind it', async () => {
    await handOver(`<h1>Milk</h1><form>Sign in <input type=email><input type=password></form>${over('Where should we deliver? <input placeholder="Street address"><button>Log in to see your saved addresses</button>')}`, address)
    refused()
  })

  test('an address page is for the bot, also with a newsletter and a number for the driver on it', async () => {
    await handOver('<header><a href="/login">Sign in</a></header><form>Delivery address <input name=street><input type=tel placeholder="Number for the driver"></form><footer>News by email <input type=email></footer>', address)
    refused()
  })

  test('a sign-in box is handed over, also when the reason mentions an address', async () => {
    await handOver(`<h1>Milk</h1>${over('Sign in to go on <input type=email><button>Next</button>')}`, address)
    handed()
  })

  test('a sign-in page is handed over, also when the reason mentions an address', async () => {
    await handOver('<form>Welcome back <input name=email><input type=password></form><div style="position:fixed;bottom:0;height:60px" role=dialog>We use cookies</div>', address)
    handed()
    await handOver('<h1>Welcome</h1><button>Continue with Google</button>', address, 'account/login')
    handed()
    await handOver('<h1>Welcome</h1><iframe srcdoc="<input type=password>"></iframe>', address)
    handed()
  })

  test('a reason without an address is handed over as before', async () => {
    for (const why of ['Please sign in.', 'Type your email address to sign in.', 'Show that you are human, then the shop asks for your address.']) {
      await handOver(`<h1>Milk</h1>${over('One moment <button>Go on</button>')}`, why)
      handed()
    }
  })
})

describe('what lies on top comes first', { timeout: 60_000 }, () => {
  const long = Array.from({ length: 700 }, (_none, index) => `<article><h3>Restaurant number ${index}</h3><p>Burgers and more, ${index} minutes</p></article>`).join('')

  test('a box at the very end of a long page is read first, and can be used', () => on('food', () => `<button onclick="box.hidden = false">Enter address</button>${long}
    <div id=box hidden><button style="position:fixed;inset:0;opacity:.5;width:100%"></button><div role=dialog aria-modal=true style="position:fixed;left:300px;top:200px;width:600px;height:300px;background:#fff"><h2>Select your address</h2><input placeholder="Enter delivery address"></div></div>`, async office => {
    const { browsers } = office.desk, first = await browsers.goto(tab, 'http://food.localhost/')
    assert.doesNotMatch(first.text, /Select your address|lies over the page/)
    const seen = await browsers.click(tab, refOf(first.text, /button "Enter address"/))
    assert.match(seen.text, /^\[This lies over the page and comes first: "Select your address"\]/)
    assert.ok(seen.text.indexOf('Enter delivery address') < 1_000)
    assert.match(seen.text, /\[The page itself:\]\n[\s\S]*Restaurant number 0/)
    const box = refOf(seen.text, /textbox "Enter delivery address"/)
    assert.match((await browsers.type(tab, box, 'Sandton', false)).text, /Enter delivery address[^\n]*Sandton/)
  }))

  test('a box with hundreds of options shows its last buttons at once, and is read part by part', () => on('food', () => `<h1>Menu</h1><button onclick="box.hidden = false">Burger</button>${long}
    <div id=box hidden><div role=dialog aria-modal=true style="position:fixed;left:300px;top:100px;width:600px;height:500px;overflow:auto;background:#fff"><h2>Make it yours</h2>${Array.from({ length: 300 }, (_none, index) => `<label style="display:block"><input type=checkbox>Extra number ${index}</label>`).join('')}
    <button onclick="box.hidden = true; document.querySelector('h1').textContent = 'One burger in the cart'">Add to cart</button></div></div>`, async office => {
    const { browsers } = office.desk, first = await browsers.goto(tab, 'http://food.localhost/'), burger = refOf(first.text, /button "Burger"/)
    const front = (text: string) => text.split('[The page itself:]')[0]!
    const seen = front((await browsers.click(tab, burger)).text), button = refOf(seen, /button "Add to cart"/)
    assert.match(seen, /Extra number 0"[\s\S]*\[This box goes on\. Scroll down to read the next part of it\. The last buttons in it:\]\n- button "Add to cart" \[ref=\w+\]\n$/)
    assert.doesNotMatch(seen, /Extra number 299/)
    let next = '', parts = 0
    while (!next.includes('Extra number 299') && parts++ < 9) next = (await browsers.scroll(tab, true)).text
    assert.match(front(next), /^[^\n]*\n\[The part of this box before this one is left out\. Scroll up to see it\.\]\n[\s\S]*Extra number 299/)
    assert.match(next, /Restaurant number 0/)
    // What was ticked further down does not send the reader back to the top of the box.
    assert.match(front((await browsers.click(tab, refOf(next, /checkbox "Extra number 299"/))).text), /Extra number 299" \[checked\]/)
    for (let turn = 0; turn < parts; turn++) next = (await browsers.scroll(tab, false)).text
    assert.match(front(next), /Extra number 0"/)
    await browsers.scroll(tab, true)
    assert.match((await browsers.click(tab, button)).text, /One burger in the cart/)
    assert.match(front((await browsers.click(tab, burger)).text), /Extra number 0"/)
  }))

  test('an empty or invisible box is not called one', () => on('cinema', () => `<h1>Choose seats</h1>
    <div role=dialog style="position:fixed;inset:0;opacity:0;pointer-events:none"><button>Close</button> Trailer</div><div role=dialog style="position:fixed;left:0;top:0;width:200px;height:200px;pointer-events:none"><button>×</button></div>`, async office => {
    assert.doesNotMatch((await office.desk.browsers.goto(tab, 'http://cinema.localhost/')).text, /lies over/)
  }))

  test('a list of addresses that comes a second after typing is waited for', () => on('food', () => `<input aria-label="Your street" oninput="clearTimeout(window.t); t = setTimeout(async () => { await fetch('/streets'); streets.innerHTML = '<li role=option>83 Rivonia Road, Sandton</li>' }, 600)"><ul id=streets role=listbox></ul>${long}`, async office => {
    const { browsers } = office.desk, first = await browsers.goto(tab, 'http://food.localhost/')
    assert.match((await browsers.type(tab, refOf(first.text, /textbox "Your street"/), '83 Rivonia Road', false)).text, /option "83 Rivonia Road, Sandton"/)
  }))

  test('news at the end of a long page is shown, and another page is not news', () => {
    const page = (many: number, from = 1) => Array.from({ length: many }, (_none, index) => `- text "line ${index}" [ref=e${from + index}]`).join('\n')
    const before = page(50), whole = `${before}\n- alert [ref=e900]:\n  - text "Added to your basket" [ref=e901]`, shown = page(10)
    assert.match(inFront(whole, shown, before, null), /^\[New on the page since you last read it:\]\n- alert \[ref=e900\]:\n {2}- text "Added to your basket"/)
    assert.equal(inFront(whole, whole, before, null), '')
    assert.equal(inFront(page(50, 500), page(10, 500), before, null), '')
  })
})

describe('slow sites and waiting chats', { timeout: 60_000 }, () => {
  test('a front page that hangs does not close the shop: its other pages are still opened', () => on('shop', url => url.pathname === '/rib' ? '<h1>Beef short rib</h1>' : new Promise(() => {}), async (office, asked) => {
    office.desk.env.pageSeconds = 1
    const { browsers } = office.desk
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost/'), /did not answer within 1 seconds/)
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost'), /This page of shop\.localhost did not answer a moment ago/)
    assert.match((await browsers.goto(tab, 'http://shop.localhost/rib')).text, /Beef short rib/)
    assert.deepEqual(asked, ['/', '/rib'])
  }))

  test('after two silent pages the rest of the site is left alone', () => on('shop', () => new Promise(() => {}), async (office, asked) => {
    office.desk.env.pageSeconds = 1
    const { browsers } = office.desk
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost/'), /did not answer within/)
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost/one'), /did not answer within/)
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost/two'), /^Error: shop\.localhost did not answer a moment ago/)
    assert.deepEqual(asked, ['/', '/one'])
  }))

  test('one slow page of a shop that works does not close the rest of it', () => on('shop', url => url.pathname === '/' ? new Promise(() => {}) : `<h1>Beef short rib ${url.pathname}</h1>`, async office => {
    office.desk.env.pageSeconds = 1
    const { browsers } = office.desk
    await browsers.goto(tab, 'http://shop.localhost/rib')
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost/'), /did not answer within 2 seconds\. The page you had there is still open, at http:\/\/shop\.localhost\/rib/)
    assert.match((await browsers.look(tab)).text, /Beef short rib \/rib/)
    assert.match((await browsers.goto(tab, 'http://shop.localhost/rib')).text, /Beef short rib/)
    await assert.rejects(browsers.goto(tab, 'http://shop.localhost/'), /a moment ago/)
  }))

  test('a chat that waits for the owner does not keep a shop\'s basket for ever, and hears that it was used', () => {
    const shops = new Shops(new Store(mkdtempSync(path.join(tmpdir(), 'chomiii-test-'))))
    mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
    try {
      assert.equal(shops.claim('shop.co.za', 'one'), 'mine')
      assert.equal(shops.claim('shop.co.za', 'two'), 'busy')
      shops.rest('one', true)
      assert.equal(shops.claim('shop.co.za', 'two'), 'waiting')
      mock.timers.tick(121_000)
      assert.equal(shops.claim('shop.co.za', 'two'), 'taken over')
      shops.rest('one', false)
      assert.equal(shops.claim('shop.co.za', 'one'), 'busy')
      shops.letGo('two')
      assert.equal(shops.claim('shop.co.za', 'one'), 'lost')
      assert.equal(shops.claim('shop.co.za', 'one'), 'mine')
    } finally { mock.timers.reset() }
  })

  test('one shop by name is asked itself, whatever a search remembers', async () => {
    const office = await openOffice(), at = `http://pretend-telly.localhost:${new URL(office.world.url).port}`
    try {
      const model = office.desk.model
      office.desk.model = () => { const mind = model(); Object.defineProperty(mind, 'searches', { value: true }); mind.search = async (): Promise<Hit[]> => [{ title: 'Pretend telly 55 inch', address: `${at}/p/1`, about: 'R 7 999, in August' }]; return mind }
      office.world.sites = { 'pretend-telly': async () => `<form action="/find"><input type=search name=q></form><article><a href="/p/1">Telly 55 inch</a> <span>R 5 999</span></article>` }
      office.world.think = script({ do: [['shop_find', { shops: [at], items: ['telly 55 inch'] }]] })
      await office.run(office.job()).work()
      assert.match(results(office.world.asked.at(-1)!)[0]!, /Telly 55 inch, R 5 999/)
    } finally { await office.close() }
  })
})

test('a text that was cut in the middle of an emoji can still be sent', () => {
  const cut = 'Burger King South Africa 🇿🇦'.slice(0, -1)
  assert.equal(json({ list: [cut, 'all of it 🍔'] }), '{"list":["Burger King South Africa 🇿","all of it 🍔"]}')
})
