// A pretend piece of the web under its real addresses: a shop that works, one that
// never answers, one with nothing in stock, and search engines the way a program
// meets them. Every request a browser makes ends up here, so nothing leaves the computer.
import type { BrowserContext } from 'playwright-core'

export interface Answer { status?: number; body: string; after?: number }
export type Host = (url: URL) => Answer | 'hangs'

const wrap = (title: string, body: string) => `<!doctype html><html lang=en><meta charset=utf-8><title>${title}</title><body>${body}</body></html>`
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Real shops bury their products under hundreds of links. */
const menu = (shop: string) => `<nav>${Array.from({ length: 240 }, (_none, index) => `<a href="/c/${index}">${shop} department ${index}</a>`).join(' ')}</nav>`

export interface Item { id: string; name: string; price: number; note?: string }
export const CONSOLES: Item[] = [
  { id: 'ps5-dualsense-white', name: 'PS5 DualSense Wireless Controller White', price: 1299 },
  { id: 'ps5-slim-refurb', name: 'Sony PlayStation 5 Slim Disc Edition (Refurbished)', price: 8999, note: 'Refurbished' },
  { id: 'ps5-slim-disc', name: 'Sony PlayStation 5 Slim Disc Edition 1TB', price: 14999 },
  { id: 'ps5-slim-digital', name: 'Sony PlayStation 5 Slim Digital Edition 825GB', price: 12499 },
  { id: 'ps5-slim-bundle', name: 'Sony PlayStation 5 Slim Digital with extra controller', price: 13799 },
  { id: 'ps5-stand', name: 'Vertical Stand for PS5 Slim', price: 499 },
]
const rand = (amount: number) => `R ${amount.toLocaleString('en-US')}`

export interface Bought { items: string[]; total: number }
/** The till of a big shop, for somebody who is signed in: one question per page, and an offer in between. */
function till(name: string, items: Item[], orders: Bought[], slow: number): (url: URL) => Answer | undefined {
  let cart: string[] = []
  const page = (title: string, body: string) => ({ after: slow, body: wrap(`${title} | ${name}`, `${menu(name)}<main><h1>${title}</h1>${body}</main>`) })
  const next = (to: string, label: string, choices: string[] = []) => `<form action="${to}">${choices.map((choice, index) => `<p><label><input type=radio name=choice value=${index} required>${choice}</label></p>`).join('')}<button>${label}</button></form>`
  return url => {
    const inside = cart.map(id => items.find(item => item.id === id)!), sum = inside.reduce((all, item) => all + item.price, 0), express = url.searchParams.get('speed') === 'express' ? 99 : 0
    switch (url.pathname) {
      case '/add': cart.push(url.searchParams.get('id')!); return { after: 300, body: '{}' }
      case '/cart': return page('Shopping Cart', inside.length ? `${inside.map(item => `<article><a href="/p/${item.id}">${item.name}</a> <label>Qty <select><option>1<option>2</select></label> <span>${rand(item.price)}</span> <button>Remove</button></article>`).join('')}<p>Cart Summary: TOTAL (${inside.length} items) <strong>${rand(sum)}</strong></p>${next('/checkout/method', 'Proceed to Checkout')}` : '<p>Your shopping cart is empty.</p>')
      case '/checkout/method': return page('Select a delivery method', next('/checkout/address', 'Continue', ['Deliver to my address', 'Collect from a pickup point']))
      case '/checkout/address': return page('Choose a delivery address', next('/checkout/options', 'Deliver to this address', ['Home: 12 Pretend Street, Pretoria', 'Work: 4 Sample Road, Midrand']))
      case '/checkout/options': return page('Delivery options', `<p>Standard delivery, 2 to 4 working days: FREE</p><p>Express, tomorrow: R 99</p>${next('/checkout/offer', 'Continue with standard delivery')}<form action="/checkout/offer"><input type=hidden name=speed value=express><button>Continue with express delivery</button></form>`)
      case '/checkout/offer': return page('Never pay for delivery again', `<p>Join ${name} MORE for R 39 a month.</p><button>Start my free trial</button>${next(`/checkout/payment`, 'No thanks, continue')}`)
      case '/checkout/payment': return page('Payment', `<p>Order total <strong>${rand(sum + express)}</strong></p>${next('/checkout/review', 'Continue', ['Credit or debit card ending in 4242', 'EFT', 'Pay in 3 with Payflex'])}`)
      case '/checkout/review': return page('Review your order', `${inside.map(item => `<p>1 x ${item.name}</p>`).join('')}<p>Delivery: FREE</p><p>TO PAY: <strong>${rand(sum)}</strong></p>${next('/checkout/done', 'Place order')}`)
      case '/checkout/done': if (cart.length) orders.push({ items: cart, total: sum }); cart = []; return page('Thank you! Your order is confirmed', `<p>Order number 100${orders.length}. You paid ${rand(orders.at(-1)?.total ?? 0)}.</p>`)
    }
    return undefined
  }
}

/** A shop that builds its shelves with a script, after the page itself is there. */
function shop(name: string, path: string, words: string, items: Item[], slow = 900, orders: Bought[] = []): Host {
  const pay = till(name, items, orders, slow)
  return url => {
    const paying = pay(url)
    if (paying) return paying
    if (url.pathname === '/shelf') return { after: 700, body: JSON.stringify(items) }
    const item = items.find(each => url.pathname === `/p/${each.id}`)
    if (item) return { after: slow, body: wrap(`${item.name} | ${name}`, `${menu(name)}<main><h1>${item.name}</h1><p>${rand(item.price)}</p><p>${item.note ?? 'Brand new'}. In stock.</p><button onclick="fetch('/add?id=${item.id}').then(() => { added.hidden = false; basket.textContent = 'Cart 1' })">Add to Cart</button><a id=basket href="/cart">Cart 0</a><section id=added hidden><h2>Added to cart</h2><a href="/cart">Go to Cart</a> <button>Continue shopping</button></section></main>
      <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: item.name, offers: { '@type': 'Offer', price: item.price, priceCurrency: 'ZAR', availability: 'https://schema.org/InStock', itemCondition: item.note ? 'https://schema.org/RefurbishedCondition' : 'https://schema.org/NewCondition' } })}</script>`) }
    const form = `<form action="${path}"><input type=search name="${words}" aria-label="Search"><button>Search</button></form>`
    // One empty link over the whole card, a brand to filter by, and an advert in front: this is how Takealot builds them.
    const card = `(item, index) => \`<article>\${index ? "" : "<small>Sponsored</small>"}<a href="/p/\${item.id}" aria-label="Go to product details"></a><h4>\${item.name}</h4><a href="${path}?filter=Brand:Sony">Sony PlayStation</a><span>R \${item.price.toLocaleString("en-US")}</span> \${item.note ?? ""} In stock. Get it tomorrow, 7am - 7pm <button onclick="fetch('/add?id=\${item.id}').then(() => this.after(' Added to cart'))">Add to Cart</button><button>Add to wishlist</button></article>\``
    if (url.pathname !== path) return { after: slow, body: wrap(name, `${form}${menu(name)}<h1>Welcome to ${name}</h1>`) }
    return { after: slow, body: wrap(`Search | ${name}`, `${form}${menu(name)}<main id=shelf>Loading</main><script>fetch('/shelf').then(reply => reply.json()).then(items => { shelf.innerHTML = items.length ? items.map(${card}).join('') : '<h2>Sorry, 0 results</h2>' })</script>`) }
  }
}

const results = (links: [string, string][]) => links.map(([title, address]) => `<li><h2><a href="${address}">${escape(title)}</a></h2></li>`).join('')
const LINKS: [string, string][] = [['PlayStation 5 Slim | Takealot.com', 'https://www.takealot.com/all?qsearch=ps5+slim'], ['PS5 Consoles | Incredible Connection', 'https://www.incredible.co.za/catalogsearch/result/?q=ps5+slim'],
  ['PlayStation 5 | Game', 'https://www.game.co.za/search?q=ps5+slim'], ['PS5 Slim prices compared | PriceCheck', 'https://www.pricecheck.co.za/search?search=ps5+slim']]

/** `robots`: the search engines think a program is asking, as Google nearly always does. */
export function pretendWeb({ robots = false, orders = [] as Bought[] } = {}): Record<string, Host> {
  const google: Host = () => ({ status: 429, after: 600, body: wrap('Sorry...', '<h1>About this page</h1><p>Our systems have detected unusual traffic from your computer network. Please solve the puzzle to continue.</p>') })
  const engine: Host = robots ? google : () => ({ after: 800, body: wrap('Search', `<ol>${results(LINKS)}</ol>`) })
  return {
    'takealot.com': shop('Takealot', '/all', 'qsearch', CONSOLES, 900, orders),
    'incredible.co.za': () => 'hangs',
    'game.co.za': shop('Game', '/search', 'q', []),
    'google.com': google, 'google.co.za': google,
    'bing.com': engine, 'duckduckgo.com': engine, 'search.brave.com': engine,
  }
}

/** Puts the pretend web between a browser and the real one. */
export async function between(context: BrowserContext, hosts: Record<string, Host>, slow = 1, seen: (url: string) => void = () => {}): Promise<void> {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|[^/]*localhost)/, async route => {
    const url = new URL(route.request().url())
    if (route.request().isNavigationRequest()) seen(url.href)
    const name = Object.keys(hosts).find(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
    const answer = name ? hosts[name]!(url) : { status: 404, after: 500, body: wrap('Not found', '<h1>404. There is nothing here.</h1>') }
    if (answer === 'hangs') return // The line stays open and nothing ever comes.
    await new Promise(resolve => setTimeout(resolve, (answer.after ?? 0) * slow))
    await route.fulfill({ status: answer.status ?? 200, contentType: url.pathname === '/shelf' || url.pathname === '/add' ? 'application/json' : 'text/html; charset=utf-8', body: answer.body }).catch(() => {})
  })
}
