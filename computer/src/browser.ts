// One real browser with the owner's logins, shared by every chat. Pages are read as
// text with numbered elements, so any model can use it; the owner sees the live picture.
import { existsSync } from 'node:fs'
import { chromium, type BrowserContext, type Page, type Request } from 'playwright-core'
import { blockedHost, blockedUrl, site } from './policy.ts'
import { readHits, type Hit } from './search.ts'
import { tillStep } from './till.ts'
import { after, within } from './time.ts'
import { closest, cut, isPaper, notThere, readPlain } from './read.ts'
import { basketButton, covered, onTop, foodLabels, inBrowser, onlyTheOwner, openBasketButton, basketIsOpen, productFacts, readProducts, searchBox, type Box, type Product } from './shops.ts'
import type { Env, Store } from './config.ts'
import { Shots } from './shots.ts'

const VIEW = { width: 1280, height: 800 }
/** How much of a page a bot reads in one go, and how far one scroll moves on. */
const MAX_PAGE = 24_000, NEXT_PART = 20_000
/** For how long a silent site is left alone. Models like to try once more, and every try is the whole wait again. */
const SILENT = 60_000
/** A site that has answered a short while ago is working. It gets more time, and one slow page says nothing about the others. */
const WORKING = 600_000
/** How long to wait for a page to say something back while a box is filled in, such as a list of addresses to pick from. */
const REPLY = 1_200
/** How much of a box that lies over the page, or of what just appeared, is put in front of the rest. */
const FRONT = 8_000
/** How many buttons are named from the rest of a box that is cut. The one that finishes it is nearly always among the last. */
const LAST_BUTTONS = 12
/** Pages that finished chats keep open, so going back to one finds it as it was. */
const KEPT = 6

export interface Seen { url: string; title: string; text: string }
export type Input =
  | { type: 'click'; x: number; y: number } | { type: 'text'; text: string } | { type: 'key'; key: string }
  | { type: 'scroll'; dy: number } | { type: 'goto'; url: string } | { type: 'back' }

/** One thing a bot did on a page, written down so it can be done again without a model. */
export type Did = { act: 'open'; url: string } | { act: 'back' }
  | { act: 'basket'; items: { name: string; address: string; quantity: number }[] }
  | { act: 'click' | 'type' | 'choose'; role: string; name: string; nth: number; near: string; text?: string; enter?: boolean }

const KEYS = new Set(['Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

/** Which part of a long box that lies over the page is read, and the number of the last part. */
export interface Place { url: string; box: string; at: number; last: number }

/** What only the owner types: a password, a card, a code sent to their phone. */
const SECRET = 'input[type=password], input[autocomplete^="cc-"], input[autocomplete="one-time-code"], input[autocomplete*="password"]'
/** The same, and a card box that does not say so in the usual way. A picture is not taken while one of them is filled in. */
const TYPED = `${SECRET}, input[name*=card i], input[id*=card i], input[name*=cvv i], input[id*=cvv i], input[name*=cvc i], input[id*=cvc i]`
/** Whose tab: each job works in its own, and the chat keeps the page when the job is over. The live screen has no job. */
export interface Tab { chat: string; run?: string }

/** A page read without the browser does not know where the owner is, so a timetable on it is often two hours out. */
function clocks(text: string): string {
  const times = new Set(text.match(/\b([01]?\d|2[0-3])[:h][0-5]\d\b/g))
  return times.size > 2 ? '[The times of day on this page may be in another time zone. Before you give the owner a time from it, browser_open the same page: that one shows their own time.]\n' : ''
}

class Session {
  readonly context: BrowserContext
  /** The page each chat used last, which is the one its live screen shows. The newest is last. */
  readonly chats = new Map<string, Page>()
  readonly tabs = new Map<string, Page>()
  /** The empty tab the browser starts with. */
  spare: Page | undefined
  /** Tabs without pictures, and how to give them back. */
  readonly bare = new Map<Page, () => Promise<unknown>>()
  /** What each job did in its tab so far. Null once it did something that cannot be repeated from notes. */
  readonly trails = new Map<string, Did[] | null>()
  /** Each page as it was last read, and how far down. */
  readonly read = new WeakMap<Page, string>()
  readonly down = new WeakMap<Page, { url: string; at: number }>()
  readonly over = new WeakMap<Page, Place>()
  readonly notices = new WeakMap<Page, string>()
  used = Date.now()
  constructor(context: BrowserContext, page: Page) { this.context = context; this.spare = page }
}

export class Browsers {
  private opening: Promise<Session> | undefined
  /** The program is stopping. Work that is still under way may not bring the browser back. */
  private closed = false
  /** The sites each chat has asked for. The one the owner named is among them. */
  private readonly asks = new Map<string, Set<string>>()
  private note(tab: Tab, url: string): void {
    const host = site(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`)
    if (host) this.asks.set(tab.chat, (this.asks.get(tab.chat) ?? new Set()).add(host))
  }
  /** The sites this chat has asked for so far. */
  triedIn(chat: string): string[] { return [...this.asks.get(chat) ?? []] }
  /** Which sites a page of each site led to: its links, the frames it shows as part of itself, and where its own address sent us on to. */
  private readonly leads = new Map<string, Map<string, Set<string>>>()
  private showed(tab: Tab, seen: Seen, asked = ''): Seen {
    const from = site(seen.url), chat = this.leads.get(tab.chat) ?? new Map<string, Set<string>>()
    this.leads.set(tab.chat, chat)
    // An address of one site that answers with a page of another: the first site sent us there itself.
    const sent = asked ? site(/^[a-z][a-z0-9+.-]*:/i.test(asked) ? asked : `https://${asked}`) : ''
    if (sent && from && sent !== from) chat.set(from, (chat.get(from) ?? new Set()).add(sent))
    for (const [, address = ''] of seen.text.matchAll(/(?:\/(?:url|baseURI): |\]\()(https?:\/\/[^\s)"]+)/g)) {
      const to = site(address)
      if (to && to !== from) chat.set(to, (chat.get(to) ?? new Set()).add(from))
    }
    return seen
  }
  /** The sites whose own pages, read in this chat, led to this one. */
  shownBy(chat: string, host: string): string[] { return [...this.leads.get(chat)?.get(host) ?? []] }
  /** Pages that stayed silent, when, and to what: the quick read without a browser gives up sooner than the browser does. */
  private readonly silent = new Map<string, { when: number; quick: boolean }>()
  /** Sites that answered, and when. */
  private readonly answered = new Map<string, number>()
  private readonly store: Store
  private readonly env: Env
  private readonly versions = new Map<string, Promise<string>>()
  /** Pictures of what each job saw, for the owner's chat. */
  readonly shots: Shots

  constructor(store: Store, env: Env) { this.store = store; this.env = env; this.shots = new Shots(store.folder('shots')) }

  /** Finds the browser ahead of time, so the first job does not have to wait for that. */
  async ready(): Promise<void> { await this.version(this.choices()[0]!).catch(() => {}) }

  /** Opens the browser ahead of a job. A window that jumps up while somebody types would be in the way. */
  async warm(): Promise<void> { if (!this.env.showBrowser) await this.shared().catch(() => {}) }

  private async shared(): Promise<Session> {
    if (this.closed) throw new Error('The browser is closed.')
    const opening = this.opening ??= this.open().catch((error: unknown) => { this.opening = undefined; throw error })
    const session = await opening
    session.used = Date.now()
    return session
  }

  /** The browser, and the page this job or chat is on. */
  private async session({ chat, run }: Tab): Promise<Session & { page: Page }> {
    const session = await this.shared()
    let page = run ? session.tabs.get(run) : session.chats.get(chat)
    if (!page || page.isClosed()) {
      const left = session.chats.get(chat)
      // A new job goes on where the chat was, unless another job of the same chat is busy there.
      if (left && !left.isClosed() && ![...session.tabs.values()].includes(left)) page = left
      else {
        page = session.spare
        session.spare = undefined
        if (!page || page.isClosed()) page = await session.context.newPage()
      }
      if (run) session.tabs.set(run, page)
    }
    session.chats.delete(chat)
    session.chats.set(chat, page)
    return { ...session, page }
  }

  /** A tab that works in the background. It carries no pictures and never takes over the live screen. */
  private async aside({ run = '' }: Tab): Promise<Page> {
    const session = await this.shared()
    let page = session.tabs.get(run)
    if (!page || page.isClosed()) {
      page = await session.context.newPage()
      session.tabs.set(run, page)
      session.bare.set(page, await without(page, PICTURES))
    }
    return page
  }

  /** The job is over: its chat keeps the page, and the background tabs close. */
  async release({ chat, run }: Required<Tab>): Promise<void> {
    const session = await this.opening?.catch(() => null)
    if (!session) return
    for (const [name, page] of session.tabs) {
      if (name !== run && !name.startsWith(`${run}/`)) continue
      session.tabs.delete(name)
      session.trails.delete(name)
      if (session.chats.get(chat) !== page) await page.close().catch(() => {})
    }
    const busy = new Set(session.tabs.values()), idle = [...session.chats].filter(([, page]) => !busy.has(page))
    for (const [old, page] of idle.slice(0, Math.max(0, idle.length - KEPT))) {
      session.chats.delete(old)
      await page.close().catch(() => {})
    }
  }

  /** The job goes on in the page another of its tabs is showing. */
  async follow(from: Tab, to: Required<Tab>): Promise<void> {
    const session = await this.shared(), before = session.tabs.get(to.run), page = session.tabs.get(from.run ?? '')
    if (!page || page === before) return
    session.tabs.set(to.run, page)
    session.tabs.delete(from.run!)
    session.chats.set(to.chat, page)
    await session.bare.get(page)?.()
    session.bare.delete(page)
    await before?.close().catch(() => {})
  }

  private async open(): Promise<Session> {
    const profile = this.store.folder('browser')
    const options = {
      headless: !this.env.showBrowser, viewport: VIEW, acceptDownloads: true,
      downloadsPath: this.store.folder('downloads'), timezoneId: this.env.timezone,
      args: ['--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])],
    }
    const context = await this.launch(profile, options)
    // A window nobody can see still calls itself "Headless", and some sites, WhatsApp
    // Web among them, turn that away. It is the same browser, so use the same name.
    const page = context.pages()[0] ?? await context.newPage()
    const session = new Session(context, page)
    const watch = (each: Page) => {
      follow(each)
      void without(each, TRACKERS)
      each.on('framenavigated', frame => {
        if (frame !== each.mainFrame() || this.env.privateNetwork) return
        const url = frame.url()
        if (!/^https?:/.test(url) || !blockedUrl(url)) return
        session.notices.set(each, 'That page tried to open an address on a private network, so I closed it.')
        void each.goto('about:blank').catch(() => {})
      })
      each.on('dialog', dialog => {
        session.notices.set(each, `The page showed a message: "${dialog.message().slice(0, 300)}". It was closed.`)
        void (dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss()).catch(() => {})
      })
    }
    watch(page)
    context.on('page', opened => {
      watch(opened)
      // A link that opens a new tab takes the job along with it.
      void opened.opener().then(from => {
        if (!from) return
        for (const pages of [session.tabs, session.chats]) for (const [name, tab] of pages) if (tab === from) pages.set(name, opened)
      }).catch(() => {})
    })
    context.on('close', () => { this.opening = undefined })
    return session
  }

  private choices(): object[] {
    if (this.env.browserPath) return [{ executablePath: this.env.browserPath }]
    if (existsSync(chromium.executablePath())) return [{}]
    return [{ channel: 'chrome' }, { channel: 'msedge' }]
  }

  private version(choice: object): Promise<string> {
    const name = JSON.stringify(choice)
    let known = this.versions.get(name)
    if (!known) {
      known = chromium.launch({ headless: true, ...choice, args: process.getuid?.() === 0 ? ['--no-sandbox'] : [] })
        .then(async probe => { const version = probe.version().split('.')[0]!; await probe.close(); return version })
      this.versions.set(name, known)
      known.catch(() => this.versions.delete(name))
    }
    return known
  }

  private async launch(profile: string, options: object): Promise<BrowserContext> {
    const system = { linux: 'X11; Linux x86_64', darwin: 'Macintosh; Intel Mac OS X 10_15_7' }[process.platform as string] ?? 'Windows NT 10.0; Win64; x64'
    const choices = this.choices()
    for (const choice of choices) {
      try {
        return await chromium.launchPersistentContext(profile, { ...options, ...choice,
          userAgent: `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${await this.version(choice)}.0.0.0 Safari/537.36` })
      } catch (error) { if (choices.length === 1) throw error /* Otherwise it is not installed here. */ }
    }
    throw new Error('No browser found on this computer. Install Google Chrome, or run: npx playwright-core install chromium')
  }

  // ---- what a bot does --------------------------------------------------------

  async goto(tab: Tab, url: string): Promise<Seen> {
    this.note(tab, url)
    const full = await this.allowed(url)
    // A browser nobody looks at shows a PDF as an empty page.
    const paper = isPaper(full) ? await this.glance(full, new AbortController().signal, 9_000) : null
    if (paper) return paper
    const session = await this.session(tab)
    await this.reach(session.page, full, { patient: true })
    note(session, tab, { act: 'open', url: full })
    return this.showed(tab, await this.look(tab), full)
  }

  /** Goes to an address. A site that stays silent is left alone soon, and the tab is free again. */
  private async reach(page: Page, url: string, { again = false, patient = false } = {}): Promise<{ status: number }> {
    const host = site(url), seconds = this.env.pageSeconds * (patient && this.works(host) ? 2 : 1)
    if (!again) this.asked(url)
    try {
      const reply = await page.goto(url, { waitUntil: 'commit', timeout: seconds * 1000 })
      this.answered.set(host, Date.now())
      this.silent.delete(pageOf(url))
      return { status: reply?.status() ?? 200 }
    } catch (error) {
      const { message } = error as Error
      // The error page comes a moment later, and would get in the way of the next address.
      if (message.includes('net::')) await page.waitForURL(/^chrome-error:/, { timeout: 1_000 }).catch(() => {})
      if (/net::ERR_(?!ABORTED)/.test(message)) throw new Error(`${host} could not be reached.`)
      if (!/Timeout \d+ms/.test(message)) throw error
      await stopLoading(page)
      this.silent.set(pageOf(url), { when: Date.now(), quick: false })
      throw new Slow(`${host} did not answer within ${seconds} seconds.${patient && site(page.url()) === host ? ` The page you had there is still open, at ${page.url()}. Go on from that one.` : ''}`)
    }
  }

  /** What is on the page. After doing something to it, wait until it has settled down. */
  /** The page as it is now. With words to find, a long page gives its top and then the lines that mention them, with their numbers. */
  async look(tab: Tab, wait = true, find = ''): Promise<Seen> {
    const session = await this.session(tab)
    const { page } = session, url = page.url()
    if (wait) await settle(page)
    const over = await within(page.evaluate(onTop), 1_000).catch(() => null)
    const box = over && await page.locator(over.path).ariaSnapshot({ mode: 'ai', timeout: 2_000 }).catch(() => '')
    const before = session.read.get(page) ?? ''
    let whole = await words(page)
    // A list that only loads its next rows when it is scrolled has not said all it has. Before "nothing further down mentions
    // it" is said, the page is scrolled on a few times, for as long as that brings more.
    for (let more = 0; find && more < 4 && whole.length > MAX_PAGE && cut(squeeze(whole), MAX_PAGE, find, 3).endsWith(`Nothing further down it mentions "${find}".]`); more++) {
      await page.mouse.move(VIEW.width / 2, VIEW.height / 2).catch(() => {})
      await page.mouse.wheel(0, 6_000).catch(() => {})
      await within(page.evaluate(still, { calm: 150, most: 900 }), 1_500).catch(() => {})
      const longer = await words(page).catch(() => whole)
      if (longer.length <= whole.length) break
      whole = longer
    }
    session.read.set(page, whole)
    const down = session.down.get(page), { text: parted, at } = part(whole, down?.url === page.url() ? down.at : 0)
    session.down.set(page, { url: page.url(), at })
    const shown = find && whole.length > MAX_PAGE ? cut(squeeze(whole), MAX_PAGE, find, 3) : parted
    const place = this.placeIn(page, session.over, box)
    const text = `${inFront(whole, shown, before, over ? { says: over.says, refs: refsOf(box ?? ''), place } : null)}${shown}`
    const notice = session.notices.get(page)
    session.notices.delete(page)
    return this.showed(tab, { url: page.url() || url, title: await page.title().catch(() => ''), text: notice ? `[${notice}]\n${text}` : text })
  }

  /** How far the box that lies over the page was read. Another box, or another page, starts at the top. */
  private placeIn(page: Page, over: Session['over'], box: string | null): Place {
    const url = page.url(), ref = REF.exec(box ?? '')?.[1] ?? '', had = over.get(page)
    const place = had?.url === url && had.box === ref ? had : { url, box: ref, at: 0, last: 0 }
    if (box) over.set(page, place)
    else over.delete(page)
    return place
  }

  /** Reads a page without a browser when its own text already says it, and in a background tab otherwise. What is for sale comes first. */
  async peek(tab: Tab, url: string, stopped: AbortSignal, most = 9_000, find = ''): Promise<Seen> {
    this.note(tab, url)
    const full = await this.allowed(url), plain = await this.glance(full, stopped, most, find)
    stopped.throwIfAborted()
    if (plain) return this.showed(tab, plain, url)
    const page = await this.aside(tab)
    const { status } = await this.reach(page, full)
    await settle(page, 4_000)
    const look = () => Promise.all([page.title().catch(() => ''), words(page, 8_000), page.evaluate(productFacts).catch(() => []), page.evaluate(readProducts, 20).catch(() => [])])
    let [title, text, facts, products] = await look()
    const bare = () => spoken(text).replace(/[^\p{L}\p{N}]/gu, '').length < 8 && !facts.length && !products.length
    // A page that is still drawing itself says nothing yet. It gets one more moment, once.
    if (bare()) { await page.waitForTimeout(2_500); [title, text, facts, products] = await look() }
    const wall = turnedAway(status, title, text)
    if (wall) throw new Error(`${site(full)} ${wall}`)
    // An empty page is not something that was read. Saying so beats handing back a title and nothing else.
    if (bare()) throw new Error(`${site(full)} showed an empty page here. browser_open may still get it.`)
    const said = squeeze(text.replace(/ \[ref=(f\d+)?e\d+\]/g, ''))
    // A guessed address: the page that says it is not there still has the site's menu, and so the real addresses.
    if (status === 404 || notThere(page.url(), title, [...said.matchAll(/heading "([^"]{0,90})"/g)].slice(0, 6).map(([, words]) => words).join('\n'))) {
      const links = await page.evaluate(() => [...document.links].map(link => ({ words: (link.innerText || link.getAttribute('aria-label') || '').trim(), href: link.href }))).catch(() => [])
      throw new Error(`${site(full)} has no such page.${closest(links, full, find)}`)
    }
    const shelf = products.length > 1 ? `Products on this page:\n${products.map(item => `- ${item.name}, ${item.price}${item.soldOut ? ', SOLD OUT' : ''}, ${item.address}`).join('\n')}\n` : ''
    return this.showed(tab, { url: page.url(), title, text: `${facts.length ? `For sale here: ${facts.join(' | ')}\n` : ''}${shelf}${cut(said, most, find)}` }, url)
  }

  /** One request instead of a whole browser tab. Null when the page needs the browser after all. */
  private async glance(url: string, stopped: AbortSignal, most: number, find = ''): Promise<Seen | null> {
    const host = site(url)
    if (inBrowser(host) && !isPaper(url)) return null
    this.asked(url, true)
    // A document is fetched whole before it can be read, which takes longer than the top of a page. A site that has just answered is worth the longer wait too.
    const seconds = isPaper(url) || this.works(host) ? this.env.pageSeconds : Math.min(this.env.pageSeconds, 4), signal = after(seconds * 1000)
    try {
      const plain = await readPlain(url, { signal: AbortSignal.any([signal, stopped]), privateNetwork: this.env.privateNetwork, most, find })
      if (plain) { this.answered.set(host, Date.now()); this.silent.delete(pageOf(url)) }
      return plain && !turnedAway(plain.status, plain.title, plain.text) ? { url: plain.url, title: plain.title, text: `${clocks(plain.text)}${plain.facts.length ? `For sale here: ${plain.facts.join(' | ')}\n` : ''}${plain.text}` } : null
    } catch (error) {
      stopped.throwIfAborted()
      if (signal.aborted) { this.silent.set(pageOf(url), { when: Date.now(), quick: true }); throw new Slow(`${host} did not answer a quick read within ${seconds} seconds. browser_open may still get it.`) }
      if (/no such page|private network|sending us on|gave a PDF/.test((error as Error).message)) throw error
      return null
    }
  }

  private works(host: string): boolean { return Date.now() - (this.answered.get(host) ?? 0) < WORKING }

  /**
   * A page that said nothing a moment ago is not waited for again. One slow page says little about the others, so the whole
   * site is only left alone once a second page of it stayed silent too, and never when it works. A page that was too slow
   * for the quick read may still be opened in the browser, which waits longer.
   */
  private asked(url: string, quick = false): void {
    const host = site(url), quiet = [...this.silent].filter(([page, was]) => site(`http://${page}`) === host && Date.now() - was.when < SILENT && (quick || !was.quick)).map(([page]) => page)
    const whole = quiet.length > 1 && !this.works(host)
    if (whole || quiet.includes(pageOf(url))) throw new Slow(`${whole ? '' : 'This page of '}${host} did not answer a moment ago, so it was not tried again.`)
  }

  private async allowed(url: string): Promise<string> {
    const full = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`
    const wrong = this.env.privateNetwork ? null : await blockedHost(full)
    if (wrong) throw new Error(wrong)
    return full
  }

  /** Where the bot is now, without opening a browser that is not open yet. */
  async where({ chat, run }: Tab): Promise<string> {
    const session = await this.opening?.catch(() => null)
    return ((run ? session?.tabs.get(run) : undefined) ?? session?.chats.get(chat))?.url() ?? ''
  }

  /** The words on a numbered element, exactly as the page has them now. */
  /** Whether this is something one ticks or picks: a filter, an option, a tab. Whatever it is called, that sends nothing off. */
  async picks(tab: Tab, ref: string): Promise<boolean> {
    return (await this.element(tab, ref)).evaluate(node => {
      const pick = (node as HTMLElement).closest<HTMLElement>('[role=checkbox], [role=radio], [role=option], [role=switch], [role=tab], [role=menuitemcheckbox], [role=menuitemradio], option, select, input[type=checkbox], input[type=radio], label')
      const press = (node as HTMLElement).closest('button, a[href], [role=button], [role=link], input[type=submit], input[type=button]')
      if (!pick || (press && press !== pick && pick.contains(press))) return false
      return !(pick instanceof HTMLLabelElement) || /^(checkbox|radio)$/i.test(pick.control?.getAttribute('type') ?? '')
    })
  }

  async label(tab: Tab, ref: string): Promise<string> {
    const found = (await this.element(tab, ref))
    return found.evaluate(node => {
      const element = node as HTMLElement & { value?: string; labels?: NodeListOf<HTMLElement> }
      const named = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.innerText ?? '').join(' ')
      const button = element.closest('button, a, [role=button]') as HTMLElement | null
      const field = element.labels?.[0]?.innerText || element.getAttribute('placeholder')
      const typed = element.tagName === 'INPUT' && /^(submit|button)$/i.test(element.getAttribute('type') ?? '') ? element.value : ''
      return (element.getAttribute('aria-label') || named || typed || field || element.innerText || button?.getAttribute('aria-label')
        || button?.innerText || element.getAttribute('title') || element.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 120)
    })
  }

  async isSecret(tab: Tab, ref: string): Promise<boolean> {
    return (await this.element(tab, ref)).evaluate((node, secret) => (node as Element).matches(secret), SECRET)
  }

  /** Whether the page has something that only the owner may fill in. When it cannot be read, the owner had better look. */
  async needsOwner(tab: Tab): Promise<boolean> {
    const { page } = await this.session(tab)
    // Sign-ins and cards often sit in a page within the page.
    const found = await within(Promise.all(page.frames().map(async frame => {
      if (frame === page.mainFrame()) return frame.evaluate(onlyTheOwner)
      return await (await frame.frameElement()).isVisible() && frame.evaluate(onlyTheOwner)
    }).map((each, index) => index ? each.catch(() => false) : each)), 2_000).catch(() => [true])
    return found.includes(true)
  }

  /** In a chat box Enter sends; in a search box it only searches. */
  async sendsOnEnter(tab: Tab, ref: string): Promise<boolean> {
    return (await this.element(tab, ref)).evaluate(node => node.tagName === 'TEXTAREA' || (node as HTMLElement).isContentEditable)
  }

  private async element(tab: Tab, ref: string) {
    if (!/^(f\d+)?e\d+$/.test(ref)) throw new Error('Use an element number from the latest page, such as e12.')
    const { page } = await this.session(tab)
    // Another job may have been busy in the tab next door, and a click in a tab that is not in front takes two seconds to arrive.
    await page.bringToFront()
    const found = page.locator(`aria-ref=${ref}`)
    if (await found.count().catch(() => 0) !== 1) throw new Error(`${ref} is not on the page any more. Read the page again.`)
    return found
  }

  async click(tab: Tab, ref: string): Promise<Seen> {
    const button = await this.element(tab, ref)
    const link = await button.evaluate(node => (node as Element).closest('a')?.href ?? '')
    const did = await this.write(tab, ref, { act: 'click' })
    // Shops draw their own round buttons and hide the real ones, which then cannot be clicked the usual way.
    if (did && 'role' in did && /^(radio|checkbox)$/.test(did.role)) await button.click({ timeout: 1_500 }).catch(() => button.evaluate(node => (node as HTMLElement).click()))
    else await button.click({ timeout: 4_000 }).catch(async (error: unknown) => {
      const over = await within((await this.session(tab)).page.evaluate(covered), 1_000).catch(() => null)
      if (over) throw new Error(`Something lies over the page and comes first: "${over.says}". browser_read shows it.`)
      await button.click({ timeout: 6_000 }).catch(() => { throw error })
    })
    const seen = await this.look(tab)
    // A plain link is only a way to a page, and going straight there is quicker.
    const trail = (await this.session(tab)).trails.get(tab.run ?? '')
    if (did && link === seen.url && trail?.at(-1) === did) trail[trail.length - 1] = { act: 'open', url: link }
    return seen
  }

  async type(tab: Tab, ref: string, text: string, enter: boolean): Promise<Seen> {
    const field = await this.element(tab, ref)
    await this.write(tab, ref, { act: 'type', text, enter })
    const { page } = await this.session(tab), from = Date.now()
    await field.fill(text, { timeout: 10_000 }).catch(async () => {
      await field.click({ timeout: 10_000 })
      await page.keyboard.insertText(text)
    })
    if (enter) await field.press('Enter')
    // Boxes that help you fill them in wait until you stop typing, and then ask their server.
    else if (text.trim().length > 2) await replied(page, from)
    return this.look(tab)
  }

  async choose(tab: Tab, ref: string, option: string): Promise<Seen> {
    const list = await this.element(tab, ref)
    await this.write(tab, ref, { act: 'choose', text: option })
    await list.selectOption({ label: option }, { timeout: 10_000 })
    return this.look(tab)
  }

  /** Moves the picture, and also the words: a long page is read one part after the other, and a long box that lies over it goes first. */
  async scroll(tab: Tab, down: boolean): Promise<Seen> {
    const session = await this.session(tab), { page } = session
    await page.mouse.move(VIEW.width / 2, VIEW.height / 2)
    await page.mouse.wheel(0, down ? 650 : -650)
    const place = session.over.get(page), next = (place?.at ?? 0) + (down ? 1 : -1)
    if (place?.url === page.url() && next >= 0 && next <= place.last) place.at = next
    else session.down.set(page, { url: page.url(), at: Math.max(0, (session.down.get(page)?.at ?? 0) + (down ? NEXT_PART : -NEXT_PART)) })
    return this.look(tab)
  }

  async back(tab: Tab): Promise<Seen> {
    const session = await this.session(tab)
    note(session, tab, { act: 'back' })
    await session.page.goBack({ timeout: 20_000 }).catch(() => null)
    return this.look(tab)
  }

  // ---- doing things again from notes --------------------------------------------

  /** What this job did so far, or null when that cannot be repeated. */
  /** Goes through a shop's till, page by page, until the button that pays or something that is not clear. */
  async till(tab: Required<Tab>, wishes: string[], signal: AbortSignal): Promise<{ seen: Seen; did: string[]; end: { last: string; label: string } | { stop: string } }> {
    const session = await this.session(tab), did: string[] = []
    let seen = await this.look(tab), before = ''
    for (let step = 0; step < 25; step++) {
      signal.throwIfAborted()
      const whole = session.read.get(session.page) ?? '', turn = tillStep(whole, wishes)
      if (!('press' in turn)) return { seen, did, end: turn }
      const now = `${turn.label} ${whole.replace(/\[ref=\w+\]/g, '')}`
      if (now === before) return { seen, did, end: { stop: `"${turn.label}" did not lead anywhere. The page probably wants something filled in first.` } }
      before = now
      seen = await this.click(tab, turn.press)
      did.push(turn.label)
    }
    return { seen, did, end: { stop: 'This till has too many pages.' } }
  }

  async trail({ run }: Tab): Promise<Did[] | null> {
    const trail = (await this.opening)?.trails.get(run ?? '')
    return trail ? [...trail] : null
  }

  /** Puts an element the bot is about to use in words that still find it next week. */
  async describe(tab: Tab, ref: string, more: { act: 'click' | 'type' | 'choose'; text?: string; enter?: boolean }): Promise<Did | null> {
    const session = await this.session(tab)
    const place = inWords(session.read.get(session.page) ?? '', ref)
    return place ? { ...more, ...place, near: await (await this.element(tab, ref)).evaluate(nearby) } : null
  }

  private async write(tab: Tab, ref: string, more: Parameters<Browsers['describe']>[2]): Promise<Did | null> {
    const did = await this.describe(tab, ref, more)
    note(await this.session(tab), tab, did)
    return did
  }

  /** Notes something that was done in other tabs, but belongs to this job's way to the till. */
  async noted(tab: Tab, did: Did): Promise<void> { note(await this.session(tab), tab, did) }

  /** Does one noted step again, as soon as the page is ready for it. Says what is different if it cannot. */
  async redo(tab: Tab, did: Exclude<Did, { act: 'basket' }>): Promise<string | null> {
    const session = await this.session(tab)
    const { page } = session
    await page.bringToFront()
    if (did.act === 'open') {
      if (!this.env.privateNetwork && await blockedHost(did.url)) return 'that address is not allowed any more'
      await this.reach(page, did.url, { patient: true })
    } else if (did.act === 'back') await page.goBack({ timeout: 20_000, waitUntil: 'commit' })
    else {
      const target = page.getByRole(did.role as 'button', did.name ? { name: did.name, exact: true } : {}).nth(did.nth)
      if (!await target.waitFor({ state: 'visible', timeout: 6_000 }).then(() => true, () => false)) return `"${did.name}" is not on the page`
      // What is next to the button must be the same too: the same dish, at the same price. Next to a box it says little.
      if (did.act === 'click' && await target.evaluate(nearby) !== did.near) return `what is around "${did.name}" has changed`
      await arrived(page)
      if (did.act === 'click') await (/^(radio|checkbox)$/.test(did.role) ? target.click({ timeout: 1_500 }).catch(() => target.evaluate(node => (node as HTMLElement).click())) : target.click({ timeout: 10_000 }))
      if (did.act === 'choose') await target.selectOption({ label: did.text! }, { timeout: 10_000 })
      if (did.act === 'type') { await target.fill(did.text!, { timeout: 10_000 }); if (did.enter) await target.press('Enter') }
    }
    note(session, tab, did)
    return null
  }

  // ---- a whole shopping list at once ----------------------------------------------

  /** Which of these names the page does not show anywhere. Shops shorten names, so most of the words will do. */
  async missing(tab: Tab, names: string[]): Promise<string[]> {
    const session = await this.session(tab), split = (text: string) => new Set(text.toLowerCase().normalize('NFKD').match(/[\p{L}\d]+/gu) ?? [])
    const lines = (session.read.get(session.page) ?? '').split('\n').map(split)
    return names.filter(name => { const wanted = [...split(name)]; return !lines.some(line => wanted.filter(word => line.has(word)).length >= wanted.length * 0.7) })
  }

  /** Opens a page nobody needs to look at, so without its pictures, and lists the products on it. */
  async products(tab: Tab, address: string, most = 6): Promise<Product[]> {
    this.note(tab, address)
    await this.allowed(address)
    const page = await this.aside(tab)
    const { status } = await this.reach(page, address)
    // Shops fill their shelves after the page itself is there.
    for (let from = Date.now(), until = from + 10_000, busy = from; ;) {
      const asked = Date.now(), found = await page.evaluate(readProducts, most).catch(() => [])
      // A page that is slow to answer is still at work, and so is one that waits for something.
      if (unfinished(page) || Date.now() - asked > 250) busy = Date.now()
      if (found.length >= Math.min(most, 3) || (found.length && !unfinished(page))) return found
      const calm = Date.now() - busy > 2_000 && Date.now() - from > 3_000
      if (calm || Date.now() > until) {
        if (found.length) return found
        const says = await page.evaluate(() => `${document.title}\n${document.body?.innerText.slice(0, 20_000) ?? ''}`).catch(() => '')
        const wall = turnedAway(status, says.split('\n')[0]!, says)
        if (wall) throw new Error(`${site(address)} ${wall}`)
        // A search that breaks often says "0 results" as well.
        if (BROKEN.test(says)) throw new Error(`${site(address)} says that something went wrong on its side. Its search may work again later.`)
        if (NOTHING.test(says)) return []
        throw new Error(`${site(address)} showed no products I could read.`)
      }
      await new Promise(resolve => setTimeout(resolve, 60))
    }
  }

  /** What a search engine found. */
  async hits(tab: Tab, address: string): Promise<Hit[]> {
    const page = await this.aside(tab)
    await this.reach(page, address)
    await settle(page, 4_000)
    return page.evaluate(readHits)
  }

  /** What the food labels of these products say, read from the page the tab is on. */
  async labels(tab: Tab, products: Product[]): Promise<(number | null)[]> {
    return (await this.aside(tab)).evaluate(foodLabels, products.map(product => product.address)).catch(() => products.map(() => null))
  }

  /** How a shop's home page says it can be searched, as an address with {words} in it. */
  async searchedAt(tab: Tab, home: string): Promise<string | null> {
    this.note(tab, home)
    await this.allowed(home)
    const page = await this.aside(tab)
    await this.reach(page, home)
    await settle(page, 3_000)
    return page.evaluate(searchBox)
  }

  /** Puts one product in the basket. Says what went wrong, or what the page wants first. */
  async addToBasket(tab: Tab, address: string, quantity: number): Promise<{ wrong?: string; asks?: Box }> {
    const page = await this.aside(tab)
    await page.bringToFront()
    const find = async (more: boolean) => (await page.evaluateHandle(basketButton, { address, more })).asElement()
    let button = await find(false)
    if (!button) {
      await this.reach(page, address)
      // Shops put the button there a moment after the page itself.
      for (const until = Date.now() + 6_000; ;) {
        await settle(page)
        button = await find(false)
        if (button || Date.now() > until) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    if (!button) return { wrong: 'there is no button to add it' }
    for (let count = 1; count <= quantity; count++) {
      const next = count === 1 ? button : await find(true) ?? await find(false)
      if (!next) return { wrong: `only ${count - 1} of ${quantity} are in the basket` }
      await next.click({ timeout: 10_000 })
      await settle(page)
      const asks = await page.evaluate(covered)
      if (asks) return { asks }
    }
    return {}
  }

  /** The job goes on in the page a background tab is showing. */
  async moveTo(from: Tab, tab: Required<Tab>): Promise<Seen> { await this.follow(from, tab); return this.look(tab) }

  /** The job goes on in the shop's basket. */
  async basket(from: Tab, tab: Required<Tab>): Promise<Seen> {
    await this.follow(from, tab)
    const { page } = await this.session(tab)
    await page.bringToFront()
    for (let turn = 0; turn < 3; turn++) {
      const button = (await page.evaluateHandle(openBasketButton, turn)).asElement()
      if (!button) break
      if (!await button.click({ timeout: 2_500 }).then(() => true, () => false)) continue
      await settle(page)
      if (await page.evaluate(basketIsOpen).catch(() => true)) break
    }
    return this.look(tab)
  }

  /** WhatsApp works in one tab at a time, so messages from different chats wait for each other. */
  private line: Promise<unknown> = Promise.resolve()
  inLine<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.line.then(work)
    this.line = turn.catch(() => {})
    return turn
  }

  /** The page itself, for the few places that need exact steps rather than a model. */
  async page(tab: Tab): Promise<Page> {
    const { page } = await this.session(tab)
    await page.bringToFront()
    return page
  }

  /**
   * Keeps a picture of the page as a step of the job left it, for the owner's chat. It stays on this computer.
   * There is none while a card, a password or a code is typed in on the page, in a page within it too, or when
   * that cannot be told. A job without a page of its own gets none either, and no page is opened for one.
   */
  async picture({ run }: Required<Tab>, step: number, quality = 50): Promise<boolean> {
    const page = (await this.opening?.catch(() => undefined))?.tabs.get(run)
    if (!page || page.isClosed() || !/^https?:/.test(page.url())) return false
    const typed = (boxes: string) => [...document.querySelectorAll<HTMLInputElement>(boxes)].some(box => box.value !== '')
    // A page within the page that is gone by now shows nothing.
    const secret = await within(Promise.all(page.frames().map(frame => frame.evaluate(typed, TYPED).catch(() => false))), 800).catch(() => [true])
    if (secret.includes(true)) return false
    const picture = await page.screenshot({ type: 'jpeg', quality, timeout: 3_000, animations: 'allow' }).catch(() => undefined)
    if (picture) this.shots.save(run, step, picture)
    return Boolean(picture)
  }

  // ---- what the owner does on the live screen ------------------------------------

  async screen(tab: Tab): Promise<{ image: string; url: string; width: number; height: number }> {
    const { page } = await this.session(tab)
    const image = await page.screenshot({ type: 'jpeg', quality: 55, timeout: 10_000, animations: 'allow' })
    return { image: image.toString('base64'), url: page.url(), ...VIEW }
  }

  async input(tab: Tab, input: Input): Promise<void> {
    const { page } = await this.session(tab)
    // Another chat may be in front, and a click in a tab that is not takes two seconds to arrive.
    await page.bringToFront()
    switch (input.type) {
      case 'click': await page.mouse.click(clamp(input.x, VIEW.width), clamp(input.y, VIEW.height)); break
      case 'text': await page.keyboard.insertText(String(input.text).slice(0, 2_000)); break
      case 'key':
        if (!KEYS.has(input.key)) throw new Error('That key is not supported.')
        await page.keyboard.press(input.key)
        break
      case 'scroll': await page.mouse.wheel(0, clamp(input.dy + 2_000, 4_000) - 2_000); break
      case 'goto': await this.reach(page, await this.allowed(input.url), { again: true, patient: true }); break
      case 'back': await page.goBack({ timeout: 20_000 }).catch(() => null); break
      default: throw new Error('Unknown input.')
    }
  }

  /** Closes the browser when nobody has used it for a while. Logins stay in its folder. */
  async rest(busy: boolean, idle = 20 * 60_000): Promise<void> {
    const session = await this.opening?.catch(() => null)
    if (session && !busy && Date.now() - session.used > idle) await session.context.close().catch(() => {})
  }

  async close(): Promise<void> {
    this.closed = true
    await (await this.opening?.catch(() => null))?.context.close().catch(() => {})
  }
}

/** One page, however its address is written. */
const pageOf = (url: string) => { const { host, pathname, search } = new URL(url); return `${host}${pathname}${search}` }

/** A site that did not answer in time. Asking it again at once would only cost the same wait again. */
export class Slow extends Error {}

async function stopLoading(page: Page): Promise<void> {
  const line = await within(page.context().newCDPSession(page), 1_000).catch(() => null)
  if (line) await within(line.send('Page.stopLoading'), 1_000).catch(() => {})
  await line?.detach().catch(() => {})
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(Number(value) || 0, 0), max)
}

/** Adds a step to what the job did, or gives up on the notes when there are no words for it. */
function note(session: Session, { run = '' }: Tab, did: Did | null): void {
  const trail = session.trails.get(run)
  if (trail === undefined) session.trails.set(run, did && [did])
  else if (did) trail?.push(did)
  else session.trails.set(run, null)
}

/** The role and name of a numbered element, and which one it is when several are called the same. */
export function inWords(page: string, ref: string): { role: string; name: string; nth: number } | null {
  const seen = new Map<string, number>()
  let inside = Infinity
  for (const line of page.split('\n')) {
    const found = /^(\s*)- '?([a-z]+)(?: ("(?:[^"\\]|\\.)*"))?[^\n]*?\[ref=((?:f\d+)?e\d+)\]/.exec(line)
    if (!found) continue
    const deep = found[1]!.length, role = found[2]!, name = found[3] ? JSON.parse(found[3].replaceAll("''", "'")) as string : ''
    // A page inside the page, such as a card form: names alone do not find things in there.
    if (deep > inside) { if (found[4] === ref) return null; continue }
    inside = role === 'iframe' ? deep : Infinity
    const nth = seen.get(`${role} ${name}`) ?? 0
    seen.set(`${role} ${name}`, nth + 1)
    if (found[4] === ref) return role === 'generic' ? null : { role, name, nth }
  }
  return null
}

/** The words around an element, up to the first box that says more than the element itself. */
function nearby(node: Node): string {
  const own = ((node as HTMLElement).innerText ?? '').trim().length
  let box = (node as Element).parentElement
  while (box?.parentElement && box !== document.body && box.innerText.trim().length <= own + 2) box = box.parentElement
  return (box?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
}

const TRACKERS = ['*google-analytics.com*', '*googletagmanager.com*', '*doubleclick.net*', '*googlesyndication.com*', '*connect.facebook.net*', '*facebook.com/tr*',
  '*hotjar.com*', '*clarity.ms*', '*analytics.tiktok.com*', '*bat.bing.com*', '*segment.io*', '*segment.com*', '*fullstory.com*', '*mouseflow.com*', '*criteo.com*', '*nr-data.net*']
/** Kinds of things, rather than addresses: many shops serve pictures from addresses that do not look like one. */
const PICTURES = ['Image', 'Media', 'Font']

/** Things a page loads that no bot needs: who is watching, and in the background also what it looks like. */
async function without(page: Page, what: string[]): Promise<() => Promise<unknown>> {
  try {
    const line = await page.context().newCDPSession(page)
    if (what === TRACKERS) {
      await line.send('Network.enable')
      await line.send('Network.setBlockedURLs', { urls: what })
      return () => line.send('Network.setBlockedURLs', { urls: [] })
    }
    line.on('Fetch.requestPaused', ({ requestId }) => { void line.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {}) })
    await line.send('Fetch.enable', { patterns: what.map(resourceType => ({ urlPattern: '*', resourceType: resourceType as 'Image' })) })
    return () => line.send('Fetch.disable').catch(() => {})
  } catch { return async () => {} /* This browser cannot do it. Then it is only slower. */ }
}

/** What each page is still fetching, and since when. */
const loading = new WeakMap<Page, Map<Request, number>>()
const MATTERS = new Set(['document', 'script', 'stylesheet', 'xhr', 'fetch'])

function follow(page: Page): void {
  const open = new Map<Request, number>()
  loading.set(page, open)
  page.on('request', request => { if (MATTERS.has(request.resourceType())) open.set(request, Date.now()) })
  page.on('requestfinished', request => open.delete(request))
  page.on('requestfailed', request => open.delete(request))
}

/**
 * Waits just long enough: nothing the page asked for is still on its way, and
 * nothing on it has moved for a moment. Most pages are there in a fraction of a
 * second; a page that never stops moving gets three.
 */
async function settle(page: Page, dom = 10_000): Promise<void> {
  const from = Date.now(), until = from + 3_000
  // A chat or advert that keeps a line open for good is not something to wait for.
  const busy = () => unfinished(page, from - 300)
  do {
    await arrived(page, from - 300, until, Math.max(from + dom - Date.now(), 1))
    // Going to another page ends this early. Then the new page is waited for. A page that is stuck half way never answers at all.
    await within(page.evaluate(still, { calm: 100, most: 500 }), 3_000).catch(() => page.waitForLoadState('domcontentloaded', { timeout: Math.max(from + dom - Date.now(), 1) }).catch(() => {}))
  } while (busy() && Date.now() < until)
}

/** Waits until the page starts to do something about what was typed: it asks its server something, or shows something new. */
async function replied(page: Page, from: number): Promise<void> {
  let over = false
  const grown = page.evaluate(most => new Promise<void>(resolve => {
    const done = () => { watcher.disconnect(); resolve() }
    const watcher = new MutationObserver(all => { if (all.some(each => [...each.addedNodes].some(node => node.nodeType === 1 && (node as HTMLElement).innerText?.trim()))) done() })
    watcher.observe(document, { subtree: true, childList: true })
    setTimeout(done, most)
  }), REPLY).catch(() => {}).finally(() => { over = true })
  while (!over && !unfinished(page, from)) await new Promise(resolve => setTimeout(resolve, 20))
  if (!over) await arrived(page, from)
  void grown
}

/** Whether the page is still waiting for something it asked for a moment ago. */
function unfinished(page: Page, after = 0): boolean {
  return [...loading.get(page)?.values() ?? []].some(since => since > after && Date.now() - since < 2_000)
}

/** Everything the page asked for has come in. */
async function arrived(page: Page, after = 0, until = Date.now() + 2_000, dom = 10_000): Promise<void> {
  await page.waitForLoadState('domcontentloaded', { timeout: dom }).catch(() => {})
  while (unfinished(page, after) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 15))
}

function still({ calm, most }: { calm: number; most: number }): Promise<void> {
  return new Promise(resolve => {
    const done = () => { watcher.disconnect(); clearTimeout(timer); clearTimeout(end); resolve() }
    const watcher = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, calm) })
    let timer = setTimeout(done, calm)
    const end = setTimeout(done, most)
    watcher.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  })
}

/** Everything on the page in words, with secrets blanked out. */
/** What a page says, without the names of its parts: next to nothing for a page that has not drawn itself. */
export const spoken = (text: string): string => text.replace(/\[[^\]]*\]/g, '').replace(/^\s*- (?:\/url:.*|[a-z]+\b:?)/gm, '').replace(/["':]/g, ' ').replace(/\s+/g, ' ').trim()

async function words(page: Page, most = 15_000): Promise<string> {
  let text = await page.ariaSnapshot({ mode: 'ai', timeout: most })
  for (const secret of await within(secrets(page), most)) text = text.replaceAll(secret, '••••')
  return text.replace(/ \[cursor=pointer\]| \[active\]/g, '')
}

/** One part of a page that is too long to read at once. */
function part(whole: string, wanted: number): { text: string; at: number } {
  if (whole.length <= MAX_PAGE) return { text: whole, at: 0 }
  const text = squeeze(whole), at = Math.min(wanted, Math.ceil(Math.max(0, text.length - MAX_PAGE) / NEXT_PART) * NEXT_PART)
  const rest = text.length - at - MAX_PAGE
  return { at, text: `${at ? '[The page before this part is left out. Scroll up to see it.]\n' : ''}${text.slice(at, at + MAX_PAGE)}${rest > 0 ? '\n[The page goes on. Scroll down to read the next part.]' : ''}` }
}

const REF = /\[ref=((?:f\d+)?e\d+)\]/
export const refsOf = (text: string) => new Set([...text.matchAll(new RegExp(REF, 'g'))].map(found => found[1]!))

/**
 * What the owner sees first but a long page says last: a box that lies over the page, and what appeared since the page was last read.
 * Only what is not in the part that is shown anyway. A box too long for one go is read part by part, and `place` keeps where we are.
 */
export function inFront(whole: string, shown: string, before: string, over: { says: string; refs: Set<string>; place?: Place } | null): string {
  const lines = whole.split('\n'), there = refsOf(shown), known = refsOf(before), all = refsOf(whole)
  const refAt = (at: number) => REF.exec(lines[at]!)?.[1], deep = (at: number) => lines[at]!.length - lines[at]!.trimStart().length
  /** This line and everything that belongs to it. */
  const end = (at: number) => { let next = at + 1; while (next < lines.length && deep(next) > deep(at)) next++; return next }
  const pick = (wanted: (ref: string) => boolean) => {
    const found: string[] = []
    for (let at = 0; at < lines.length;) {
      const ref = refAt(at)
      if (!ref || !wanted(ref)) { at++; continue }
      const to = end(at), inside = [...refsOf(lines.slice(at, to).join('\n'))]
      // Mostly things that were there already, in a new wrapper: only what is new in it counts.
      if (inside.filter(wanted).length < inside.length * 0.7) { at++; continue }
      if (!inside.every(each => there.has(each))) found.push(...lines.slice(at, to).map(line => line.slice(deep(at))))
      at = to
    }
    return squeeze(found.join('\n'))
  }
  const box = over ? partOfBox(pick(ref => over.refs.has(ref)), over.place) : ''
  // Another page altogether is not news on this one.
  const same = known.size && [...all].filter(ref => known.has(ref)).length > all.size * 0.4
  const fresh = same ? pick(ref => !known.has(ref) && !over?.refs.has(ref)) : ''
  const news = fresh.length > FRONT ? `${fresh.slice(0, FRONT)}\n[There is more of this.]` : fresh
  return `${over ? `[This lies over the page and comes first: "${over.says}"]\n${box && `${box}\n`}` : ''}${news ? `[New on the page since you last read it:]\n${news}\n` : ''}${box || news ? '[The page itself:]\n' : ''}`
}

/** One part of a box that is too long to read at once, and the buttons in what comes after it: "Add to cart" is often the very last thing. */
function partOfBox(text: string, place: Place = { url: '', box: '', at: 0, last: 0 }): string {
  const parts: string[] = []
  let rest = text
  while (rest.length > FRONT) {
    // Cut between two lines, so that nothing loses its number.
    const line = rest.lastIndexOf('\n', FRONT), to = line > 0 ? line : FRONT
    parts.push(rest.slice(0, to))
    rest = rest.slice(line > 0 ? to + 1 : to)
  }
  parts.push(rest)
  place.last = parts.length - 1
  place.at = Math.min(place.at, place.last)
  const later = parts.slice(place.at + 1).join('\n')
  const buttons = [...later.matchAll(/^\s*- '?(button "(?:[^"\\]|\\.)+".*?\[ref=\w+\])/gm)].slice(-LAST_BUTTONS).map(found => `- ${found[1]}`)
  return `${place.at ? '[The part of this box before this one is left out. Scroll up to see it.]\n' : ''}${parts[place.at]}${
    later ? `\n[This box goes on. Scroll down to read the next part of it.${buttons.length ? ' The last buttons in it:' : ''}]${buttons.map(button => `\n${button}`).join('')}` : ''}`
}

const USEFUL = /\b(basket|cart|trolley|bag|sign|log ?in|account|orders?|search|checkout|deliver)/i
/**
 * Big sites open with hundreds of menu links, and what you came for is far below them.
 * The first few links of a menu say enough, next to the boxes and the links to the basket and the account.
 */
export function squeeze(text: string, keep = 8): string {
  const out: string[] = []
  let menu = -1, links = 0, left = 0, dropped = false
  const end = () => { if (left) out.push(`${' '.repeat(menu + 2)}[${left} more links in this menu are left out]`); menu = -1; left = 0 }
  for (const line of text.split('\n')) {
    const deep = line.length - line.trimStart().length
    if (menu >= 0 && deep <= menu) end()
    if (menu < 0) {
      if (/^\s*- '?(navigation|banner|contentinfo|menu|menubar)\b/.test(line)) { menu = deep; links = 0; dropped = false }
      out.push(line)
      continue
    }
    const [, role = ''] = /^\s*- '?([a-z]+)/.exec(line) ?? []
    // An address belongs to the link above it.
    if (/^\s*- \/url:/.test(line)) { if (!dropped) out.push(line); continue }
    const link = role === 'link' || role === 'menuitem' || role === 'button'
    dropped = !(links < keep || USEFUL.test(line) || /^(textbox|searchbox|combobox)$/.test(role))
    if (dropped && link) left++
    if (link) links++
    if (!dropped) out.push(line)
  }
  end()
  return out.join('\n')
}

/** Sites that think a program is asking show a page that looks like an answer but is not one. */
export function turnedAway(status: number, title: string, text: string): string | null {
  if (/just a moment|attention required|access denied|are you (a )?(human|robot)|pardon our interruption|unusual traffic|security check/i.test(title)
    || (text.length < 6_000 && /unusual traffic|verify (that )?you are (a )?human|captcha|press (and|&) hold|enable javascript and cookies/i.test(text))) return 'wants to check that we are human, so it could not be read here.'
  return status >= 400 && status !== 404 ? `turned us away (error ${status}).` : null
}
const BROKEN = /(something|this) went wrong|an error (has )?occurred|technical (difficult|problem|error)|temporarily unavailable|try again later/i
const NOTHING = /\b(0|no|zero) (search )?(results|products|items|matches)\b|nothing (was )?(found|matched)|(did not|didn.t|could not|couldn.t) (match|find)|no .{0,60}(was|were) found/i

/** Values of password, card and code boxes anywhere on the page, so they can be blanked out. */
async function secrets(page: Page): Promise<string[]> {
  const found = await Promise.all(page.frames().map(frame => frame.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>('input[type=password], input[autocomplete^="cc-"], input[autocomplete="one-time-code"], input[autocomplete*="password"]')]
      .map(input => input.value).filter(value => value.length > 2)).catch(() => [] as string[])))
  return found.flat().sort((a, b) => b.length - a.length)
}
