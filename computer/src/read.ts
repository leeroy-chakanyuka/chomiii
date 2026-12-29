// Reads a page the way a link preview does: one request, no browser. Most pages say
// what they have to say in their own text, and that takes a fraction of a second.
// The few that build themselves with a script come back as null, for the browser.
import { fetch } from './net.ts'
import { blockedHost, site } from './policy.ts'

export interface Plain { url: string; status: number; title: string; text: string; facts: string[] }

const LARGEST = 3_000_000, HOPS = 5
/** What stands between < and >. A quoted value may hold a > of its own. */
const REST = `(?:"[^"]*"|'[^']*'|[^'">])*`
const TAG = new RegExp(`</?[a-z!]${REST}>`, 'gi'), LINK = new RegExp(`<a\\b(${REST})>([\\s\\S]*?)</a>`, 'gi')
const BREAK = new RegExp(`<(br|hr|/?(p|div|li|ul|ol|tr|table|section|article|h[1-6]|dt|dd|option))\\b${REST}>`, 'gi')
/** Less than this is a page that still has to be put together, or one that only says hello. */
const THIN = 500

export async function readPlain(address: string, { signal, privateNetwork, most = 9_000 }: { signal: AbortSignal; privateNetwork: boolean; most?: number }): Promise<Plain | null> {
  let url = address
  for (let hop = 0; hop <= HOPS; hop++) {
    const wrong = privateNetwork ? null : await blockedHost(url)
    if (wrong) throw new Error(wrong)
    const reply = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; chomiii; a personal assistant)', accept: 'text/html,application/xhtml+xml', 'accept-language': 'en' } })
    const next = reply.status >= 300 && reply.status < 400 ? reply.headers.get('location') : null
    if (next) { await reply.body?.cancel(); url = new URL(next, url).href; continue }
    if (reply.status === 404 || reply.status === 410) { await reply.body?.cancel(); throw new Error(`${site(url)} has no such page.`) }
    if (!reply.ok || !/html/.test(reply.headers.get('content-type') ?? '')) { await reply.body?.cancel(); return null }
    const { title, text, facts } = pageInWords(await upTo(reply.body, LARGEST), url)
    if (text.length < THIN && !facts.length) return null
    return { url, status: reply.status, title, facts, text: text.length > most ? `${text.slice(0, most)}\n[The page goes on.]` : text }
  }
  throw new Error(`${site(address)} keeps sending us on to another page.`)
}

async function upTo(body: AsyncIterable<Uint8Array> | null, most: number): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of body ?? []) { parts.push(part); size += part.length; if (size > most) break }
  return new TextDecoder().decode(Buffer.concat(parts))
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
