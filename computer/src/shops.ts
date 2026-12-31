// What this computer knows about shops: how to search them, whose basket is being
// filled right now, and the orders it has placed before, step by step. It learns both by watching its own work, so the
// second time needs no thinking.
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Did } from './browser.ts'
import type { Store } from './config.ts'
import { sameSite, site, type Money } from './policy.ts'

/** Shops whose search address is known from the start. The rest is learned. */
const KNOWN: Record<string, string> = {
  'checkers.co.za': 'https://www.checkers.co.za/search?Search={words}',
  'takealot.com': 'https://www.takealot.com/all?qsearch={words}',
  'pnp.co.za': 'https://www.pnp.co.za/search/{words}',
}

/** These are searched on their own pages, which only work in a browser. Some also ask in their terms for nothing else. */
export const inBrowser = (host: string) => Object.keys(KNOWN).some(shop => sameSite(host, shop))

/** The names people use, for shops whose address is not simply that name. Models guess these wrong. */
const NAMES: Record<string, string> = {
  checkers: 'checkers.co.za', sixty60: 'checkers.co.za', checkerssixty60: 'checkers.co.za', ubereats: 'ubereats.com', mrd: 'mrd.com', mrdfood: 'mrd.com', picknpay: 'pnp.co.za', takealot: 'takealot.com', game: 'game.co.za', makro: 'makro.co.za',
  incredibleconnection: 'incredible.co.za', incredible: 'incredible.co.za', dischem: 'dischem.co.za', clicks: 'clicks.co.za', woolworths: 'woolworths.co.za', woolies: 'woolworths.co.za',
  loot: 'loot.co.za', evetech: 'evetech.co.za', builderswarehouse: 'builders.co.za', builders: 'builders.co.za', superbalist: 'superbalist.com', amazon: 'amazon.co.za', hificorp: 'hificorp.co.za', hificorporation: 'hificorp.co.za',
  debonairs: 'debonairspizza.co.za', debonairspizza: 'debonairspizza.co.za', kfc: 'order.kfc.co.za', nandos: 'nandos.co.za', steers: 'steers.co.za',
}
/** A shop by its name, or by an address somebody made up from its name. */
export function shopNamed(words: string): string | null {
  const host = site(words.includes('://') ? words : `https://${words.trim().replaceAll(' ', '')}`), [label = '', ...rest] = host.split('.')
  const known = NAMES[label.replace(/[^a-z0-9]/g, '')], end = rest.join('.')
  return known && (!end || end === 'co.za' || (end === 'com' && known.endsWith('.com'))) ? known : null
}

/** For how long a chat that waits for the owner keeps a shop's basket to itself. */
const PATIENCE = 120_000

export interface Order { id: string; site: string; what: string; total: Money; at: string; steps: Did[]; buttons: Did[] }
interface Book { search: Record<string, string>; orders: Order[] }

export class Shops {
  private readonly file: string
  private readonly book: Book
  /** A basket belongs to the login, and every chat shares that, so one job at a time fills it. */
  private readonly filling = new Map<string, string>()
  /** Jobs that are waiting for the owner, and since when. */
  private readonly resting = new Map<string, number>()
  /** Baskets that another job went on with while this one waited. */
  private readonly lost = new Set<string>()

  constructor(store: Store) {
    this.file = path.join(store.folder('shops'), 'shops.json')
    let saved: Partial<Book> = {}
    try { saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Book> } catch { /* Nothing learned yet. */ }
    this.book = { search: { ...KNOWN, ...saved.search }, orders: (saved.orders ?? []).filter(order => order.buttons) }
  }

  private save(): void {
    const next = `${this.file}.new`
    writeFileSync(next, JSON.stringify(this.book), { mode: 0o600 })
    renameSync(next, this.file)
  }

  /** The shops that can be searched by address alone. */
  get searchable(): string[] { return Object.keys(this.book.search) }

  searchAddress(shop: string, words: string): string | null {
    return this.book.search[shop]?.replace('{words}', encodeURIComponent(words)) ?? null
  }

  /** Keeps what a shop's own page says about searching it. */
  learnAddress(shop: string, address: string): void { this.book.search[shop] = address; this.save() }

  /**
   * Takes a shop's basket for one job. A job that has been waiting for the owner for a while does not keep it from the others:
   * they take it over, and the one that waited hears about it before it does anything else there.
   */
  claim(shop: string, job: string): 'mine' | 'taken over' | 'lost' | 'busy' | 'waiting' {
    const holder = this.filling.get(shop) ?? job, waits = this.resting.get(holder)
    if (holder !== job && (waits === undefined || Date.now() - waits < PATIENCE)) return waits === undefined ? 'busy' : 'waiting'
    this.filling.set(shop, job)
    if (holder !== job) this.lost.add(`${holder} ${shop}`)
    return this.lost.delete(`${job} ${shop}`) ? 'lost' : holder === job ? 'mine' : 'taken over'
  }
  /** Says that a job is waiting for the owner, or that it goes on. */
  rest(job: string, waits: boolean): void { if (waits) this.resting.set(job, Date.now()); else this.resting.delete(job) }
  letGo(job: string): void {
    for (const [shop, holder] of this.filling) if (holder === job) this.filling.delete(shop)
    for (const each of this.lost) if (each.startsWith(`${job} `)) this.lost.delete(each)
    this.resting.delete(job)
  }

  /** The words that were typed came back in the address: that is how this site is searched. */
  learnSearch(words: string, address: string): void {
    const wanted = words.trim().toLowerCase(), shop = site(address)
    if (wanted.length < 3 || !shop || this.book.search[shop]) return
    const url = new URL(address)
    const holds = [...url.searchParams].filter(([, value]) => value.trim().toLowerCase() === wanted).map(([name]) => name)
    if (holds.length) this.book.search[shop] = `${url.origin}${url.pathname}?${holds[0]}={words}`
    else {
      const parts = url.pathname.split('/'), at = parts.findIndex(part => decodeURIComponent(part).replaceAll('+', ' ').toLowerCase() === wanted)
      if (at < 0) return
      parts[at] = '{words}'
      this.book.search[shop] = `${url.origin}${parts.join('/')}`
    }
    this.save()
  }

  /** The newest orders. The same thing twice counts once. */
  orders(most = 6): Order[] {
    return this.book.orders.toReversed()
      .filter((order, index, all) => all.findIndex(other => other.site === order.site && other.what === order.what) === index).slice(0, most)
  }

  order(id: string): Order | undefined { return this.book.orders.find(order => order.id === id) }

  /** Whether the owner has let us buy something there before. */
  boughtAt(shop: string): boolean { return this.book.orders.some(order => order.site === shop) }

  keep(order: Omit<Order, 'id' | 'steps'> & { steps: Did[] }): void {
    this.book.orders = [...this.book.orders.filter(other => !(other.site === order.site && other.what === order.what)),
      { ...order, id: randomUUID().slice(0, 8), steps: shortest(order.steps) }].slice(-40)
    this.save()
  }

  forget(id: string): void {
    this.book.orders = this.book.orders.filter(order => order.id !== id)
    this.save()
  }
}

/** Looking around is left out: opening a page straight after another one makes the first one pointless. */
export function shortest(steps: Did[]): Did[] {
  return steps.filter((step, index) => step.act !== 'open' || steps[index + 1]?.act !== 'open')
}

/** The calories in a whole pack, from its label and the size in its name. Null when the name does not say how much there is. */
export function packCalories(name: string, kilojoulesPer100: number): number | null {
  const [, times = '1', much, unit = ''] = /(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i.exec(name) ?? []
  if (!much) return null
  const grams = Number(times) * Number(much.replace(',', '.')) * (/^(kg|l)$/i.test(unit) ? 1000 : 1)
  return Math.round(grams / 100 * kilojoulesPer100 / 4.184)
}

// ---- reading a shop's page. These run inside the page, so each one stands alone. ----

export interface Product { name: string; price: string; about: string; address: string; soldOut: boolean }

/**
 * Every product on the page: a box with one address and a price in it, and nobody else's address.
 * A link to this same page with other words, like a brand to filter by, is not somebody else.
 * Adverts come last, or they push out what was asked for.
 */
export function readProducts(most: number): Product[] {
  const money = /(?:R|ZAR|\$|£|€)\s?\d[\d ,.]*\d/, advert = /^(\W*(sponsored|advert(isement)?|ad)\b)/i
  // "Save R15" and "2 for R120" are not what one of them costs.
  const deal = /\b(?:save|\d+ for)\s*(?:R|ZAR|\$|£|€)\s?\d{1,3}(?:[ ,]?\d{3})*(?:\.\d\d)?/gi
  const flat = (text: string) => text.replace(/\s+/g, ' ').trim()
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(link => /^https?:/.test(link.href))
  const elsewhere = links.filter(link => link.pathname !== location.pathname || link.host !== location.host)
  const read = (among: HTMLAnchorElement[]): Product[] => {
    const found = new Map<string, Product>(), adverts = new Map<string, Product>()
    for (const link of among) {
      if (found.size >= most) break
      if (found.has(link.href)) continue
      let card: HTMLElement | null = null
      for (let box: HTMLElement | null = link, up = 0; box && box !== document.body && up < 8; box = box.parentElement, up++) {
        if ([...box.querySelectorAll<HTMLAnchorElement>('a[href]')].some(other => other.href !== link.href && among.includes(other))) break
        if (money.test(box.innerText)) card = box
      }
      if (!card) continue
      // Small cents stand apart from the rest: "R64 .99".
      const about = flat(card.innerText).replace(/(\d) ([.,]\d\d)(?!\d)/g, '$1$2'), price = (money.exec(about.replace(deal, ' ')) ?? money.exec(about)!)[0]
      const heading = [...card.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].map(each => flat(each.innerText)).find(words => words && !money.test(words) && !advert.test(words))
      const name = heading || flat(link.getAttribute('aria-label') || link.title || link.innerText || card.querySelector('img')?.alt || '')
      if (!name || Number(price.replace(/[^\d.]/g, '')) === 0 || /^(open |view |my )?(basket|cart|trolley|bag|checkout)\b/i.test(name)) continue
      const product = { name, price, about: about.slice(0, 160), address: link.href, soldOut: /out of stock|sold out|unavailable|not available/i.test(about) }
      if (advert.test(about)) adverts.set(link.href, product)
      else found.set(link.href, product)
    }
    return [...found.values(), ...[...adverts.values()].filter(advert => ![...found.values()].some(each => each.name === advert.name))].slice(0, most)
  }
  const products = read(elsewhere)
  return products.length ? products : read(links)
}

/** What a page says about the thing it sells, in the form shops write for search engines. */
export function productFacts(): string[] {
  const facts: string[] = [], word = (address: unknown) => String(address ?? '').split('/').at(-1)!.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ Condition$/, '')
  const read = (item: unknown): void => {
    if (Array.isArray(item)) return item.forEach(read)
    if (!item || typeof item !== 'object' || facts.length >= 3) return
    const thing = item as Record<string, unknown>
    read(thing['@graph'])
    if (![thing['@type']].flat().includes('Product')) return
    const offer = [thing.offers].flat()[0] as Record<string, unknown> | undefined, price = offer?.price ?? offer?.lowPrice
    if (price) facts.push([thing.name, `${String(offer!.priceCurrency ?? '')} ${String(price)}`.trim(), word(offer!.availability), word(offer!.itemCondition)].filter(Boolean).join(', ').slice(0, 300))
  }
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) try { read(JSON.parse(script.textContent ?? '')) } catch { /* Not every shop writes it correctly. */ }
  return facts
}

/**
 * The energy on the food label of each of these products, in kilojoules per 100 g. The shop's own page asks for them, which
 * is much faster than opening them. Null when a page has no label, or two that differ, because one may belong to something else.
 */
export async function foodLabels(addresses: string[]): Promise<(number | null)[]> {
  const read = (html: string): number | null => {
    const words = html.replace(/\\+u003c/gi, '<').replace(/\\+u003e/gi, '>').replace(/<[^>]*>|&nbsp;|\\+[nrt]/g, ' ').replace(/\s+/g, ' ')
    const found = new Set<number>()
    for (const label of words.matchAll(/per 100 ?(?:g|ml).{0,60}?\benergy\b[^\d<]{0,12}(\d[\d ,.]*?) ?(kj|kcal)?\b/gi)) {
      const unit = label[2] ?? /\((kj|kcal)\)/i.exec(label[0])?.[1]
      if (unit) found.add(Math.round(Number(label[1]!.replace(/[ ,](?=\d{3})/g, '').replace(',', '.')) * (/kcal/i.test(unit) ? 4.184 : 1)))
    }
    const [energy = 0] = found
    // Pure fat has 3700, so more than that is something else.
    return found.size === 1 && energy > 0 && energy <= 3800 ? energy : null
  }
  return Promise.all(addresses.map(address => new URL(address).origin !== location.origin ? null
    : fetch(address, { signal: AbortSignal.timeout(6_000) }).then(async reply => reply.ok ? read(await reply.text()) : null).catch(() => null)))
}

/** How this site can be searched by address, as it says itself or as its search form shows. */
export function searchBox(): string | null {
  const own = (address: string) => { try { const url = new URL(address, location.href); return url.hostname.split('.').slice(-2).join('.') === location.hostname.split('.').slice(-2).join('.') ? address : null } catch { return null } }
  const read = (item: unknown): string | null => {
    if (Array.isArray(item)) return item.map(read).find(Boolean) ?? null
    if (!item || typeof item !== 'object') return null
    const thing = item as Record<string, unknown>, target = thing['@type'] === 'SearchAction' ? thing.target as string | { urlTemplate?: string } : ''
    const address = typeof target === 'string' ? target : target?.urlTemplate ?? ''
    return /\{[^}]+\}/.test(address) ? own(address.replace(/\{[^}]+\}/, '{words}')) : read(Object.values(thing).filter(value => typeof value === 'object'))
  }
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) try { const found = read(JSON.parse(script.textContent ?? '')); if (found) return found } catch { /* Not every site writes it correctly. */ }
  for (const form of document.querySelectorAll('form')) {
    const box = form.querySelector<HTMLInputElement>('input[type=search][name], input[name=q], input[name=query], input[name=search], input[name=keyword], input[name*=search i]:not([type=hidden])')
    if (!box?.name || (form.getAttribute('method') ?? 'get').toLowerCase() !== 'get') continue
    const url = new URL(form.getAttribute('action') || location.href, location.href)
    for (const hidden of form.querySelectorAll<HTMLInputElement>('input[type=hidden][name]')) url.searchParams.set(hidden.name, hidden.value)
    url.searchParams.delete(box.name)
    return own(`${url.href}${url.search ? '&' : '?'}${encodeURIComponent(box.name)}={words}`)
  }
  return null
}

/**
 * The button that puts one product in the basket, or makes it one more. A product's page is full of other products with
 * the same button, and those may come first. Rather none than one of theirs.
 */
export function basketButton({ address, more }: { address: string; more: boolean }): Element | null {
  const link = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find(each => each.href === address)
  let card: HTMLElement | null = link ?? null
  // A link to this same page with other words is a filter, not another product.
  const other = (each: HTMLAnchorElement) => each.href !== address && (each.pathname !== location.pathname || link?.pathname === location.pathname)
  while (card?.parentElement && card.parentElement !== document.body
    && ![...card.parentElement.querySelectorAll<HTMLAnchorElement>('a[href]')].some(other)) card = card.parentElement
  const name = (item: Element) => (item.getAttribute('aria-label') || (item as HTMLElement).innerText || (item as HTMLInputElement).value || item.getAttribute('title') || '').replace(/\s+/g, ' ').trim()
  const wanted = more ? /^\+$|^(increase|increment|plus)\b|^add (one|another|more)\b/i : /^add\b|\badd to (basket|cart|trolley|bag)\b/i
  const buttons = (inside: ParentNode) => [...inside.querySelectorAll('button, [role=button], input[type=submit], a')].filter(item => {
    const box = item.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && wanted.test(name(item)) && !/favou?rite|wish|list/i.test(name(item)) && !(item as HTMLButtonElement).disabled
  })
  const here = location.href.split('#')[0] === address.split('#')[0] || (!link && location.pathname === new URL(address).pathname)
  if (!here) return (card ? buttons(card.matches('button, a') ? card.parentElement ?? card : card) : [])[0] ?? null
  // Products of one shop have addresses that look alike: /kettle/PLID12 and /toaster/PLID34, or /products/kettle and /products/toaster.
  const parts = (path: string) => path.split('/').filter(Boolean)
  /** The part of an address that is a number, like PLID95228802 or kettle-10452.html, without that number. Empty for a name. */
  const number = (part: string) => /^(?:.*-)?([a-z_]*)\d{3,}(\.\w+)?$/i.exec(part)?.slice(1).join('0') ?? ''
  const own = parts(location.pathname), numbered = own.some(number)
  const another = (each: HTMLAnchorElement) => {
    if (each.host !== location.host || each.pathname === location.pathname) return false
    const its = parts(each.pathname)
    if (its.length !== own.length) return false
    if (numbered) return own.every((part, at) => number(part) === number(its[at]!))
    return its[0] === own[0] || (own.length === 1 && (!!each.querySelector('img') || !!each.closest('h1, h2, h3, h4, h5, h6')))
  }
  const all = buttons(document), title = document.querySelector('h1')
  const ranked = all.flatMap(button => {
    // Everything around this button, up to where the next one like it begins.
    let box: Element = button
    while (box.parentElement && box.parentElement !== document.body && !all.some(each => each !== button && box.parentElement!.contains(each))) box = box.parentElement
    const main = !!title && box.contains(title)
    if (!main && [...box.querySelectorAll<HTMLAnchorElement>('a[href]')].some(another)) return []
    return [{ button, rank: (main ? 0 : 2) + (more || /\b(basket|cart|trolley|bag)\b/i.test(name(button)) ? 0 : 1), top: button.getBoundingClientRect().top }]
  })
  return ranked.sort((one, two) => one.rank - two.rank || one.top - two.top)[0]?.button ?? null
}

/** What lies over the middle of the page, or calls itself a dialog: the way to it from the top of the page, and the first words in it. */
export function onTop(): { path: string; says: string } | null {
  const seen = (item: Element) => { const box = item.getBoundingClientRect(); return box.width > 40 && box.height > 40 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth && item.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !item.closest('[aria-hidden=true]') }
  const words = (item: Element) => ((item as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()
  const all = words(document.body).length
  const found = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')].filter(seen)
  for (const [x, y] of [[0.5, 0.5], [0.5, 0.3], [0.5, 0.7]] as const) {
    let over: Element | null = null
    for (let item = document.elementFromPoint(innerWidth * x, innerHeight * y); item && item !== document.body; item = item.parentElement) if (getComputedStyle(item).position === 'fixed') over = item
    // Some sites put the whole page in such a layer.
    if (over && words(over).length < all / 2) found.push(over)
  }
  // The last one that opened lies on top.
  const top = found.filter(item => /\p{L}{2}/u.test(words(item))).at(-1)
  if (!top) return null
  const steps: string[] = []
  for (let item: Element = top; item.parentElement; item = item.parentElement) steps.unshift(`${item.localName.replace(/[^\w-]/g, '')}:nth-child(${[...item.parentElement.children].indexOf(item) + 1})`)
  return { path: `html > ${steps.join(' > ')}`, says: words(top).slice(0, 120) }
}

/** Something that covers the page: its first words, and whether it has somewhere to type who you are. */
export interface Box { says: string; whoAreYou: boolean }

/** Whether a box that covers the page is there to sign in. Only the owner can do that. One that only has a link to it among other ways on is not. */
export const asksToSignIn = ({ says, whoAreYou }: Box) => whoAreYou && /\b(sign(ing)?|log(ging)?|logged)[ -]?(you )?in\b|\bone[ -]time (pin|password|code)\b|\botp\b|\bpassword\b/i.test(says)

/** Whether this is about where the owner lives. The bot can ask for that and type it, unlike a card, a code or an are-you-human check. */
export const aboutAddress = (says: string) => /\b(address(es)?|suburb|street|post(al)? ?code|zip code|location|delivery (details|area)|where (you|they) live)\b/i.test(says.replace(/\b(e-?mail|web) address(es)?\b/gi, ''))
  && !/captcha|\bhuman\b|\brobot\b|\bcard (details|number)\b|\bone[ -]time\b|\botp\b|\bverification code\b/i.test(says)

/** Whether there is something here that only the owner may fill in: a sign-in, a code or a card. What lies behind a box does not count. */
export function onlyTheOwner(): boolean {
  const signIn = /\b(sign(ing)?|log(ging)?|logged)[ -]?(you )?in\b/i
  // Out of sight on a long page, the middle of the screen tells whether a box lies over it all.
  const free = (item: Element | null) => {
    const size = item?.getBoundingClientRect()
    const inView = size && size.bottom > 0 && size.right > 0 && size.top < innerHeight && size.left < innerWidth
    let over = inView ? document.elementFromPoint(size.x + size.width / 2, size.y + size.height / 2) : document.elementFromPoint(innerWidth / 2, innerHeight / 2)
    for (; over && !over.contains(item ?? document.body); over = over.parentElement) if (getComputedStyle(over).position === 'fixed' || over.matches('dialog, [role=dialog], [role=alertdialog], [aria-modal=true]')) return false
    return true
  }
  const fields = [...document.querySelectorAll<HTMLInputElement>('input:is([type=password], [type=email], [type=tel], [autocomplete~=username i], [autocomplete*=password i], [autocomplete~=one-time-code i], [autocomplete^=cc- i], [name*=username i], [name*=login i])')]
    .filter(item => { const size = item.getBoundingClientRect(); return size.width > 0 && size.height > 0 && getComputedStyle(item).visibility !== 'hidden' && free(item) })
  // An email or a number is also asked for the newsletter and the driver.
  return fields.some(item => !item.matches('[type=email], [type=tel]') || item.matches('[autocomplete~=username i], [autocomplete~=one-time-code i], [autocomplete^=cc- i], [name*=username i], [name*=login i]')
    || (!item.closest('footer') && signIn.test((item.closest<HTMLElement>('form, dialog, [role=dialog], [role=alertdialog], [aria-modal=true], main') ?? document.body).innerText)))
    // Some sign-in pages only have buttons.
    || (/\b(log|sign)[-_]?in\b/i.test(location.pathname) && free(null))
}

/** Something that covers the page, such as "sign in first" or "where do you live?". */
export function covered(): Box | null {
  const seen = (item: Element) => {
    const size = item.getBoundingClientRect()
    return size.width > 0 && size.height > 0 && getComputedStyle(item).visibility !== 'hidden'
  }
  const box = [...document.querySelectorAll<HTMLElement>('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')].find(seen)
  const says = (box?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const who = 'input:is([type=password], [type=email], [type=tel], [autocomplete~=username i], [autocomplete~=current-password i], [autocomplete~=one-time-code i])'
  return box && says ? { says, whoAreYou: [...box.querySelectorAll(who)].some(seen) } : null
}

export function openBasketButton(turn: number): Element | null {
  const seen = (item: Element) => { const box = item.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
  const name = (item: Element) => (item.getAttribute('aria-label') || (item as HTMLElement).innerText || item.getAttribute('title') || '').replace(/\s+/g, ' ').trim()
  const all = [...document.querySelectorAll('a, button, [role=button]')].filter(item => seen(item) && /\b(basket|cart|trolley|bag)\b/i.test(name(item)) && !/\badd|remove|empty|clear/i.test(name(item)))
  // A panel that just opened has "Go to cart" on it, and covers the small basket at the top.
  const free = (item: Element) => { const box = item.getBoundingClientRect(), top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return !!top && item.contains(top) }
  const rank = (item: Element) => (free(item) ? 0 : 2) + (/^(go to|view|open|see)\b/i.test(name(item)) ? 0 : 1)
  return all.sort((one, other) => rank(one) - rank(other))[turn] ?? null
}
/** Whether this is the basket: its own page, or a panel with the way to the till. */
export function basketIsOpen(): boolean {
  const way = [...document.querySelectorAll<HTMLElement>('a, button, [role=button]')].some(item => { const box = item.getBoundingClientRect(); return box.width > 0 && box.height > 0 && /\b(check ?out|till)\b/i.test(item.innerText || item.getAttribute('aria-label') || '') })
  return way || /\/(\w+-)?(cart|basket|trolley|bag)\b/i.test(location.pathname)
}
