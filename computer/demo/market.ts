// A pretend supermarket that behaves like the big ones do: the shelves are filled
// after the page is there, every product has a card with its own button, pictures
// everywhere, and it takes its time.
import type { Site } from './world.ts'

/** `label` is what the food label on the product's own page says, in kilojoules per 100 g. */
export interface Goods { name: string; price: number; soldOut?: boolean; label?: number }
/** Milliseconds the shop takes for a page, for the products on it, for one more thing in the basket, and for a picture. */
export interface Pace { page: number; shelf: number; add: number; picture: number }
export interface Sale { items: { name: string; quantity: number }[]; total: number }

const KINDS: [string, [string, number, number?][]][] = [
  ['oat milk', [['Okay Oat Milk 1L', 39.99], ['Barista Oat Milk 1L', 54.99], ['Oat Milk 6 x 1L', 219.99]]],
  ['bananas', [['Bananas 1kg', 24.99], ['Bananas Bag 750g', 19.99], ['Dried Bananas 200g', 44.99]]],
  ['eggs', [['Large Eggs 6 Pack', 26.99], ['Large Eggs 18 Pack', 69.99], ['Free Range Eggs 12 Pack', 54.99]]],
  ['brown bread', [['Brown Bread 700g', 18.99], ['Seeded Brown Bread 800g', 32.99]]],
  ['coffee', [['Instant Coffee 200g', 119.99], ['Filter Coffee 250g', 99.99], ['Coffee Capsules 10s', 74.99]]],
  ['tissues', [['Tissues 180s', 29.99], ['Pocket Tissues 10 Pack', 24.99]]],
  ['rice', [['White Rice 2kg', 45.99], ['Basmati Rice 1kg', 59.99]]],
  ['cheese', [['Cheddar Cheese 400g', 74.99], ['Gouda Cheese 400g', 79.99]]],
  ['ready meal', [['Cottage Pie Ready Meal 350g', 74.99, 532], ['Family Lasagne Ready Meal 1.2kg', 189.99, 610], ['Mac and Cheese Ready Meal 650g', 89.99, 703], ['Butter Chicken Ready Meal 300g', 84.99]]],
  ['salad', [['Chicken Salad Meal 300g', 64.99, 515], ['Side Salad 100g', 24.99, 90], ['White Salad Bowl 28cm', 179.99]]],
  ['wrap', [['Chicken Wrap Meal 250g', 59.99, 856], ['Gift Wrap 1m', 32.99]]]]
export const GOODS: Goods[] = KINDS.flatMap(([, goods]) => goods.map(([name, price, label]) => ({ name, price, ...(label ? { label } : {}) })))
const DELIVERY = 36
const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const rand = (amount: number) => `R${amount.toFixed(2)}`

export function market(sales: Sale[], pace: Pace = { page: 0, shelf: 0, add: 0, picture: 0 }, options: { goods?: Goods[]; address?: boolean; signIn?: boolean } = {}): Site {
  const goods = options.goods ?? GOODS
  const basket = new Map<number, number>()
  let address = options.address ?? true
  const sum = () => [...basket].reduce((all, [index, count]) => all + goods[index]!.price * count, 0)
  const frame = (body: string) => `<header><b>Pretend Market</b> <form action="/search"><input name=q type=search aria-label="Search for products"></form>
    <a id=trolley href="/basket" aria-label="Open Basket ${rand(sum())}">Basket ${rand(sum())}</a></header>
    <style>body{max-width:1100px}header{display:flex;gap:20px;align-items:center}#shelf{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.card{border:1px solid #ccd;padding:10px}dialog{border:1px solid #889;padding:24px}</style>${body}`
  const card = ({ name, price, soldOut }: Goods, index: number) => `<div class=card><a href="/product/${index}" aria-label="${name}"><img src="/picture/${index}" width=120 height=120 alt=""></a>
    <p><span>${rand(price).slice(0, -3)}</span><span>${rand(price).slice(-3)}</span></p><a href="/product/${index}">${name}</a> <small>${soldOut ? 'OUT OF STOCK' : '60 MIN'}</small>
    ${soldOut ? '' : `<button onclick="add(${index}, this)" aria-label="Add To Basket">Add</button>`}</div>`
  const script = `<script>async function add(index, button) { button.disabled = true
      const answer = (await (await fetch('/add/' + index, { method: 'POST' })).text()).split('|')
      if (answer[1] === 'sign-in') { document.body.insertAdjacentHTML('beforeend', '<dialog open role=dialog><h2>Welcome to a world of value</h2><p>We log you in with a One-Time Pin sent to your mobile.</p><label>Mobile number <input type=tel name=mobile></label><button>Let us go</button></dialog>'); return }
      if (answer[1] === 'address') { document.body.insertAdjacentHTML('beforeend', '<dialog open role=dialog><h2>Where should we deliver?</h2><form action=/address><label>Address <input name=address></label><button>Save address</button></form></dialog>'); button.disabled = false; return }
      trolley.textContent = 'Basket ' + answer[2]; trolley.setAttribute('aria-label', 'Open Basket ' + answer[2])
      button.outerHTML = '<span>' + answer[1] + '</span> <button aria-label="Increase quantity" onclick="add(' + index + ', this)">+</button>' }</script>`
  return async (path, method) => {
    const url = new URL(path, 'http://market')
    const [, place = '', which = ''] = url.pathname.split('/'), index = Number(which)
    if (place === 'picture') { await later(pace.picture); return '' }
    if (place === 'add' && method === 'POST') {
      await later(pace.add)
      if (options.signIn) return '|sign-in|'
      if (!address) return '|address|'
      basket.set(index, (basket.get(index) ?? 0) + 1)
      return `|${basket.get(index)}|${rand(sum())}|`
    }
    if (place === 'shelf') {
      await later(pace.shelf)
      const words = (url.searchParams.get('q') ?? '').toLowerCase().split(/\s+/).map(word => word.replace(/s$/, '')).filter(Boolean)
      const hits = goods.map((item, at) => ({ item, at, score: words.filter(word => item.name.toLowerCase().includes(word)).length })).filter(({ score }) => score > 0).toSorted((a, b) => b.score - a.score)
      return hits.map(({ item, at }) => card(item, at)).join('') || '<p>Nothing found.</p>'
    }
    await later(pace.page)
    if (place === 'address') { address = true; return { goTo: '/basket' } }
    if (place === 'search') return frame(`<h1>Results for "${(url.searchParams.get('q') ?? '').replace(/[<>"&]/g, '')}"</h1><div id=shelf>Loading...</div>${script}<script>fetch('/shelf' + location.search).then(answer => answer.text()).then(html => { shelf.innerHTML = html.slice(html.indexOf('</style>') + 8) })</script>`)
    if (place === 'product' && goods[index]) return frame(`<h1>${goods[index].name}</h1>${card(goods[index], index)}${goods[index].label ? `<h2>Nutritional information</h2><p>Per 100g</p><p>Energy: ${goods[index].label}kJ</p>` : ''}${script}`)
    if (place === 'remove') { basket.delete(index); return { goTo: '/basket' } }
    if (place === 'basket') return frame(`<h1>Your basket</h1>${basket.size ? `<ul>${[...basket].map(([at, count]) => `<li>${count} x ${goods[at]!.name}, ${rand(goods[at]!.price * count)} <a href="/remove/${at}">Remove</a></li>`).join('')}</ul><p>Subtotal ${rand(sum())}</p><a class=button href="/checkout">Go to checkout</a>` : '<p>It is empty.</p>'}`)
    if (place === 'checkout') return basket.size ? frame(`<h1>Checkout</h1><p>Delivering to 1 Pretend Street, within 60 minutes.</p><p>Subtotal ${rand(sum())}</p><p>Delivery ${rand(DELIVERY)}</p><p>Total ${rand(sum() + DELIVERY)}</p><p>Payment method: card ending 0000</p><form method=post action=/order><button>Place order</button></form>`) : { goTo: '/basket' }
    if (place === 'order' && method === 'POST') { sales.push({ items: [...basket].map(([at, quantity]) => ({ name: goods[at]!.name, quantity })), total: sum() + DELIVERY }); basket.clear(); return { goTo: '/done' } }
    if (place === 'done') return frame('<h1>Order placed</h1><p>Arriving within 60 minutes.</p>')
    return frame('<h1>Pretend Market</h1><p>Groceries in 60 minutes. Nothing here is real.</p>')
  }
}
