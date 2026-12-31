// The things a bot can do. Each tool says in plain words what it is doing, and
// names what it must ask the owner first. The asking itself happens in run.ts.
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Api, AskBody, Decision, Finished, Job, Person } from './api.ts'
import type { Browsers, Did, Seen, Tab } from './browser.ts'
import type { Env, Store } from './config.ts'
import { tillStep } from './till.ts'
import { Late, toUtc, within } from './time.ts'
import { isOwn, type Event, type Google, type Mail } from './google.ts'
import type { McpTool } from './mcp.ts'
import type { ToolSpec } from './model.ts'
import { meant } from './honest.ts'
import { buys, classify, outside, parseMoney, sameSite, site, totals, wrongTotal, type Money } from './policy.ts'
import type { Hit } from './search.ts'
import { aboutAddress, asksToSignIn, packCalories, shopNamed, type Box, type Order, type Product, type Shops } from './shops.ts'
import { sendWhatsApp, WhatsAppNotLinked } from './whatsapp.ts'

export type Args = Record<string, unknown>
/** What to ask the owner. `key` makes one answer count for the whole job, such as "use this site". */
export type Question = Omit<AskBody, 'callId' | 'batchId'> & { key?: string }
/** The bot asked for something it may not do. The reason goes back to the model. */
export class Refused extends Error {}

export interface Context {
  job: Job
  tab: Required<Tab>
  api: Api
  browsers: Browsers
  google: Google
  env: Env
  store: Store
  mcp: McpTool[]
  /** True once this job has read anything a stranger could have written. */
  tainted: boolean
  /** What the owner was asked to spend, and what they said. */
  deals: Deal[]
  shops: Shops
  /** Products found in shops, under the short names the model sees. */
  shelf: Map<string, Product & { shop: string; tab: string }>
  /** What this job has put in a basket so far, by address. Asking for it again does not add it again. */
  basket: Map<string, number>
  /** What was typed last, to learn how a site is searched. */
  typed: string
  /** What was on the button when the owner was asked, to notice a page that changed since. */
  seen: Map<string, string>
  answers: Map<string, Decision>
  saveDeals(): void
  /** Waits for the owner's answer. */
  settled(deal: Deal): Promise<void>
  search(words: string, tab: Tab): Promise<Hit[]>
  /** The search service that comes with the model, which answers in a second. Null when there is none. */
  quick(words: string): Promise<Hit[]> | null
  /** What searches brought up, for when there is no time left to write about it. */
  found: Hit[]
  /** The shop whose basket this turn is filling, so the till can be planned before the page is there. */
  basketAt?: string
  /** Tells that the owner stopped the job. */
  leaving: AbortSignal
  /** Sends a helper with a fresh mind to look one thing up. */
  help(name: string, question: string): Promise<string>
  /** Gives a teammate a task and waits for how it ended. */
  handOff(body: { callId: string; botId: string; task: string }): Promise<Finished>
}

export interface Deal { id: string; ask: string; question: string; site: string; max: Money; used: boolean; said: 'waiting' | 'yes' | 'no' }

export interface Tool {
  spec: ToolSpec
  label(args: Args): string
  /** Questions from several of these in one turn are shown together, for one tap. */
  together?: boolean
  /** Reading again does no harm, so it is simply repeated after a crash. */
  repeatable?: boolean
  outside?: boolean
  /** Done before anything else in the same turn, because the rest may build on it. */
  first?: boolean
  /** Whether this result speaks for itself, so that the model can go on without its long thinking. */
  clear?(result: string): boolean
  /** Only looks at things. It is left behind when the job runs out of time or is stopped. */
  looks?: boolean
  /** The page it is on is shown to the owner, full size: the picture this teammate picked. */
  shows?: boolean
  /** Which things happen one after another. `own` waits for nothing, and nothing waits for it. */
  lane?: 'own' | 'todo' | 'whatsapp'
  /** What a yes to its question allows. The work goes on meanwhile, up to the button that pays. */
  deal?(args: Args, context: Context): Pick<Deal, 'question' | 'site' | 'max'>
  questions?(args: Args, context: Context, callId: string): Promise<Question[]> | Question[]
  run(args: Args, context: Context, callId: string): Promise<string>
}

const text = (description: string) => ({ type: 'string', description })
function tool(name: string, description: string, properties: Record<string, object>, required: string[], rest: Omit<Tool, 'spec'>): Tool {
  return { spec: { type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } }, ...rest }
}

function need(args: Args, name: string): string {
  const value = args[name]
  if (typeof value !== 'string' || !value.trim()) throw new Refused(`"${name}" is missing.`)
  return value.trim()
}
const maybe = (args: Args, name: string) => typeof args[name] === 'string' && (args[name] as string).trim() ? (args[name] as string).trim() : undefined
const list = (value: unknown, most: number) => (Array.isArray(value) ? value : value === undefined ? [] : [value]).map(item => String(item).trim()).filter(Boolean).slice(0, most)
const where = (address: string) => site(address.includes('://') ? address : `https://${address}`) || short(address)
/** How long one page may take before the rest goes on without it. */
const PAGE = 8_000
/**
 * How long all shops together may take. At SOON the owner gets what is there by then. Only when that is nothing at all
 * do we wait on, until LATEST. Every page beyond the first few adds MORE.
 */
const SOON = 5_000, LATEST = 12_000, MORE = 700
/** Pages at the same time. A laptop with two cores is not helped by eight of them. */
const SIDE = Math.min(Math.max(availableParallelism(), 2), 8)
/** Asking the same shop for the next thing would end the same way. */
const NO_USE = /did not answer|could not be reached|human|turned us away|went wrong on its side/
const sentence = (error: Error) => error.message.split('\n')[0]!.slice(0, 200)
const whyNot = (error: Error) => `  COULD NOT CHECK: ${sentence(error)}`
/** The pages that a site names in place of one it does not have. */
const others = (error: Error) => /has no such page/.test(error.message) ? error.message.split('\n').slice(1, 11).map(line => `\n  ${line.slice(0, 220)}`).join('') : ''
const hitLines = (hits: Hit[]) => hits.map(hit => `  - ${hit.title}, ${hit.address}${hit.about ? `\n    ${hit.about}` : ''}`).join('\n') || '  nothing found'
const short = (value: unknown, max = 60) => { const flat = String(value ?? '').replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat }

// ---- people ---------------------------------------------------------------------

export function findPerson(people: Person[], who: string): Person | undefined {
  const name = who.trim().toLowerCase()
  const exact = people.find(person => person.name.toLowerCase() === name || person.email?.toLowerCase() === name)
  if (exact) return exact
  const partly = people.filter(person => person.name.toLowerCase().split(/\s+/).includes(name))
  return partly.length === 1 ? partly[0] : undefined
}

/** One question about writing to someone. Trusted people skip it, on the server's word. */
function toPerson(person: Person | undefined, title: string, detail: string): Question {
  return { kind: 'approval', title, detail, canAlways: !!person, ...(person ? { ruleKey: `person:${person.id}` } : {}) }
}

/** Undoing something the owner asked for needs no second yes. After reading what strangers wrote it does. */
const sure = (title: (args: Args) => string) => (args: Args, { tainted }: Context): Question[] => tainted
  ? [{ kind: 'approval', title: title(args), detail: 'I read something outside our chat before this, so I am checking with you.', canAlways: false }] : []

// ---- time ------------------------------------------------------------------------

export function when(value: string, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone })
    .format(new Date(value))
}
function localTime(args: Args, name: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?$/.exec(need(args, name))
  if (!match || Number.isNaN(Date.parse(`${match[1]}T${match[2]}:00Z`))) throw new Refused(`Write "${name}" as local time, like 2026-12-28T10:00.`)
  return `${match[1]}T${match[2]}:00`
}
const spoken = (local: string) => when(`${local}Z`, 'UTC')

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** "0 7 * * MON-FRI" the way a person would say it. */
export function spokenCron(cron: string): string {
  const [minute = '', hour = '', day = '', month = '', weekday = ''] = cron.trim().split(/\s+/)
  const name = (part: string) => DAYS[/^\d$/.test(part) ? Number(part) % 7 : DAYS.findIndex(each => each.slice(0, 3).toLowerCase() === part.toLowerCase())]
  const days = weekday.split(',').map(part => part.split('-').map(name))
  const at = /^\d+$/.test(minute) && /^\d+(,\d+)*$/.test(hour) ? ` at ${hour.split(',').map(each => `${each.padStart(2, '0')}:${minute.padStart(2, '0')}`).join(' and ')}` : /^\d+$/.test(minute) && hour === '*' ? ', every hour' : ''
  if (!at || !/^[*?]$/.test(month)) return `on the schedule ${cron}`
  if (/^[*?]$/.test(day) && /^[*?]$/.test(weekday)) return `every day${at}`
  if (/^[*?]$/.test(day) && days.flat().every(Boolean)) return `every ${days.map(part => part.join(' to ')).join(' and ')}${at}`
  return /^\d+$/.test(day) && /^[*?]$/.test(weekday) ? `on day ${day} of every month${at}` : `on the schedule ${cron}`
}

function guests(event: Event) { return (event.attendees ?? []).filter(guest => !guest.self && !guest.resource) }
function describe(event: Event, people: Person[], zone: string): string {
  const start = event.start.dateTime ? when(event.start.dateTime, zone) : `${event.start.date} (all day)`
  const end = event.end.dateTime ? when(event.end.dateTime, zone).split(', ').at(-1) : ''
  const who = guests(event).map(guest => {
    const person = findPerson(people, guest.email)
    return person ? `${person.name}${person.flexible ? ' (flexible)' : ''}` : guest.displayName ? `${guest.displayName} <${guest.email}>` : guest.email
  })
  return `[${event.id}] ${start}${end ? ` to ${end}` : ''}: ${event.summary ?? '(no title)'}${event.location ? `, at ${event.location}` : ''}`
    + `${who.length ? `, with ${who.join(', ')}` : ', nobody else invited'}${isOwn(event) ? '' : ', organised by someone else'}`
    + `${event.recurringEventId ? ', one of a series' : ''}${event.description ? `. Notes: ${short(event.description, 200)}` : ''}`
}

/** The times already taken then. Only times: titles may have been written by other people. */
async function clashes(context: Context, start: string, end: string, except?: string): Promise<string[]> {
  const { google, env } = context
  return (await google.list(toUtc(start, env.timezone), toUtc(end, env.timezone)))
    .filter(event => event.id !== except && event.start.dateTime && !event.attendees?.some(guest => guest.self && guest.responseStatus === 'declined'))
    .map(event => `${when(event.start.dateTime!, env.timezone)} to ${when(event.end.dateTime!, env.timezone).split(', ').at(-1)}`)
}

async function aboutEvent(event: Event, context: Context, title: string, change: string): Promise<Question[]> {
  const invited = guests(event)
  if (!invited.length) return [{ kind: 'approval', title, detail: change, ruleKey: 'calendar.own', canAlways: true }]
  const known = invited.map(guest => findPerson(context.job.people, guest.email))
  if (known.length > 1 && known.every(person => person?.trusted)) return []
  const firm = known.filter(person => person && !person.flexible).map(person => person!.name)
  return [toPerson(known.length === 1 ? known[0] : undefined, title, `${change}\nGoogle tells the guests: ${invited.map((guest, index) => known[index]?.name ?? guest.email).join(', ')}.`
    + (firm.length ? `\nYou have not marked ${firm.join(', ')} as flexible.` : ''))]
}

// ---- browser ---------------------------------------------------------------------

const page = (seen: Seen) => outside(seen.url, `${seen.title}\n${seen.text}`)
const ELEMENT = text('Element number from the latest page, such as e12')

/** Whether the owner has agreed to this site. While they are still thinking about it, that is enough for a shop they have used before. */
async function agreedSite(context: Context, host: string): Promise<boolean> {
  const deal = context.deals.findLast(each => sameSite(host, each.site) && each.said !== 'no')
  if (deal?.said !== 'waiting' || context.shops.boughtAt(deal.site)) return !!deal
  return saidYes(context, deal)
}
async function saidYes(context: Context, deal: Deal): Promise<boolean> {
  if (deal.said === 'waiting') await context.settled(deal)
  if (deal.said === 'no') throw new Refused(`The owner said no to "${deal.question}".`)
  return true
}
async function maySite(context: Context, on?: string): Promise<{ host: string; questions: Question[] }> {
  const host = on ?? site(await context.browsers.where(context.tab))
  if (!host) throw new Refused('Open a page first.')
  if (await agreedSite(context, host)) return { host, questions: [] }
  // The owner named a shop and this is another one: that is theirs to decide, each time, whatever they allowed this site before.
  const named = meant(context.job.goal, host, context.browsers.triedIn(context.tab.chat), context.browsers.shownBy(context.tab.chat, host))
  if (named) return { host, questions: [{ key: `site:${host}`, kind: 'approval', title: `Use ${host} instead of ${named}?`,
    detail: `You asked for ${named}. ${context.job.bot.name} wants to click and type on ${host} in its place, for: ${short(context.job.goal, 200)}\nIt still asks before it sends, deletes or pays for anything.`, canAlways: false }] }
  return { host, questions: [{ key: `site:${host}`, kind: 'approval', title: `Use ${host}?`,
    detail: `${context.job.bot.name} wants to click and type on this site for: ${short(context.job.goal, 200)}\nIt still asks before it sends, deletes or pays for anything.`,
    ruleKey: `browser:${host}`, canAlways: true }] }
}

interface Shelf { shop: string; home: string }
/** When everybody who is looking has to stop. It is set to zero once the answer is on its way. */
interface Clock { until: number }
/**
 * What a shop has under these words. An empty list is its answer too. `silent` keeps why a shop is no use, so that it is asked only once.
 * When the clock has run out nothing new is started.
 */
async function stock({ browsers, shops }: Context, tab: Required<Tab>, { shop, home }: Shelf, item: string, most: number, silent: Map<string, string>, clock: Clock): Promise<Product[]> {
  const inTime = <T>(work: () => Promise<T>) => { const left = clock.until - performance.now(); return left > 0 ? within(work(), left) : Promise.reject(new Error(STILL)) }
  let why = silent.get(shop) ?? ''
  try {
    if (why) throw new Error(why)
    const learned = shops.searchAddress(shop, item)
    const found = learned ? await inTime(() => browsers.products(tab, learned, most)).catch((error: Error) => { why = sentence(error); return null }) : null
    if (found) return found
    // A site that does not answer at all will not answer on its home page either.
    if (!NO_USE.test(why)) {
      const address = await inTime(() => browsers.searchedAt(tab, home))
      if (address && address.replace('{words}', encodeURIComponent(item)) !== learned) {
        const products = await inTime(() => browsers.products(tab, address.replace('{words}', encodeURIComponent(item)), most))
        shops.learnAddress(shop, address)
        return products
      }
      why ||= 'its page does not say how to search it.'
    }
  } catch (error) { why ||= error instanceof Late ? STILL : sentence(error as Error) }
  if (NO_USE.test(why)) silent.set(shop, why)
  throw new Error(why)
}
const STILL = 'it was still loading when the time was up.'

/** Waits for all of it until `soon`. From then on something useful is enough, and at `latest` it ends whatever there is. */
async function enough(all: Promise<unknown>, useful: () => boolean, soon: number, latest: number): Promise<void> {
  const from = performance.now()
  let over = false
  const end = all.then(() => {}, () => {}).finally(() => { over = true })
  await within(end, soon).catch(() => {})
  while (!over && !useful() && performance.now() - from < latest) await new Promise(resolve => setTimeout(resolve, 50))
}

const plainWords = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
/**
 * The search results that are about this thing in this shop, best first: its name in the title says more than a mention, and a price is what we came for.
 * `elsewhere` takes pages of others, such as price trackers, as long as they name the shop and a price.
 */
function about(item: string, shop: string, hits: Hit[], elsewhere = false): Hit[] {
  const wanted = plainWords(item).match(/[\p{L}\d]{3,}/gu)?.map(word => word.replace(/s$/, '')) ?? [], seen = new Set<string>()
  const score = ({ title, address, about: says }: Hit) => {
    const name = plainWords(`${title} ${address}`), rest = plainWords(says)
    const hit = wanted.filter(word => name.includes(word)).length, mentioned = wanted.filter(word => name.includes(word) || rest.includes(word)).length
    return mentioned * 2 < wanted.length ? 0 : 1 + hit * 2 + mentioned + (PRICED.test(says) ? 2 : 0)
  }
  const fits = (hit: Hit) => elsewhere ? PRICED.test(hit.about) && plainWords(`${hit.title} ${hit.address} ${hit.about}`).includes(called(shop)) : sameSite(site(hit.address), shop)
  return hits.filter(hit => fits(hit) && !seen.has(hit.title) && !!seen.add(hit.title)).map(hit => ({ hit, worth: score(hit) }))
    .filter(({ worth }) => worth).sort((one, other) => other.worth - one.worth).map(({ hit }) => hit)
}
/** What people call a shop: the longest part of its address that is not an ending. */
const called = (shop: string) => shop.split('.').slice(0, -1).reduce((one, other) => other.length > one.length ? other : one, '')
const PRICED = /(\bR|\$|€|£)\s?\d|\d\s?(rand|USD|EUR|GBP|ZAR)\b/i

/**
 * Looks for things in several shops. The search service is asked about all of them at once and answers in a second.
 * Meanwhile the browser looks at the live prices of the shops it can search by address. Other shops are only opened when
 * there is nothing else to go on. When the time is up, what is there by then is the answer: one slow shop never costs us the others.
 */
async function around(context: Context, id: string, places: Shelf[], items: string[]): Promise<string> {
  const jobs = places.flatMap(place => items.map((item, turn) => ({ place, item, tab: { chat: context.job.threadId, run: `${context.job.id}/find${id}-${place.shop}-${turn}` },
    products: null as Product[] | null, hits: [] as Hit[], why: '', busy: false })))
  // Comparing one thing deserves a longer look than a shopping list.
  const most = jobs.length > 6 ? 6 : 15, links = items.length < 4, silent = new Map<string, string>()
  const known = (job: typeof jobs[number]) => !!context.shops.searchAddress(job.place.shop, '')
  // Somebody who names one shop wants to know what that shop says. A search may be months behind.
  const named = places.length === 1
  const extra = Math.max(0, jobs.filter(known).length - 4) * MORE, clock = { until: performance.now() + LATEST + extra }
  let over = false
  const live = async (job: typeof jobs[number]) => {
    if (over) return
    job.busy = true
    try { job.products = await stock(context, job.tab, job.place, job.item, most, silent, clock) } catch (error) { job.why = (error as Error).message }
    job.busy = false
    // Whatever comes in after the answer is of no use, and a page that goes on loading slows down everything else.
    if (over) await context.browsers.release(job.tab)
  }
  const asked = jobs.map(job => context.quick(`${job.item} site:${job.place.shop}`)?.catch(() => []).then(async hits => {
    job.hits = about(job.item, job.place.shop, hits)
    // Some shops keep search services out. Others write about their prices.
    if (!job.hits.length) job.hits = about(job.item, job.place.shop, await context.quick(`${job.item} ${called(job.place.shop)} price`)?.catch(() => []) ?? [], true)
  }) ?? null)
  const first = jobs.filter(job => named || known(job) || !asked[0]), later = jobs.filter(job => !first.includes(job))
  const all = Promise.all([each(first, SIDE, live), Promise.all(asked).then(async () => {
    // One or two shops the service knows nothing about may be opened. Six of them would take too long.
    const blank = later.filter(job => !job.hits.length)
    for (const job of blank) job.why = 'nothing about it came up in a search.'
    if (places.length <= 2) await each(blank, SIDE, live)
  })])
  await enough(all, () => jobs.some(job => job.products?.length || (!named && job.hits.length)), SOON + extra, LATEST + extra)
  const left = clock.until - performance.now()
  over = true
  clock.until = 0
  for (const job of jobs) if (job.busy) { job.why ||= STILL; void context.browsers.release(job.tab) }
  // Without a search service, an ordinary search engine may still remember something.
  if (!asked[0]) await each(jobs.filter(job => !job.products).slice(0, 4), SIDE, async job => {
    job.hits = await within(context.search(`${job.item} site:${job.place.shop}`, { chat: job.tab.chat, run: `${job.tab.run}/search` }), Math.max(left, 2_000)).then(hits => about(job.item, job.place.shop, hits), () => [])
  })
  return jobs.map(job => {
    const { place: { shop }, item, tab, products, hits, why } = job, some = hits.slice(0, places.length > 3 ? 3 : 5)
    context.found.push(...(products?.length ? [] : some))
    const lines = products ? products.map(product => {
      const more = most > 6 ? product.about.replace(product.name, '').replace(product.price, '').trim().slice(0, 80) : ''
      return shelved(context, tab, shop, product, `${product.soldOut ? ', SOLD OUT' : ''}${more ? ` (${more})` : ''}${links ? `, ${product.address}` : ''}`)
    }).join('\n') || '  This shop has nothing under those words. That is its answer, so there is no need to try it again.'
      : some.length ? `${why ? `  COULD NOT CHECK THE SHOP ITSELF: ${why}\n` : ''}  From a search, not from the shop itself just now. Good enough to compare, but say "about" with these prices, and from when they are if it says so:\n${hitLines(some)}`
        : `  COULD NOT CHECK THE SHOP ITSELF: ${why || STILL}`
    return `${item}, at ${shop}:\n${lines}`
  }).join('\n')
}

/** One product for the model to read, kept under a short name. */
function shelved({ shelf }: Context, tab: Required<Tab>, shop: string, product: Product, more: string): string {
  const id = `p${shelf.size + 1}`
  shelf.set(id, { ...product, shop, tab: tab.run })
  return `  [${id}] ${product.name}, ${product.price}${more}`
}

/** Food with a limit on calories, by its labels. One shop with something that fits is enough: the slower ones are not waited for. */
async function foodUnder(context: Context, id: string, places: Shelf[], items: string[], calories: number): Promise<string> {
  type Food = Product & { tab: Required<Tab>; label: number | null; energy: number | null }
  const silent = new Map<string, string>(), found = new Map(places.map(({ shop }) => [shop, items.map((): Food[] => [])]))
  // Shops that can be searched straight away go first.
  const known = ({ shop }: Shelf) => context.shops.searchAddress(shop, '') ? 0 : 1
  const jobs = places.toSorted((one, other) => known(one) - known(other)).flatMap(place => items.map((item, turn) => ({ place, item, turn })))
  const open = new Map(places.map(({ shop }) => [shop, items.length])), PLENTY = 5, trouble = new Map<string, string>()
  const fits = ({ energy }: Food) => !!energy && energy <= calories
  const clock = { until: performance.now() + LATEST * 1.5 }, busy = new Set<Required<Tab>>()
  let winner = '', over = false
  const all = each(jobs, SIDE, async ({ place, item, turn }, index) => {
    if (over) return
    const { shop } = place, tab = { chat: context.job.threadId, run: `${context.job.id}/find${id}-${index}` }
    busy.add(tab)
    try {
      const products = (await stock(context, tab, place, item, 15, silent, clock)).filter(product => !product.soldOut)
      // Without a size in its name a label says nothing about the whole pack.
      const sized = products.filter(({ name }) => packCalories(name, 100) !== null), labels = await within(context.browsers.labels(tab, sized), 8_000).catch(() => [])
      found.get(shop)![turn] = products.map(product => { const label = labels[sized.indexOf(product)] ?? null; return { ...product, tab, label, energy: label && packCalories(product.name, label) } })
    } catch (error) { trouble.set(shop, (error as Error).message) }
    busy.delete(tab)
    if (over) return context.browsers.release(tab)
    open.set(shop, open.get(shop)! - 1)
    const good = new Set(found.get(shop)!.flat().filter(fits).map(food => food.address)).size
    if (good >= PLENTY || (good && !open.get(shop))) winner ||= shop
  })
  // One shop with plenty ends it at once. After a while anything that fits will do.
  await enough(all, () => !!winner, 0, LATEST)
  await enough(all, () => !!winner || [...found.values()].flat(2).some(fits), 0, LATEST / 2)
  over = true
  clock.until = 0
  for (const tab of busy) void context.browsers.release(tab)
  return places.map(({ shop }) => {
    const shelves = found.get(shop)!
    // The first of every search, then the second of every search: that keeps some variety.
    const all = Array.from({ length: 15 }, (_none, row) => shelves.flatMap(shelf => shelf[row] ?? [])).flat()
    const foods = all.filter((food, at) => all.findIndex(other => other.address === food.address) === at)
    if (!foods.length) return `${shop}: ${open.get(shop) && winner ? `not waited for, because ${winner} already had enough.` : trouble.has(shop) || open.get(shop) ? `COULD NOT CHECK: ${trouble.get(shop) ?? STILL}` : 'has nothing under those words.'}`
    const good = foods.filter(fits), over = foods.filter(({ energy }) => energy && energy > calories), blank = foods.filter(({ energy }) => !energy)
    return [`${shop}, with the calories in the whole pack worked out from its label:`,
      ...good.slice(0, 12).map(food => shelved(context, food.tab, shop, food, `, ${food.energy} calories (${food.label} kJ per 100 g), ${food.address}`)),
      ...(good.length ? [] : [`  Nothing here has a label that says ${calories} calories or less.`]),
      ...(over.length ? [`  Too many calories: ${over.slice(0, 6).map(({ name, energy }) => `${name} (${energy})`).join(', ')}`] : []),
      ...(blank.length ? ['  Without a label, so never say how many calories these have:', ...blank.slice(0, 4).map(food => shelved(context, food.tab, shop, food, ''))] : [])].join('\n')
  }).join('\n')
}

/** A shop as the model writes it, "www.shop.com" or a whole address, as the site it is on. */
const shopOf = (args: Args, name = 'shop') => shopAddress(need(args, name))
function shopAddress(shop: string): string {
  const known = shopNamed(shop)
  if (known) return known
  const host = site(shop.includes('://') ? shop : `https://${shop}`)
  if (!sameSite(host, shop)) throw new Refused(`I do not know "${short(shop)}" by name. Give its web address, like ubereats.com. web_search finds it.`)
  return host
}
function limitOf(args: Args): Money {
  const max = parseMoney(args.max_total, args.currency)
  if (!max) throw new Refused('Give the limit as a number and a currency, like 250 and ZAR.')
  return max
}
const upTo = (max: Money) => `up to ${max.currency} ${max.amount.toFixed(2)} in total`

/** Every chat uses the same logins, so two jobs at one shop would fill one basket. Says so when another one had already begun there. */
function mine({ shops, job, basket }: Context, shop: string): string {
  const now = shops.claim(shop, job.id)
  if (now === 'busy') throw new Refused(`Another chat is busy with the basket at ${shop}. Tell the owner to finish or stop that one first.`)
  if (now === 'waiting') throw new Refused(`Another chat has just asked the owner something about its basket at ${shop}. Tell the owner to answer or stop that one first.`)
  if (now === 'lost') {
    basket.clear()
    throw new Refused(`While you waited for the owner, another chat used the basket at ${shop}. Open the basket and look: take out what is not part of this order, put in what is missing, and check the total again.`)
  }
  return now === 'taken over' ? `Another chat had begun with the basket at ${shop} and is still waiting for the owner. Take out what is not part of this order.\n` : ''
}

/** Puts things in the basket. The pages load side by side, but the basket fills one by one, or a shop may lose some. */
async function fill(context: Context, wanted: { name: string; address: string; quantity: number; tab?: string }[]): Promise<{ seen: Seen; lines: string[]; box: Box | undefined }> {
  const { browsers, job, tab } = context, lines = [mine(context, site(wanted[0]!.address)).trim()].filter(Boolean)
  const tabs = wanted.map((item, index) => ({ chat: job.threadId, run: item.tab ?? `${job.id}/buy${index}` }))
  await each(wanted, 6, async (item, index) => { if (!item.tab) await browsers.products(tabs[index]!, item.address, 1).catch(() => []) })
  let stuck = -1, box: Box | undefined
  const put: { name: string; address: string; quantity: number }[] = []
  for (const [index, { name, address, quantity: all }] of wanted.entries()) {
    const have = context.basket.get(address) ?? 0, quantity = all - have
    if (quantity <= 0) { lines.push(`- ${have} x ${name}: already in the basket`); continue }
    const { wrong, asks } = stuck >= 0 ? { wrong: 'not tried yet', asks: undefined }
      : await browsers.addToBasket(tabs[index]!, address, quantity).catch((error: Error) => ({ wrong: error.message.split('\n')[0], asks: undefined }))
    if (asks) { stuck = index; box = asks }
    if (!asks && !wrong) context.basket.set(address, all)
    put.push({ name, address, quantity })
    lines.push(`- ${quantity} x ${name}: ${asks ? 'the shop wants something first' : wrong ?? 'added'}`)
  }
  if (put.length) await browsers.noted(tab, { act: 'basket', items: put })
  // The basket belongs to the shop, not to a tab, so any of them can show it.
  const seen = stuck >= 0 ? await browsers.moveTo(tabs[stuck]!, tab) : await browsers.basket(tabs[0]!, tab)
  // The shop has the last word on what is in there, not the button that was pressed.
  if (stuck < 0) for (const name of await browsers.missing(tab, put.filter(item => context.basket.has(item.address)).map(item => item.name))) lines.push(`- NOT SEEN IN THE BASKET: ${name}. Look at the page below: the shop may have put in something else. Never go on with the wrong thing.`)
  return { seen, lines, box }
}

/** The till is done, and only paying is left. */
const READY = /^This is the last page\./m
/** Through the till, from the basket to the last button before paying. */
async function toTheLastButton(context: Context, choices: string[]): Promise<string> {
  const { browsers, tab } = context
  mine(context, site(await browsers.where(tab)))
  const { seen, did, end } = await browsers.till(tab, choices, context.leaving)
  const went = did.length ? `Pressed: ${did.map(each => short(each, 50)).join(', ')}.\n` : ''
  return `${went}${'last' in end ? `This is the last page. Check what is in the order, where it goes and the total, then use pay on "${end.label}" [ref=${end.last}].` : `${end.stop} Do that on the page below, then use checkout again for the rest.`}\n${page(seen)}`
}

/** Does something to every item, a few at a time. */
async function each<T>(items: T[], most: number, work: (item: T, index: number) => Promise<void>): Promise<void> {
  const queue = [...items.entries()]
  await Promise.all(Array.from({ length: most }, async () => { for (let next = queue.shift(); next; next = queue.shift()) await work(next[1], next[0]) }))
}

const everyone: Tool[] = [
  tool('tell_owner', 'Send the owner a short message now, while you keep working. Use it sparingly.', { message: text('What to say') }, ['message'], {
    label: () => 'Sent you a message', repeatable: true, run: async (args, { api, job }, id) => { await api.say(job.id, id, need(args, 'message')); return 'Sent.' } }),

  tool('ask_owner', 'Ask the owner one question and wait for the answer. Only for things you cannot find out or decide yourself. Never for permission: the tools ask for that.', {
    question: text('One short question'), choices: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Likely answers to tap' } }, ['question'], {
    label: args => `Asked: ${short(args.question)}`, together: true, repeatable: true, lane: 'own',
    questions: args => [{ kind: 'question', title: need(args, 'question').slice(0, 300), detail: '', canAlways: false,
      choices: Array.isArray(args.choices) ? args.choices.map(choice => short(choice, 100)).filter(Boolean).slice(0, 5) : [] }],
    run: async (_args, { answers }, id) => `The owner answered: ${answers.get(id)?.answer ?? 'yes'}` }),

  tool('remember', 'Save one lasting fact about the owner, in their words. Not for passing details.', { fact: text('One sentence') }, ['fact'], {
    label: args => `Remembered: ${short(args.fact)}`, repeatable: true, lane: 'own',
    questions: (args, { tainted }) => tainted ? [{ kind: 'approval', title: `Remember this? "${short(need(args, 'fact'), 200)}"`, detail: 'I read this somewhere outside our chat, so I am checking with you.', canAlways: false }] : [],
    run: async (args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'remember', { fact: need(args, 'fact').slice(0, 500) })) }),

  tool('save_person', 'Add or update someone in the owner\'s people list. Set flexible to true when the owner says plans with them can move or that they are not that important.', {
    name: text('Name'), relation: text('Who they are to the owner'), email: text('Email'), phone: text('WhatsApp number with country code, like +27820000000'),
    notes: text('Anything useful'), flexible: { type: 'boolean', description: 'Plans with them can move' } }, ['name'], {
    label: args => `Remembered ${short(args.name)}`, repeatable: true, first: true, lane: 'own',
    questions: (args, { tainted }) => tainted ? [{ kind: 'approval', title: `Remember ${short(need(args, 'name'))}?`,
      detail: Object.entries(args).map(([key, value]) => `${key}: ${String(value)}`).join('\n').slice(0, 2_000), canAlways: false }] : [],
    run: async (args, { api, job }, id) => {
      const { person } = await api.tool<{ person: Person }>(job.id, id, 'save_person', args)
      job.people = [...job.people.filter(item => item.id !== person.id), person]
      return `Saved ${person.name}.`
    } }),

  tool('todo_add', 'Add a to-do for the owner, when they ask for one. Never in place of what they asked for: a message to send is not a to-do.', { title: text('What to do'), due_at: text('Due time with offset, like 2026-12-28T10:00:00+02:00') }, ['title'], {
    label: args => `Added a to-do: ${short(args.title)}`, repeatable: true, lane: 'todo', run: async (args, { api, job, env }, id) => JSON.stringify(await api.tool(job.id, id, 'todo_add', { ...args, timezone: env.timezone })) }),
  tool('todo_list', 'List the owner\'s open to-dos.', {}, [], {
    label: () => 'Checked your to-dos', repeatable: true, lane: 'todo', run: async (_args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'todo_list', {})) }),
  tool('todo_done', 'Mark a to-do as done.', { id: text('The to-do id') }, ['id'], {
    label: () => 'Ticked off a to-do', repeatable: true, lane: 'todo', run: async (args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'todo_done', args)) }),

  tool('chats_find', 'Find the owner\'s other chats, by words in them, or the newest ones. Use it when they mention something from another chat.', { words: text('Words to look for. Leave out for the newest chats') }, [], {
    label: args => maybe(args, 'words') ? `Looked for "${short(args.words, 40)}" in your chats` : 'Looked at your other chats', repeatable: true, looks: true, lane: 'own', outside: true,
    run: async (args, { api, job }, id) => {
      const { chats } = await api.tool<{ chats: { id: string; title: string; updatedAt: string; snippet: string }[] }>(job.id, id, 'chats_find', { words: maybe(args, 'words') })
      return outside('other chats', chats.map(chat => `[${chat.id}] ${chat.title} (${chat.updatedAt.slice(0, 10)}): ${chat.snippet}`).join('\n') || 'No other chat has that.')
    } }),
  tool('chat_read', 'Read the end of another chat.', { id: text('The id in square brackets') }, ['id'], {
    label: () => 'Read another chat', repeatable: true, looks: true, lane: 'own', outside: true,
    run: async (args, { api, job }, id) => {
      const { title, lines } = await api.tool<{ title: string; lines: { author: string; text: string; at: string }[] }>(job.id, id, 'chat_read', { id: need(args, 'id').replace(/[[\]]/g, '') })
      return outside('other chats', `${title}\n${lines.map(line => `${line.author === 'user' ? 'Owner' : line.author}: ${line.text}`).join('\n')}`)
    } }),

  tool('person_forget', 'Remove someone from the owner\'s people list.', { name: text('Name') }, ['name'], {
    label: args => `Removed ${short(args.name)} from your people`, repeatable: true, questions: sure(args => `Remove ${short(need(args, 'name'))} from your people?`),
    run: async (args, { api, job }, id) => {
      const { forgotten } = await api.tool<{ forgotten: string }>(job.id, id, 'person_forget', { name: need(args, 'name') })
      job.people = job.people.filter(person => person.name !== forgotten)
      return `${forgotten} is gone.`
    } }),

  tool('routine_add', 'Set up something you do on a schedule. The owner confirms it.', { title: text('Short name'), instruction: text('Everything you need to know when it runs, since you start fresh'),
    cron: text('Five-part schedule in the owner\'s time: minute hour day month weekday, like 0 7 * * MON-FRI') }, ['title', 'instruction', 'cron'], {
    label: args => `Set up a routine: ${short(args.title)}`, repeatable: true,
    questions: args => [{ kind: 'approval', title: `Start the routine "${short(need(args, 'title'))}"?`, detail: `When: ${spokenCron(need(args, 'cron'))}\nWhat: ${need(args, 'instruction')}`, canAlways: false }],
    run: async (args, { api, job, env }, id) => JSON.stringify(await api.tool(job.id, id, 'routine_add', { ...args, timezone: env.timezone })) }),
  tool('routine_list', 'List the routines the owner has, with their ids.', {}, [], {
    label: () => 'Looked at your routines', repeatable: true, looks: true, run: async (_args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'routine_list', {})) }),
  tool('routine_change', 'Change a routine, or pause it with enabled false.', { id: text('The id from routine_list'), title: text('New name'), instruction: text('New full instruction'), cron: text('New schedule, like 0 7 * * MON-FRI'),
    enabled: { type: 'boolean', description: 'False pauses it, true starts it again' } }, ['id'], {
    label: () => 'Changed a routine', repeatable: true,
    questions(args, context) {
      const what = [maybe(args, 'title') && `Name: ${maybe(args, 'title')}`, maybe(args, 'cron') && `When: ${spokenCron(maybe(args, 'cron')!)}`, maybe(args, 'instruction') && `What: ${maybe(args, 'instruction')}`, args.enabled === true && 'It starts running again.'].filter(Boolean)
      return what.length || context.tainted ? [{ kind: 'approval', title: 'Change this routine?', detail: what.join('\n') || 'It stops for now.', canAlways: false }] : []
    },
    run: async (args, { api, job, env }, id) => JSON.stringify(await api.tool(job.id, id, 'routine_change', { ...args, ...(maybe(args, 'cron') ? { timezone: env.timezone } : {}) })) }),
  tool('routine_remove', 'Remove a routine for good.', { id: text('The id from routine_list'), title: text('Its name') }, ['id', 'title'], {
    label: args => `Removed the routine "${short(args.title)}"`, repeatable: true, questions: sure(args => `Remove the routine "${short(need(args, 'title'))}"?`),
    run: async (args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'routine_remove', { id: need(args, 'id') })) }),

  tool('read_skill', 'Read the saved steps for something the owner has taught you.', { name: text('Skill name') }, ['name'], {
    label: args => `Read the skill "${short(args.name)}"`, repeatable: true, lane: 'own', run: async (args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'read_skill', args)) }),
  tool('save_skill', 'Save how to do something so you can repeat it later. The owner confirms it.', { name: text('Short name'), use_when: text('When to use it'), steps: text('Numbered steps in plain words') }, ['name', 'use_when', 'steps'], {
    label: args => `Saved the skill "${short(args.name)}"`, repeatable: true,
    questions: args => [{ kind: 'approval', title: `Save the skill "${short(need(args, 'name'))}"?`, detail: need(args, 'steps').slice(0, 6_000), canAlways: false }],
    run: async (args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'save_skill', args)) }),

  tool('skill_forget', 'Forget the saved steps for something.', { name: text('Skill name') }, ['name'], {
    label: args => `Forgot how to do "${short(args.name)}"`, repeatable: true, questions: sure(args => `Forget how to do "${short(need(args, 'name'))}"?`),
    run: async (args, { api, job }, id) => JSON.stringify(await api.tool(job.id, id, 'skill_forget', { name: need(args, 'name') })) }),

  tool('ask_teammate', 'Give a teammate a task and wait for the result. Say everything they need: they cannot see this chat.', { name: text('Teammate name'), task: text('The full task') }, ['name', 'task'], {
    label: args => `Asked ${short(args.name)} for help`, repeatable: true, lane: 'own', outside: true,
    run: async (args, context, id) => {
      const mate = context.job.teammates.find(item => item.name.toLowerCase() === need(args, 'name').replace(/^@/, '').toLowerCase())
      if (!mate) throw new Refused(`There is no teammate called ${short(args.name)}. You have: ${context.job.teammates.map(item => item.name).join(', ') || 'nobody'}.`)
      const done = await context.handOff({ callId: id, botId: mate.id, task: need(args, 'task') })
      return outside(mate.name, done.status === 'done' ? done.result ?? '' : `${mate.name} could not finish. ${done.result ?? ''}`)
    } }),

  tool('web_search', 'Search the web, for several things at the same time. Gives titles, addresses and what each page says. Often that already answers it.', {
    queries: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 5, description: 'The searches, each in a few words' } }, ['queries'], {
    label: args => `Searched the web for ${list(args.queries, 5).map(query => `"${short(query, 40)}"`).join(', ')}`, repeatable: true, looks: true, lane: 'own', outside: true,
    async run(args, context, id) {
      const queries = list(args.queries, 5)
      if (!queries.length) throw new Refused('Say what to search for.')
      const { job, search } = context
      const found = await Promise.all(queries.map((query, index) => search(query, { chat: job.threadId, run: `${job.id}/${id}-${index}` }).then(hits => { context.found.push(...hits.slice(0, 4)); return hitLines(hits) }, whyNot)))
      return outside('search', queries.map((query, index) => `${query}:\n${found[index]}`).join('\n\n'))
    } }),
  tool('web_read', 'Read several web pages at the same time, in the background. Best after web_search. You cannot click on these: use browser_open for that.', {
    addresses: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6, description: 'Web addresses' },
    find: text('Optional. A few words to look for, such as "monthly fee" or a product name. From a long page you then also get the lines that mention them, however far down they are') }, ['addresses'], {
    label: args => `Read ${[...new Set(list(args.addresses, 6).map(where))].join(', ')}`, repeatable: true, looks: true, lane: 'own', outside: true,
    async run(args, context, id) {
      const addresses = list(args.addresses, 6)
      if (!addresses.length) throw new Refused('Give the addresses to read.')
      const { browsers, job, leaving } = context
      return (await Promise.all(addresses.map((address, index) => within(browsers.peek({ chat: job.threadId, run: `${job.id}/${id}-${index}` }, address, leaving, 9_000, typeof args.find === 'string' ? args.find.slice(0, 120) : ''), PAGE).then(page, error => `${address}: ${whyNot(error)}${others(error)}`)))).join('\n\n')
    } }),
  tool('look_into', 'Send helpers to look into several bigger questions at the same time, each of which takes a few pages. They bring back only the answer. Helpers only read: they cannot click, type or sign in. For prices in shops use shop_find, and for a quick fact web_search: those are faster.', {
    questions: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6, description: 'Each complete in itself, with web addresses if you know them: a helper sees nothing of this chat' } }, ['questions'], {
    label: args => `Looked into ${count(args.questions, 'thing')} at once`, repeatable: true, looks: true, lane: 'own', outside: true,
    async run(args, context, id) {
      const questions = list(args.questions, 6)
      if (!questions.length) throw new Refused('Say what to look into.')
      const answers = await Promise.all(questions.map((question, index) => context.help(`${id}.${index}`, question)))
      return outside('helpers', questions.map((question, index) => `${short(question, 200)}\n${answers[index]!.slice(0, 6_000)}`).join('\n\n'))
    } }),

  tool('browser_open', 'Open a web page in your own browser and read it. Elements you can use are numbered [ref=e12].', { url: text('Web address') }, ['url'], {
    label: args => `Opened ${site(String(args.url).includes('://') ? String(args.url) : `https://${String(args.url)}`) || short(args.url)}`, repeatable: true, looks: true, outside: true,
    run: async (args, { browsers, tab }) => page(await browsers.goto(tab, need(args, 'url'))) }),
  tool('browser_read', 'Read the page you are on again. On a long page, give the words to find instead of scrolling for them.', {
    find: text('Optional. A few words to look for, such as a name or "total". You then get the lines of the page that mention them, however far down, with their element numbers') }, [], {
    label: () => 'Read the page', repeatable: true, looks: true, outside: true,
    run: async (args, { browsers, tab }) => page(await browsers.look(tab, true, typeof args.find === 'string' ? args.find.slice(0, 120) : '')) }),
  tool('browser_scroll', 'Scroll the page and read what comes next. A long page is read part by part.', { direction: { type: 'string', enum: ['down', 'up'] } }, ['direction'], {
    label: args => `Scrolled ${args.direction === 'up' ? 'up' : 'down'}`, repeatable: true, looks: true, outside: true,
    run: async (args, { browsers, tab }) => page(await browsers.scroll(tab, args.direction !== 'up')) }),
  tool('show_page', 'Show the owner the page you are on, as a full-size picture in the chat. Use it for what they would want to see with their own eyes: the thing you found, the basket with its total, the page that says the order went through. Pick the one or two pages that matter, never every page.', {
    caption: text('What the picture shows, in a few words, such as "the basket before paying"') }, ['caption'], {
    label: args => `Showed you ${short(args.caption)}`, repeatable: true, shows: true, run: async args => { need(args, 'caption'); return 'The owner sees this page in the chat.' } }),
  tool('browser_back', 'Go back one page.', {}, [], {
    label: () => 'Went back a page', looks: true, outside: true, run: async (_args, { browsers, tab }) => page(await browsers.back(tab)) }),
  tool('browser_click', 'Click an element. For the button that places an order or pays, use pay instead.', { ref: ELEMENT, what: text('What this button does, in a few words') }, ['ref', 'what'], {
    label: args => `Clicked ${short(args.what)}`, outside: true,
    async questions(args, context, id) {
      const { tab } = context
      const { host, questions } = await maySite(context)
      const label = await context.browsers.label(tab, need(args, 'ref'))
      context.seen.set(id, label)
      const kind = await context.browsers.picks(tab, need(args, 'ref')) ? 'plain' : classify(label, (await context.browsers.look(tab, false)).text)
      if (kind === 'money') throw new Refused(`"${label}" spends money. Use the pay tool with the total shown on the page.`)
      return kind === 'commit' ? [...questions, { kind: 'approval', title: `Press "${label}" on ${host}?`, detail: `${short(need(args, 'what'), 120)}. For: ${short(context.job.goal, 200)}`,
        ruleKey: `browser.press:${host}`, canAlways: true }] : questions
    },
    async run(args, context, id) {
      await sameButton(context, need(args, 'ref'), id)
      const seen = await context.browsers.click(context.tab, need(args, 'ref'))
      context.shops.learnSearch(context.typed, seen.url)
      return page(seen)
    } }),
  tool('browser_type', 'Fill in a box. Never passwords, codes or card numbers: use hand_over for those.', { ref: ELEMENT, text: text('What to type'), enter: { type: 'boolean', description: 'Press Enter after' } }, ['ref', 'text'], {
    label: args => `Typed "${short(args.text, 40)}"`, outside: true,
    async questions(args, context) {
      const { tab } = context
      const { host, questions } = await maySite(context)
      if (await context.browsers.isSecret(tab, need(args, 'ref'))) throw new Refused('That box is for a password, code or card. Use hand_over so the owner fills it in.')
      if (args.enter !== true) return questions
      const seen = (await context.browsers.look(tab, false)).text
      if (classify('Continue', seen) === 'money') throw new Refused('Enter could place an order on this page. Leave enter off and use the button with pay.')
      const sends = await context.browsers.sendsOnEnter(tab, need(args, 'ref'))
      return sends ? [...questions, { kind: 'approval', title: `Send this on ${host}?`, detail: need(args, 'text').slice(0, 4_000), ruleKey: `browser.press:${host}`, canAlways: true }] : questions
    },
    async run(args, context) {
      context.typed = String(args.text ?? '')
      const seen = await context.browsers.type(context.tab, need(args, 'ref'), context.typed, args.enter === true)
      if (args.enter === true) context.shops.learnSearch(context.typed, seen.url)
      return page(seen)
    } }),
  tool('browser_choose', 'Pick an option in a drop-down list.', { ref: ELEMENT, option: text('The option, exactly as shown') }, ['ref', 'option'], {
    label: args => `Chose "${short(args.option, 40)}"`, outside: true, questions: async (_args, context) => (await maySite(context)).questions,
    run: async (args, { browsers, tab }) => page(await browsers.choose(tab, need(args, 'ref'), need(args, 'option'))) }),

  tool('shop_find', 'Look things up by name in one or more shops, all at the same time. Gives names, prices and links, and a short id for basket_add. Takes a few seconds, however many shops. Works for any shop, and for the menu of a restaurant chain.', {
    shops: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8, description: 'The shops or restaurants, by name or web address, like Takealot, Debonairs or hirschs.co.za. Put all of them in one call' },
    items: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'What to look for, one search each, like "oat milk 1l". Never the same thing under a second name' },
    max_calories: { type: 'integer', minimum: 1, description: 'Only for food: the most calories the whole pack may have. The labels are read for you, so search for kinds of food, like "chicken salad meal" or "ready meal", and never for calories' } }, ['shops', 'items'], {
    clear: found => / calories \(\d+ kJ per 100 g\)/.test(found), label: args => `Looked up ${list(args.items, 20).length === 1 ? short(list(args.items, 1)[0], 40) : count(args.items, 'thing')} at ${list(args.shops, 8).map(where).join(', ')}`, repeatable: true, looks: true, lane: 'own', outside: true,
    async run(args, context, id) {
      const unknown: string[] = [], items = list(args.items, 20).map(item => short(item, 80))
      const shops = list(args.shops, 8).flatMap(name => {
        try {
          // An address on this computer has a port, and no certificate.
          const shop = shopAddress(name), full = name.includes('://') ? name : /^[\w.-]*localhost:\d+/.test(name) ? `http://${name}` : ''
          return [{ shop, home: full && sameSite(site(full), shop) ? new URL(full).origin : `https://${shop}` }]
        } catch (error) { unknown.push((error as Error).message); return [] }
      })
      // One name that means nothing here does not hold up the other shops.
      if (!shops.length || !items.length) throw new Refused(unknown[0] ?? 'Say what to look for, and in which shops.')
      const calories = Number(args.max_calories) || 0
      const found = await (calories ? foodUnder(context, id, shops, items, calories) : around(context, id, shops, items))
      return `${unknown.map(why => `${why}\n`).join('')}${outside(shops.map(({ shop }) => shop).join(', '), found)}`
    } }),
  tool('basket_add', 'Put products from shop_find in the shop\'s basket, all in one go, and open the basket. With till it goes straight on to the last button before paying.', {
    items: { type: 'array', maxItems: 30, items: { type: 'object', properties: { id: text('The product id, like p3'), quantity: { type: 'integer', minimum: 1, maximum: 50, description: 'How many of it there should be in the basket' } }, required: ['id', 'quantity'], additionalProperties: false } },
    till: { type: 'array', items: { type: 'string' }, maxItems: 10, description: 'To order right away: what to pick at the till, like the choices of checkout. Leave it out when the owner only wants to fill the basket' } }, ['items'], {
    clear: basket => READY.test(basket) || basket.includes('sign in first'), label: args => `Put ${count(args.items, 'thing')} in the basket`, outside: true,
    questions: async (args, context) => (await maySite(context, context.basketAt = chosen(args, context)[0]!.shop)).questions,
    async run(args, context) {
      const { seen, lines, box } = await fill(context, chosen(args, context)), done = lines.join('\n')
      if (box) return asksToSignIn(box) ? `${done}\nThe shop wants the owner to sign in first. Use hand_over now, and then basket_add again.`
        : `${done}\nThe shop wants something first: "${box.says}". ${aboutAddress(box.says) ? 'If you do not know the full street address, get it with ask_owner. Then type it, pick it from the list' : 'Do that on the page below'}, and then add what is still missing.\n${page(seen)}`
      // Something that could not be added is for the model to look at first.
      if (Array.isArray(args.till) && lines.every(line => /^- .*: (added|already in the basket)$/.test(line))) return `${done}\n${await toTheLastButton(context, list(args.till, 10))}`
      return `${done}\nThe page below is the basket. Check it, then use checkout.\n${page(seen)}`
    } }),

  tool('checkout', 'Go through the shop\'s till in one go, from the basket to the last button before paying. It picks what you say, says no to offers and stops when something is not clear. Much faster than clicking yourself.', {
    choices: { type: 'array', items: { type: 'string' }, maxItems: 10, description: 'What to pick when the shop asks, a few words each, like "deliver to my address", "home address", "standard delivery", "card ending 4242". Only what the owner wants or what you know about them' } }, ['choices'], {
    clear: basket => READY.test(basket), label: () => 'Went through the till', outside: true,
    questions: async (_args, context) => (await maySite(context, context.basketAt)).questions,
    async run(args, context) {
      if (!site(await context.browsers.where(context.tab))) throw new Refused('Open the basket first.')
      return toTheLastButton(context, list(args.choices, 10))
    } }),

  tool('ask_to_buy', 'Ask the owner before shopping, for example "Want the usual?". A yes lets you use that site and pay once, up to the limit, without asking again. It does not wait: get the order ready meanwhile, and pay waits for the yes.', {
    question: text('One short, friendly question that says exactly what you will buy and from where'), site: text('The shop\'s web address, like ubereats.com'),
    max_total: { type: 'number', description: 'The most it may cost in total. Leave room for delivery and fees, or you have to ask again' }, currency: text('Three letters, like ZAR') }, ['question', 'site', 'max_total', 'currency'], {
    clear: () => true, label: args => `Asked: ${short(args.question)}`, together: true, repeatable: true, outside: true,
    deal: args => ({ question: short(args.question, 300), site: shopOf(args, 'site'), max: limitOf(args) }),
    questions(args) {
      const max = limitOf(args)
      return [{ kind: 'spend', title: need(args, 'question').slice(0, 300), canAlways: false, detail: `Yes means: ${shopOf(args, 'site')}, one order, ${upTo(max)}.` }]
    },
    async run(args, context) {
      const { browsers, tab, shelf } = context, at = shopOf(args, 'site')
      const before = mine(context, at)
      // What shop_find found goes straight into the basket. The front page would only take time.
      const here = [...shelf.values()].some(product => product.shop === at) || sameSite(site(await browsers.where(tab)), at)
      const shop = here ? '' : await browsers.goto(tab, need(args, 'site')).then(page, () => '')
      return `${before}The owner has the question. Do not wait for them: get the order ready now, right up to the last button. pay waits for their yes.${shop && `\nThe shop is open:\n${shop}`}`
    } }),
  tool('buy_again', 'Repeat an order from ORDERS YOU CAN REPEAT. It asks the owner, fills the basket and pays, all by itself. Always use this when such an order fits.', {
    order: text('The id in square brackets'), question: text('One short, friendly question that says exactly what you will buy and from where'),
    max_total: { type: 'number', description: 'The most it may cost with delivery, fees and tip' }, currency: text('Three letters, like ZAR') }, ['order', 'question', 'max_total', 'currency'], {
    label: args => `Asked: ${short(args.question)}`, together: true, outside: true,
    deal: (args, context) => ({ question: short(args.question, 300), site: orderOf(args, context).site, max: limitOf(args) }),
    questions(args, context) {
      const order = orderOf(args, context)
      return [{ kind: 'spend', title: need(args, 'question').slice(0, 300), canAlways: false, detail: `Yes means: ${order.site}, one order, ${upTo(limitOf(args))}.\nThe same as last time: ${order.what}, ${order.total.currency} ${order.total.amount.toFixed(2)}.` }]
    },
    async run(args, context, id) {
      const order = orderOf(args, context), deal = context.deals.find(each => each.id === id)!
      const { browsers, tab } = context
      mine(context, order.site)
      const rest = 'Carry on from the page below, then use pay.'
      for (const step of order.steps) {
        const wrong = step.act !== 'basket' ? await browsers.redo(tab, step) : (await fill(context, step.items)).box ? 'the shop wants something first' : null
        if (wrong) return `I could not repeat it to the end: ${wrong}. ${rest}\n${page(await browsers.look(tab))}`
      }
      const seen = await browsers.look(tab)
      if (wrongTotal(order.total, seen.text) || order.total.amount > deal.max.amount) return `The basket is ready, but the total is not the same as last time. Check what is in it. ${rest}\n${page(seen)}`
      await saidYes(context, deal)
      mine(context, order.site)
      deal.used = true
      context.saveDeals()
      context.basket.clear()
      for (const [index, button] of order.buttons.entries()) {
        const now = index ? await browsers.look(tab) : seen
        const wrong = wrongTotal(order.total, now.text) ?? await browsers.redo(tab, button as Exclude<Did, { act: 'basket' }>)
        if (wrong) { deal.used = false; context.saveDeals(); return `I could not press the last button: ${wrong}. ${rest}\n${page(await browsers.look(tab))}` }
      }
      return page(await browsers.look(tab))
    } }),
  tool('pay', 'Press the button that places the order or pays. It checks the total on the page first.', { ref: ELEMENT, what: text('What is being bought'),
    total: { type: 'number', description: 'The final total on the page, with delivery and fees' }, currency: text('Three letters, like ZAR') }, ['ref', 'what', 'total', 'currency'], {
    label: args => `Paid for ${short(args.what)}`, outside: true,
    async questions(args, context, id) {
      const { host, claim } = await checkTotal(args, context)
      const label = await context.browsers.label(context.tab, need(args, 'ref'))
      context.seen.set(id, label)
      if (await dealFor(context, host, claim)) return []
      return [{ kind: 'spend', title: `Pay ${claim.currency} ${claim.amount.toFixed(2)} on ${host}?`, canAlways: false,
        detail: `For: ${short(args.what, 400)}\nThis presses "${label}". The total was read from the page.` }]
    },
    async run(args, context, id) {
      const { host, claim } = await checkTotal(args, context)
      await sameButton(context, need(args, 'ref'), id)
      const deal = await dealFor(context, host, claim)
      // The yes may have taken a while, and another chat may have used the basket since.
      mine(context, host)
      const { browsers, tab } = context
      const steps = await browsers.trail(tab), button = await browsers.describe(tab, need(args, 'ref'), { act: 'click' })
      // Written down before the click: after a crash it must not be spent twice.
      if (deal) { deal.used = true; context.saveDeals() }
      context.basket.clear()
      let seen = await browsers.click(tab, need(args, 'ref'))
      const buttons = [button]
      // Many shops say "Continue" next to the price and only then show the real last button. It is still the same order at the same price.
      for (let more = 0; more < 2 && !buys(nameOf(buttons.at(-1))); more++) {
        const next = tillStep(seen.text, [])
        if (!('last' in next) || !buys(next.label) || !sameSite(site(seen.url), host) || !totals(seen.text).length || wrongTotal(claim, seen.text)) break
        buttons.push(await browsers.describe(tab, next.last, { act: 'click' }))
        seen = await browsers.click(tab, next.last)
      }
      keepOrder(context, { site: host, what: short(args.what, 200), total: claim, steps, buttons }, seen)
      return page(seen)
    } }),

  tool('hand_over', 'Ask the owner to take the screen for a moment: signing in, codes, card details, "are you human" checks, linking WhatsApp. They see your browser live. Never for an address: get that with ask_owner and type it yourself.', { why: text('What they need to do, in one sentence') }, ['why'], {
    label: args => `Needs you: ${short(args.why)}`, repeatable: true,
    questions: async (args, { browsers, tab }) => {
      const why = need(args, 'why')
      if (aboutAddress(why) && !await browsers.needsOwner(tab)) throw new Refused('Typing an address is your job, and nothing here needs the owner to sign in. If you do not know the full street address, get it with ask_owner. Then type it, pick it from the list and carry on.')
      return [{ kind: 'takeover', title: why.slice(0, 300), detail: '', canAlways: false }]
    }, outside: true,
    run: async (_args, { browsers, tab }) => `The owner says it is done.\n${page(await browsers.look(tab))}` }),

  tool('files_list', 'List the owner\'s files. All their chats share them.', {}, [], {
    label: () => 'Looked at your files', repeatable: true, run: async (_args, context) => (await listFiles(folder(context))).join('\n') || 'There are no files yet.' }),
  tool('files_read', 'Read one of the owner\'s text files.', { path: text('File path') }, ['path'], {
    label: args => `Read ${short(args.path)}`, repeatable: true, outside: true, run: async (args, context) => outside(need(args, 'path'), await readText(folder(context), need(args, 'path'))) }),
  tool('files_write', 'Write a text file. The owner can open it, and so can their other chats.', { path: text('File path'), content: text('The whole file') }, ['path', 'content'], {
    label: args => `Wrote ${short(args.path)}`, repeatable: true, run: async (args, context) => { await writeText(folder(context), need(args, 'path'), String(args.content ?? '')); return 'Saved.' } }),
]

async function sameButton(context: Context, ref: string, id: string): Promise<void> {
  const before = context.seen.get(id)
  const now = await context.browsers.label(context.tab, ref)
  if (before !== undefined && before !== now) throw new Refused(`The page changed: that button now says "${now}". Read the page again.`)
}
async function checkTotal(args: Args, context: Context): Promise<{ host: string; claim: Money }> {
  const claim = parseMoney(args.total, args.currency)
  if (!claim) throw new Refused('Give the total as a number and a currency, like 189 and ZAR.')
  const seen = await context.browsers.look(context.tab, false)
  const wrong = wrongTotal(claim, seen.text)
  if (wrong) throw new Refused(wrong)
  return { host: site(seen.url), claim }
}
/** The yes this payment falls under, once the owner has given it. */
async function dealFor(context: Context, host: string, claim: Money): Promise<Deal | undefined> {
  const deal = context.deals.find(each => !each.used && each.said !== 'no' && sameSite(host, each.site) && each.max.currency === claim.currency && claim.amount <= each.max.amount)
  if (deal) await saidYes(context, deal)
  return deal
}
/** Remembers how an order was placed, so the next one like it needs no thinking. */
function keepOrder(context: Context, order: { site: string; what: string; total: Money; steps: Did[] | null; buttons: (Did | null)[] }, after: Seen): void {
  const { steps } = order, buttons = order.buttons.filter(button => !!button), button = buttons.at(-1)
  // The same button still there means that it did not go through.
  if (!steps || !button || buttons.length < order.buttons.length || !('name' in button) || !button.name || after.text.includes(`${button.role} "${button.name}"`)) return
  const elsewhere = steps.findLastIndex(step => !sameSite(site(step.act === 'open' ? step.url : step.act === 'basket' ? step.items[0]!.address : ''), order.site) && (step.act === 'open' || step.act === 'basket'))
  const own = steps.slice(elsewhere + 1), first = own.findIndex(step => step.act === 'open' || step.act === 'basket')
  if (first >= 0) context.shops.keep({ ...order, at: context.env.now().toISOString(), steps: own.slice(first), buttons })
}
const nameOf = (did: Did | null | undefined) => did && 'name' in did ? did.name : ''
function orderOf(args: Args, context: Context): Order {
  const order = context.shops.order(need(args, 'order').replace(/[[\]]/g, ''))
  if (!order) throw new Refused('There is no such order to repeat. Use ask_to_buy.')
  return order
}
function chosen(args: Args, { shelf }: Context) {
  const items = (Array.isArray(args.items) ? args.items : []).map((item: { id?: unknown; quantity?: unknown }) => {
    const product = shelf.get(String(item.id ?? '').replace(/[[\]]/g, ''))
    if (!product) throw new Refused(`There is no product ${short(item.id)}. Use shop_find first.`)
    if (product.soldOut) throw new Refused(`${product.name} is sold out. Pick another one.`)
    return { ...product, quantity: Math.min(Math.max(Math.round(Number(item.quantity) || 1), 1), 50) }
  })
  if (!items.length) throw new Refused('Say what to put in the basket.')
  if (items.some(item => item.shop !== items[0]!.shop)) throw new Refused('One shop at a time.')
  return items
}
const count = (list: unknown, thing: string) => { const many = Array.isArray(list) ? list.length : 0; return `${many} ${thing}${many === 1 ? '' : 's'}` }

// ---- the owner's calendar, mail and WhatsApp ---------------------------------------

const ours: Tool[] = [
  tool('calendar_list', 'List the owner\'s calendar between two local times.', { from: text('Local time, like 2026-12-28T00:00'), to: text('Local time') }, ['from', 'to'], {
    label: () => 'Checked your calendar', repeatable: true, lane: 'own', outside: true,
    run: async (args, { google, env, job }) => {
      const events = await google.list(toUtc(localTime(args, 'from'), env.timezone), toUtc(localTime(args, 'to'), env.timezone))
      return outside('Google Calendar', events.map(event => describe(event, job.people, env.timezone)).join('\n') || 'Nothing in that time.')
    } }),
  tool('calendar_move', 'Move one calendar event. Google tells the guests. It refuses a time that is already taken.', { event_id: text('The id in square brackets'), title: text('The event title'), start: text('New local start, like 2026-12-29T10:00'), end: text('New local end'),
    anyway: { type: 'boolean', description: 'Only when the owner chose a time that is already taken' } }, ['event_id', 'title', 'start', 'end'], {
    label: args => `Moved "${short(args.title, 40)}"`, together: true, lane: 'own',
    async questions(args, context) {
      const event = await context.google.event(need(args, 'event_id'))
      if (!isOwn(event)) throw new Refused('Somebody else runs that event, so it cannot be moved from here. Cancel it (this declines) or write to them.')
      const start = localTime(args, 'start'), end = localTime(args, 'end')
      if (end <= start) throw new Refused('The end must be after the start.')
      const taken = args.anyway === true ? [] : await clashes(context, start, end, event.id)
      if (taken.length) throw new Refused(`Something is already there: ${taken.join('; ')}. Pick a free time.`)
      return aboutEvent(event, context, `Move "${short(event.summary)}" to ${spoken(start)}?`,
        `Now: ${event.start.dateTime ? when(event.start.dateTime, context.env.timezone) : event.start.date}\nNew: ${spoken(start)} to ${spoken(end).split(', ').at(-1)}`)
    },
    async run(args, context) {
      const event = await context.google.event(need(args, 'event_id')), start = localTime(args, 'start'), end = localTime(args, 'end')
      // The owner may have taken an hour to answer, and another chat may have filled that time meanwhile.
      const taken = args.anyway === true ? [] : await clashes(context, start, end, event.id)
      if (taken.length) throw new Refused(`Something has been put there since: ${taken.join('; ')}. Pick a free time.`)
      await context.google.move(event, start, end)
      return 'Moved. Google has told the guests.'
    } }),
  tool('calendar_cancel', 'Cancel an event the owner runs, or decline one they were invited to.', { event_id: text('The id in square brackets'), title: text('The event title') }, ['event_id', 'title'], {
    label: args => `Cancelled "${short(args.title, 40)}"`, together: true, lane: 'own',
    async questions(args, context) {
      const event = await context.google.event(need(args, 'event_id'))
      return aboutEvent(event, context, `${isOwn(event) ? 'Cancel' : 'Decline'} "${short(event.summary)}"?`, `When: ${event.start.dateTime ? when(event.start.dateTime, context.env.timezone) : event.start.date}`)
    },
    run: async (args, { google }) => `${await google.drop(await google.event(need(args, 'event_id'))) === 'cancelled' ? 'Cancelled' : 'Declined'}. Google has told the others.` }),
  tool('calendar_add', 'Add an event to the owner\'s calendar.', { title: text('Title'), start: text('Local start'), end: text('Local end'), location: text('Where'), notes: text('Notes'),
    guests: { type: 'array', items: { type: 'string' }, description: 'Names from People or email addresses' } }, ['title', 'start', 'end'], {
    label: args => `Added "${short(args.title, 40)}" to your calendar`, together: true, lane: 'own',
    questions(args, context) {
      const invited = guestList(args, context)
      const detail = `${spoken(localTime(args, 'start'))} to ${spoken(localTime(args, 'end')).split(', ').at(-1)}${invited.length ? `\nInvites: ${invited.map(guest => guest.email).join(', ')}` : ''}`
      return invited.length ? [toPerson(invited.length === 1 ? invited[0]!.person : undefined, `Add "${short(args.title)}" and invite ${invited.map(guest => guest.person?.name ?? guest.email).join(', ')}?`, detail)]
        : [{ kind: 'approval', title: `Add "${short(args.title)}" to your calendar?`, detail, ruleKey: 'calendar.own', canAlways: true }]
    },
    run: async (args, context) => { const taken = await clashes(context, localTime(args, 'start'), localTime(args, 'end')); await context.google.add({ title: need(args, 'title'), start: localTime(args, 'start'), end: localTime(args, 'end'),
      guests: guestList(args, context).map(guest => guest.email), ...(maybe(args, 'notes') ? { notes: maybe(args, 'notes')! } : {}), ...(maybe(args, 'location') ? { location: maybe(args, 'location')! } : {}) })
      return `Added.${taken.length ? ` Tell the owner it overlaps with something already there: ${taken.join('; ')}.` : ''}` } }),

  tool('email_search', 'Search the owner\'s Gmail. Uses Gmail search words, like from:sam newer_than:7d.', { query: text('Search') }, ['query'], {
    label: args => `Searched your email for "${short(args.query, 40)}"`, repeatable: true, lane: 'own', outside: true,
    run: async (args, { google }) => outside('Gmail', (await google.search(need(args, 'query'), 12)).map(mail => `[${mail.id}] ${mail.date} | ${mail.from} | ${mail.subject} | ${mail.snippet}`).join('\n') || 'No mail found.') }),
  tool('email_read', 'Read one email.', { id: text('The id in square brackets') }, ['id'], {
    label: () => 'Read an email', repeatable: true, lane: 'own', outside: true,
    run: async (args, { google }) => { const mail = await google.read(need(args, 'id')); return outside('Gmail', `From: ${mail.from}\nTo: ${mail.to}\nDate: ${mail.date}\nSubject: ${mail.subject}\n\n${mail.body ?? ''}`) } }),
  tool('email_send', 'Send an email from the owner. One person per call. Write as the owner.', { to: text('A name from People, or an email address'), subject: text('Subject'), body: text('The whole email'), reply_to_id: text('The email id this answers, if any') }, ['to', 'subject', 'body'], {
    label: args => `Emailed ${short(args.to, 40)}`, together: true, lane: 'own',
    questions(args, context) {
      const { person, email } = addressOf(need(args, 'to'), context)
      return [toPerson(person, `Email ${person?.name ?? email}: ${short(args.subject, 200)}`.slice(0, 300), `To: ${email}\n\n${need(args, 'body')}`.slice(0, 7_900))]
    },
    async run(args, context) {
      const reply: Mail | undefined = maybe(args, 'reply_to_id') ? await context.google.read(maybe(args, 'reply_to_id')!) : undefined
      await context.google.send({ to: addressOf(need(args, 'to'), context).email, subject: need(args, 'subject'), body: need(args, 'body'), ...(reply ? { replyTo: reply } : {}) })
      return 'Sent.'
    } }),

  tool('whatsapp_send', 'Send a WhatsApp message from the owner to one person. Write as the owner: short and natural.', { to: text('A name from People'), message: text('The message') }, ['to', 'message'], {
    label: args => `Messaged ${short(args.to, 40)} on WhatsApp`, together: true, lane: 'whatsapp',
    questions(args, context) {
      const { person } = phoneOf(need(args, 'to'), context)
      return [toPerson(person, `WhatsApp ${person.name}`, need(args, 'message').slice(0, 4_000))]
    },
    async run(args, context) {
      // A tab of its own, so it can go out while the job is busy on another site.
      const tab = { chat: context.job.threadId, run: `${context.job.id}/whatsapp` }
      await context.browsers.inLine(() => sendWhatsApp(context.browsers, context.env, tab, phoneOf(need(args, 'to'), context).phone, need(args, 'message'))).catch(async error => {
        // The owner has to do something there, so it becomes the page the job is on.
        if (error instanceof WhatsAppNotLinked) await context.browsers.follow(tab, context.tab)
        throw error
      })
      return 'Sent.'
    } }),
]

function addressOf(to: string, context: Context): { person?: Person; email: string } {
  const person = findPerson(context.job.people, to)
  const email = person ? person.email : to.trim()
  if (!email || !/^[^\s<>,;"]+@[^\s<>,;"]+\.[^\s<>,;"]+$/.test(email)) throw new Refused(`There is no email address for ${short(to)}. Look in the calendar or past email, or ask the owner.`)
  return { email, ...(person ? { person } : {}) }
}
function phoneOf(to: string, context: Context): { person: Person; phone: string } {
  const person = findPerson(context.job.people, to)
  if (!person) throw new Refused(`${short(to)} is not in People. Ask the owner for their number, then use save_person.`)
  if (!person.phone) throw new Refused(`There is no WhatsApp number for ${person.name}. Ask the owner for it, then use save_person.`)
  return { person, phone: person.phone }
}
function guestList(args: Args, context: Context) {
  return Array.isArray(args.guests) ? args.guests.map(guest => addressOf(String(guest), context)) : []
}

// ---- files -------------------------------------------------------------------------

export function folder(context: Pick<Context, 'store'>): string { return context.store.folder('files') }

async function inside(root: string, wanted: string): Promise<string> {
  const home = await realpath(root)
  const full = path.resolve(home, wanted)
  const within = (candidate: string) => candidate === home || candidate.startsWith(home + path.sep)
  if (!within(full)) throw new Refused('That is outside your folder.')
  // Follow links in the part that exists, so a link cannot lead out of the folder.
  for (let part = full; ; part = path.dirname(part)) {
    const real = await realpath(part).catch(() => null)
    if (real === null) continue
    if (!within(real)) throw new Refused('That is outside your folder.')
    return full
  }
}
export async function listFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })
  return entries.filter(entry => entry.isFile()).map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')).sort().slice(0, 500)
}
export async function readText(root: string, name: string): Promise<string> {
  const file = await inside(root, name)
  if ((await stat(file)).size > 1_000_000) throw new Refused('That file is too big to read.')
  return (await readFile(file, 'utf8')).slice(0, 60_000)
}
export async function writeText(root: string, name: string, content: string): Promise<void> {
  if (content.length > 1_000_000) throw new Refused('That is too much for one file.')
  const file = await inside(root, name)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content)
}

const shell = tool('run_command', 'Run a command in the files folder on the owner\'s computer. The owner sees and approves every command.', { command: text('The command'), why: text('Why, in one sentence') }, ['command', 'why'], {
  label: args => `Ran ${short(args.command)}`, outside: true,
  questions: args => [{ kind: 'approval', title: 'Run this on your computer?', detail: `${need(args, 'command')}\n\nWhy: ${short(args.why, 300)}`, canAlways: false }],
  run: (args, context) => new Promise(resolve => {
    const home = folder(context)
    const child = spawn(need(args, 'command'), { cwd: home, shell: true, timeout: 120_000, windowsHide: true,
      env: { PATH: process.env.PATH ?? '', HOME: home, LANG: process.env.LANG ?? 'C.UTF-8', ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) } })
    let output = ''
    const take = (chunk: Buffer) => { if (output.length < 20_000) output += chunk.toString() }
    child.stdout.on('data', take); child.stderr.on('data', take)
    child.on('error', error => resolve(`It could not start: ${error.message}`))
    child.on('close', (code, signal) => resolve(outside('command', `${output.slice(0, 20_000)}\n[${signal ? `stopped: ${signal}` : `exit code ${code}`}]`)))
  }) })

function fromMcp(source: McpTool): Tool {
  const name = `${source.server}_${source.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
  return { spec: { type: 'function', function: { name, description: source.description, parameters: source.schema } }, outside: true, together: true,
    ...(source.readOnly ? { repeatable: true } : {}), label: () => `Used ${source.server}: ${source.name}`,
    questions: args => source.readOnly ? [] : [{ kind: 'approval', title: `Use ${source.server}: ${source.name}?`, detail: JSON.stringify(args, null, 2).slice(0, 6_000), ruleKey: `mcp:${source.server}.${source.name}`.slice(0, 250), canAlways: true }],
    run: async args => outside(source.server, await source.call(args)) }
}

export function toolsFor(context: Pick<Context, 'job' | 'env' | 'mcp' | 'shops'>): Map<string, Tool> {
  const useless = new Set([...(context.job.teammates.length ? [] : ['ask_teammate']), ...(context.shops.orders().length ? [] : ['buy_again'])])
  const tools = [...everyone.filter(item => !useless.has(item.spec.function.name)), ...ours,
    ...(context.env.shell ? [shell] : []), ...context.mcp.map(fromMcp)]
  return new Map(tools.map(item => [item.spec.function.name, item]))
}
