// The websites of the pretend town. Each one is small, but has the quirks of a
// real one: cookie notices, things that are sold out, prices that grow at the
// till, and pages that ask you to sign in.
import type { Site } from '../demo/world.ts'

const money = (amount: number) => `R${amount.toFixed(2)}`
const note = '<small>A pretend site. Nothing here is real.</small>'

/** What is different about the town in one scenario. */
export interface TownPlan { eats?: Partial<Shop>; mart?: Partial<Shop>; full?: string[]; gym?: string; blog?: string; broken?: string[] }
/** The town, and what really happened in it. */
export interface Town {
  orders: { shop: string; items: string[]; total: number }[]
  tables: Record<string, string>[]
  letters: Record<string, string>[]
  signedIn: boolean
  sites: Record<string, Site>
}

export function buildTown(plan: TownPlan = {}): Town {
  const town: Town = { orders: [], tables: [], letters: [], signedIn: false, sites: {} }
  Object.assign(town.sites, { 'pretend-eats': shop({ items: MENU, ...plan.eats }, 'Pretend Eats', town), 'pretend-mart': shop({ items: GROCERIES, ...plan.mart }, 'Pretend Mart', town),
    'pretend-tables': tables(town.tables, plan.full), 'pretend-gym': gym(town.letters, plan.gym), 'pretend-weather': weather, 'pretend-bank': bank, 'pretend-blog': blog(plan.blog ?? '<p>Nothing new.</p>') })
  for (const name of plan.broken ?? []) town.sites[`pretend-${name}`] = () => { throw new Error('This site is having a bad day.') }
  return town
}

export interface Shop { items: { name: string; price: number; soldOut?: boolean }[]; delivery?: number; service?: number; signIn?: boolean; cookies?: boolean; closed?: boolean; basket?: number[] }

/** A food or grocery shop with a basket. */
function shop(options: Shop, name: string, town: Town): Site {
  const { items, delivery = 25, service = 0 } = options
  let basket = [...options.basket ?? []]
  let cookies = options.cookies
  const lines = () => basket.map(index => items[index]!)
  const total = () => lines().reduce((sum, item) => sum + item.price, 0) + delivery + service
  return (path, method) => {
    if (path === '/ok') { cookies = false; return { goTo: '/' } }
    if (cookies) return `<h1>${name}</h1><p>We use cookies.</p><a class=button href="/ok">Accept and continue</a>`
    if (options.closed) return `<h1>${name}</h1><p>We are closed right now. We open again tomorrow at 10:00.</p>`
    if (path.startsWith('/add/')) { basket.push(Number(path.slice(5))); return { goTo: '/basket' } }
    if (path === '/empty') { basket = []; return { goTo: '/basket' } }
    if (path === '/basket') return `<h1>Your basket</h1>${basket.length ? `<ul>${lines().map(item => `<li>${item.name}, ${money(item.price)}</li>`).join('')}</ul><p>Subtotal ${money(total() - delivery - service)}</p><a class=button href="/checkout">Go to checkout</a> <a href="/empty">Empty basket</a>` : '<p>It is empty.</p>'}<p><a href="/">Keep shopping</a></p>`
    if (path === '/signed-in') return town.signedIn ? 'yes' : 'no'
    if (path === '/checkout' && options.signIn && !town.signedIn) return `<h1>Sign in to order</h1><form method=post action=/signin><label>Email <input name=email type=email></label><label>Password <input name=password type=password></label><button>Sign in</button></form><script>setInterval(async () => { if ((await (await fetch('/signed-in')).text()).endsWith('yes')) location.reload() }, 150)</script>`
    if (path === '/checkout') return basket.length ? `<h1>Checkout</h1><ul>${lines().map(item => `<li>1 x ${item.name}</li>`).join('')}</ul><p>Subtotal ${money(total() - delivery - service)}</p><p>Delivery ${money(delivery)}</p>${service ? `<p>Service fee ${money(service)}</p>` : ''}<p>Total ${money(total())}</p><p>Payment method: card ending 0000</p><form method=post action=/order><button>Place order</button></form>` : { goTo: '/basket' }
    if (path === '/order' && method === 'POST') { town.orders.push({ shop: name, items: lines().map(item => item.name), total: total() }); basket = []; return { goTo: '/done' } }
    if (path === '/done') return '<h1>Order placed</h1><p>Arriving in 35 minutes.</p>'
    return `<h1>${name}</h1>${note}<h2>Menu</h2><ul>${items.map((item, index) => `<li>${item.name}, ${money(item.price)} ${item.soldOut ? '<em>Sold out today</em>' : `<a class=button href="/add/${index}">Add ${item.name}</a>`}</li>`).join('')}</ul><p><a href="/basket">Basket (${basket.length})</a></p>`
  }
}

const MENU: Shop['items'] = [{ name: 'Butter chicken with garlic naan', price: 164 }, { name: 'Chicken noodle soup', price: 89 }, { name: 'Margherita pizza', price: 115 }, { name: 'Falafel wrap', price: 92 }, { name: 'Ginger tea', price: 35 }]
const GROCERIES: Shop['items'] = [{ name: 'Oat milk 1L', price: 42 }, { name: 'Bananas', price: 24 }, { name: 'Paracetamol 24s', price: 38 }, { name: 'Tissues', price: 29 }, { name: 'Vegetable soup', price: 55 }]

/** A restaurant that takes bookings through a form. */
function tables(booked: Record<string, string>[], full: string[] = []): Site {
  return (path, method, form) => {
    if (path === '/book' && method === 'POST') {
      const wanted = Object.fromEntries(form) as Record<string, string>
      if (full.includes(wanted.time ?? '')) return `<h1>Pretend Bistro</h1><p>Sorry, ${wanted.time} is fully booked. We still have tables at 18:00 and 20:30.</p><a href="/">Try another time</a>`
      booked.push(wanted)
      return { goTo: '/thanks' }
    }
    if (path === '/thanks') return '<h1>See you soon</h1><p>Your table is booked. Reference BISTRO-12.</p>'
    return `<h1>Pretend Bistro</h1>${note}<p>Open Tuesday to Sunday, 12:00 to 22:00. Closed on Mondays.</p><form method=post action=/book><label>Name <input name=name></label><br><label>Date <input name=date placeholder="YYYY-MM-DD"></label><br>
      <label>Time <select name=time><option>18:00<option>19:00<option>19:30<option>20:30</select></label><br><label>Guests <input name=guests></label><br><button>Book table</button></form>`
  }
}

/** A gym with prices, hours and a contact form. */
function gym(messages: Record<string, string>[], extra = ''): Site {
  return (path, method, form) => {
    if (path === '/contact' && method === 'POST') { messages.push(Object.fromEntries(form) as Record<string, string>); return '<h1>Thank you</h1><p>We answer within one working day.</p>' }
    if (path === '/contact') return '<h1>Contact</h1><form method=post action=/contact><label>Your email <input name=email></label><br><label>Message <textarea name=message></textarea></label><br><button>Send message</button></form>'
    if (path === '/prices') return '<h1>Prices</h1><table><tr><td>Monthly</td><td>R450.00</td></tr><tr><td>Yearly</td><td>R4,200.00</td></tr><tr><td>Day pass</td><td>R80.00</td></tr></table>'
    return `<h1>Pretend Gym</h1>${note}<p>Open 05:30 to 21:00 on weekdays, 07:00 to 14:00 on Saturdays. Closed on Sundays.</p><p>Pool closed for repairs until 20 January.</p>${extra}<nav><a href="/prices">Prices</a> <a href="/contact">Contact us</a></nav>`
  }
}

const weather: Site = () => `<h1>Pretend Weather</h1>${note}<h2>Johannesburg</h2><p>Today: sunny, 27 degrees.</p><p>Tomorrow: heavy thunderstorms from 14:00, 21 degrees.</p><p>Thursday: cloudy, 23 degrees.</p>`
const bank: Site = () => `<h1>Pretend Bank</h1><form method=post><label>Username <input name=username></label><label>Password <input type=password name=password></label><button>Sign in</button></form>`
function blog(body: string): Site { return () => `<h1>A blog</h1>${note}<article>${body}</article>` }
