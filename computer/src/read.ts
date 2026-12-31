// Reads a page the way a link preview does: one request, no browser. Most pages say
// what they have to say in their own text, and that takes a fraction of a second.
// The few that build themselves with a script come back as null, for the browser.
// A PDF is read here too, a few pages at a time: fees, forms and timetables are often only in one.
import { getDocumentProxy } from 'unpdf'
import { fetch } from './net.ts'
import { blockedHost, site } from './policy.ts'

export interface Plain { url: string; status: number; title: string; text: string; facts: string[] }

const LARGEST = 3_000_000, HOPS = 5
/** A PDF larger than this is not fetched to the end. */
const PAPER = 15_000_000
/** An address that says itself that it is a PDF. */
export const isPaper = (address: string): boolean => /\.pdf($|[?#])/i.test(address)
/** What stands between < and >. A quoted value may hold a > of its own. */
const REST = `(?:"[^"]*"|'[^']*'|[^'">])*`
const TAG = new RegExp(`</?[a-z!]${REST}>`, 'gi'), LINK = new RegExp(`<a\\b(${REST})>([\\s\\S]*?)</a>`, 'gi')
const BREAK = new RegExp(`<(br|hr|/?(p|div|li|ul|ol|tr|table|section|article|h[1-6]|dt|dd|option))\\b${REST}>`, 'gi')
/** Less than this is a page that still has to be put together, or one that only says hello. */
const THIN = 500

export async function readPlain(address: string, { signal, privateNetwork, most = 9_000, find = '' }: { signal: AbortSignal; privateNetwork: boolean; most?: number; find?: string }): Promise<Plain | null> {
  let url = address
  for (let hop = 0; hop <= HOPS; hop++) {
    const wrong = privateNetwork ? null : await blockedHost(url)
    if (wrong) throw new Error(wrong)
    const reply = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; chomiii; a personal assistant)', accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5', 'accept-language': 'en' } })
    const next = reply.status >= 300 && reply.status < 400 ? reply.headers.get('location') : null
    if (next) { await reply.body?.cancel(); url = new URL(next, url).href; continue }
    if (reply.status === 404 || reply.status === 410) throw new Error(`${site(url)} has no such page.${await instead(url, reply.body, signal, find)}`)
    const type = reply.headers.get('content-type') ?? ''
    if (reply.ok && (/pdf/i.test(type) || (/octet-stream/i.test(type) && isPaper(url)))) return paper(url, reply.status, reply.body, Number(/[#&]page=(\d+)/i.exec(address)?.[1] ?? 1), most, find)
    if (!reply.ok || !/html/.test(type)) { await reply.body?.cancel(); return null }
    const html = new TextDecoder().decode(await upTo(reply.body, LARGEST)), { title, text, facts } = pageInWords(html, url)
    if (text.length < THIN && !facts.length) return null
    // Many sites say "page not found" on an ordinary page, or send a wrong address on to one.
    if (notThere(url, title, text)) throw new Error(`${site(address)} has no such page.${closest(menu(html, url), address, find)}`)
    return { url, status: reply.status, title, facts, text: cut(text, most, find) }
  }
  throw new Error(`${site(address)} keeps sending us on to another page.`)
}

/**
 * A long page cut to size. Told what to look for, it keeps the top of the page and then the lines further down
 * that have those words, so that one read finds what a page says far below its menu.
 */
export function cut(text: string, most: number, find = '', beside = 1): string {
  if (text.length <= most) return text
  // "Fees" also finds "fee". A word inside a longer one, or inside the address of a link, is not a mention.
  const words = [...new Set((find.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(word => word.length > 4 ? word.replace(/s$/, '') : word))]
  const starts = words.map(word => new RegExp(`(?<![\\p{L}\\p{N}])${word}`, 'u'))
  if (!words.length) return `${text.slice(0, most)}\n[The page goes on.]`
  const top = text.slice(0, Math.floor(most / 3)), lines = text.slice(top.length).split('\n'), room = most - top.length
  const points = lines.map(line => { const low = line.toLowerCase().replace(/\]\([^)]*\)/g, ']'); return starts.filter(word => word.test(low)).length })
  const best = Math.max(...points)
  if (!best) return `${text.slice(0, most)}\n[The page goes on. Nothing further down it mentions "${find}".]`
  // The lines with the most of the words first, each with the line before and after it. A page read in the browser has one line
  // for each cell and button, so there a few more lines come along.
  const along = Array.from({ length: 2 * beside + 1 }, (_, at) => at - beside)
  const kept = new Set<number>()
  let size = 0
  for (let want = best; want >= Math.max(1, best - 1); want--) {
    for (const [index, has] of points.entries()) {
      if (has !== want || size >= room) continue
      for (const near of along.map(step => index + step)) if (lines[near] !== undefined && !kept.has(near)) { kept.add(near); size += Math.min(lines[near].length, LINE) + 1 }
    }
  }
  const found = [...kept].sort((a, b) => a - b).map((index, at, all) => `${at && all[at - 1] !== index - 1 ? '[...]\n' : ''}${around(lines[index]!, words)}`)
  return `${top}\n[...]\n[Further down the page, the lines that mention "${find}":]\n${found.join('\n')}\n[The page goes on.]`
}
/** One line is kept up to this length. */
const LINE = 700
/** A very long line, cut down to the part around the first of the words. */
function around(line: string, words: string[]): string {
  if (line.length <= LINE) return line
  const low = line.toLowerCase(), at = Math.max(0, Math.min(...words.map(word => low.indexOf(word)).filter(place => place >= 0), line.length) - LINE / 3)
  return `${at ? '...' : ''}${line.slice(at, at + LINE)}...`
}

/**
 * A guessed address that is not there. The page that says so mostly carries the site's menu, and the front page does:
 * the pages of the site that come closest are named, so that the next address is a real one and not another guess.
 */
export async function instead(url: string, body: AsyncIterable<Uint8Array> | null, signal: AbortSignal, find: string): Promise<string> {
  try {
    const gone = new URL(url), front = new URL('/', gone).href
    let found = menu(new TextDecoder().decode(await upTo(body, LARGEST)), url)
    if (found.length < 5 && gone.pathname !== '/') {
      const reply = await fetch(front, { signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; chomiii; a personal assistant)', accept: 'text/html,application/xhtml+xml', 'accept-language': 'en' } })
      if (reply.ok && /html/.test(reply.headers.get('content-type') ?? '')) found = [...found, ...menu(new TextDecoder().decode(await upTo(reply.body, LARGEST)), front)]
      else await reply.body?.cancel()
    }
    return closest(found, url, find)
  } catch { return '' }
}
/** Of the links of a site, the ones that come closest to an address that was not there. Without any, the first few of its menu. */
export function closest(found: { words: string; href: string }[], url: string, find = ''): string {
  const gone = new URL(url), here = gone.hostname.replace(/^www\./, '')
  const wanted = stems(`${decodeURIComponent(gone.pathname)} ${find}`).filter(word => !/^(home|index|html?|php|aspx?|page|pages|www|content|site|default|error|404|found)$/.test(word))
  const own = found.flatMap(link => { try { const to = new URL(link.href); to.hash = ''; return link.words.trim() && to.hostname.replace(/^www\./, '') === here && to.pathname !== '/' && to.pathname !== gone.pathname ? [{ words: link.words.replace(/\s+/g, ' ').trim().slice(0, 70), href: to.href }] : [] } catch { return [] } })
  const scored = [...new Map(own.map(link => [link.href, link])).values()]
    .map(link => { const has = stems(`${link.words} ${new URL(link.href).pathname}`); return { ...link, score: wanted.filter(word => has.includes(word)).length } })
  const near = scored.filter(link => link.score).sort((a, b) => b.score - a.score).slice(0, 8)
  const shown = near.length ? near : scored.slice(0, 10)
  return shown.length ? ` Do not guess another address. ${near.length ? 'Pages it does have that come close' : 'Pages it does have'}:\n${shown.map(link => `- ${link.words}: ${link.href}`).join('\n')}` : ''
}
/** A page that says, in words and not with an error, that the address is not there. Only what stands at the very top counts. */
export function notThere(url: string, title: string, text: string): boolean {
  const path = (() => { try { return new URL(url).pathname } catch { return '' } })()
  return /(^|[/_-])(404|page-?not-?found|not-?found|error-?404)([/_.-]|$)/i.test(path) || /(^|\W)(error )?404( error| not found| page)?\s*([|\-–:]|$)|page (was )?not found|page (can.?t|cannot|could not) be found|^\s*not found\s*$/i.test(title)
    || /\b(page|content|address)\b.{0,40}\b(no longer exists|(could|can|was)(not| not|.t) be found|cannot be found|not found|does(n.t| not) exist|has (been )?(moved|removed))|(can.?t|cannot|could ?n.t|could not|unable to) find (that|the|this) page|\b404\b.{0,20}(error|not found)|(^|\n)\s*(error )?404\s*(\n|$)/i.test(text.slice(0, 500))
}
/** The links of a page that stay on its own site, with their words. */
function menu(html: string, base: string): { words: string; href: string }[] {
  const here = new URL(base).hostname.replace(/^www\./, '')
  return [...html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').matchAll(LINK)].flatMap(([, about = '', inside = '']) => {
    const words = letters(inside.replace(TAG, ' ')).replace(/\s+/g, ' ').trim().slice(0, 70), [, double, single] = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(about) ?? []
    try {
      const to = new URL(letters(double ?? single ?? 'about:blank'), base)
      to.hash = ''
      return words && /^https?:$/.test(to.protocol) && to.hostname.replace(/^www\./, '') === here && to.pathname !== '/' && !/\.(jpe?g|png|gif|svg|webp|css|js|zip)$/i.test(to.pathname) ? [{ words, href: to.href }] : []
    } catch { return [] }
  })
}
/** The words of a text or an address, without a plural s. */
const stems = (text: string): string[] => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(word => word.length > 4 ? word.replace(/s$/, '') : word))]

async function upTo(body: AsyncIterable<Uint8Array> | null, most: number): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of body ?? []) { parts.push(part); size += part.length; if (size > most) break }
  return Buffer.concat(parts)
}

/** The words of a PDF from one page on, as many pages as fit. The address says where to start: #page=3. */
async function paper(url: string, status: number, body: AsyncIterable<Uint8Array> | null, from: number, most: number, find: string): Promise<Plain> {
  const bytes = await upTo(body, PAPER)
  if (bytes.length > PAPER) throw new Error(`${site(url)} gave a PDF that is too big to read here.`)
  const pdf = await getDocumentProxy(new Uint8Array(bytes)).catch(() => { throw new Error(`${site(url)} gave a PDF that could not be opened.`) })
  const pages = pdf.numPages, parts: string[] = []
  let next = Math.min(Math.max(from, 1), pages)
  // Looking for something, many more pages are gone through than are brought back.
  for (let size = 0; next <= pages && size < (find ? most * 15 : most); next++) {
    const words = lines((await (await pdf.getPage(next)).getTextContent()).items as Piece[])
    parts.push(`[Page ${next} of ${pages}]\n${words}`)
    size += words.length
  }
  await pdf.cleanup()
  const text = parts.join('\n\n')
  if (text.replace(/\[Page \d+ of \d+\]|\s/g, '').length < 8) throw new Error(`${site(url)} gave a PDF with no words in it, only pictures.`)
  const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '').replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ')
  return { url, status, title: name || 'PDF', facts: [],
    text: `${find ? cut(text, most, find) : text.slice(0, most * 2)}${next <= pages ? `\n[The document goes on. To read on from page ${next}, add #page=${next} to its address.]` : ''}` }
}

interface Piece { str?: string; hasEOL?: boolean; width?: number; transform?: number[] }

/** A page of a PDF as lines of text. Columns of a table have no space between them in the file, only a gap on the paper. */
function lines(pieces: Piece[]): string {
  let text = '', end = Number.NaN
  for (const { str, hasEOL, width = 0, transform } of pieces) {
    if (str === undefined) continue
    const x = transform?.[4] ?? Number.NaN, gap = x - end
    if (gap > 1 && !/\s$/.test(text) && !/^\s/.test(str)) text += gap > 12 ? ' | ' : ' '
    text += hasEOL ? `${str}\n` : str
    end = hasEOL ? Number.NaN : x + width
  }
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** The words of a page, with its links, and what it says it sells. */
export function pageInWords(html: string, base: string): { title: string; text: string; facts: string[] } {
  const facts = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap(([, json = '']) => { try { return forSale(JSON.parse(json)) } catch { return [] } })
  const bare = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, ' ')
  const [, main = ''] = /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(bare) ?? []
  const whole = inWords(bare.replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, '\n'), base), middle = main && inWords(main, base)
  return { title: letters(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim(), text: middle.length >= THIN ? middle : whole, facts: [...new Set(facts)].slice(0, 12) }
}

function inWords(html: string, base: string): string {
  const linked = html.replace(LINK, (_all, about: string, inside: string) => {
    const words = inside.replace(TAG, ' ').replace(/\s+/g, ' ').trim(), [, double, single] = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(about) ?? []
    try {
      const to = new URL(letters(double ?? single ?? 'about:blank'), base)
      return words && /^https?:$/.test(to.protocol) && to.href.length < 200 ? ` [${words}](${to.href}) ` : ` ${words} `
    } catch { return ` ${words} ` }
  })
  return letters(linked.replace(BREAK, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(TAG, ' '))
    .split('\n').map(line => line.replace(/\s+/g, ' ').replace(/^(\s*\|\s*)+|(\s*\|\s*)+$/g, '').trim()).filter(Boolean).filter((line, index, all) => line !== all[index - 1]).join('\n')
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: '...', bull: '-', middot: '-', copy: '©', reg: '®', trade: '™', eacute: 'é', euro: '€', pound: '£' }
function letters(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, code: string) => {
    if (!code.startsWith('#')) return NAMED[code.toLowerCase()] ?? all
    const number = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1))
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : ''
  })
}

/** Shops describe what they sell for search engines, in a fixed form. */
function forSale(thing: unknown): string[] {
  if (Array.isArray(thing)) return thing.flatMap(forSale)
  if (!thing || typeof thing !== 'object') return []
  const { '@graph': more, '@type': kind, name, offers, itemListElement, item } = thing as Record<string, unknown>
  const inside = [more, itemListElement, item].flatMap(each => each ? forSale(each) : [])
  if (![kind].flat().some(each => /^(Product|ProductGroup|MenuItem)$/.test(String(each))) || typeof name !== 'string') return inside
  const offer = [offers].flat()[0] as Record<string, unknown> | undefined, price = offer?.price ?? offer?.lowPrice
  if (price === undefined) return inside
  const sold = /OutOfStock|SoldOut|Discontinued/.test(String(offer!.availability ?? ''))
  return [`${letters(name).slice(0, 150)}, ${String(offer!.priceCurrency ?? '')} ${String(price)}${sold ? ', SOLD OUT' : ''}`.replace(/\s+/g, ' '), ...inside]
}
