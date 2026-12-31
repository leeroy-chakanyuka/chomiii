// What a bot may do alone, what it must ask about, and what it may never do.
// Pure functions: every rule here has a test in test/policy.test.ts.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/** Buttons that spend money. These always go through `pay`, which checks the total on the page. */
const MONEY = /\b(place (your |my )?order|order now|buy (it )?now|pay|complete (your |my )?(purchase|order|payment|booking)|(confirm|submit|authori[sz]e)( your| my| and)? (order|purchase|payment|pay|booking)|subscribe|start (free )?trial|donate|transfer|send money|top[ -]?up|checkout and pay|slide to (pay|order))\b/i
/** Buttons other people will notice, or that cannot be undone. */
const COMMIT = /\b(send|post|publish|share|reply|comment|tweet|delete|remove|discard|cancel|submit|book|reserve|confirm|accept|decline|apply|sign up|register|invite|follow|unfollow|like|report|block|deactivate|close account|save changes|place|request)\b/i

const ONWARD = /^\s*(proceed|continue|next|go)\b[ :]*(on )?(to )?(the |your |secure |my )*(check ?out|till|basket|cart|delivery|shipping|address|payment|review)\b/i
/** Settles where an order goes, before there is an order. */
const WHERE = /^\s*(confirm|submit|apply)\b[ :]*(this |my |your |the |new |delivery |collection )*(address|delivery|location|store|suburb|area|branch|collection)\s*$/i

export type Press = 'money' | 'commit' | 'plain'

/**
 * Sorts a button by what pressing it does. A vague label such as "Confirm" or
 * "Continue" counts as money when the page is showing a total to pay.
 */
export function classify(label: string, page = ''): Press {
  if (/\b(remove|delete|cancel|clear)\b/i.test(label) && !/\border\b/i.test(label)) return 'commit'
  if (MONEY.test(label)) return 'money'
  // "Proceed to checkout" says itself that there is another page before anything is paid.
  if (ONWARD.test(label)) return 'plain'
  if (/^\s*(confirm|continue|done|next|yes|ok|proceed|finish|submit)\b/i.test(label)
    && /\b(card|payment method|pay with|cvv|wallet|cash)\b/i.test(page) && totals(page).length > 0) return 'money'
  if (WHERE.test(label)) return 'plain'
  return COMMIT.test(label) ? 'commit' : 'plain'
}

/** Says in so many words that this buys. "Continue" may turn out to be only a step. */
export const buys = (label: string): boolean => MONEY.test(label)

export interface Money { amount: number; currency: string }

const SYMBOLS: Record<string, string> = {
  R: 'ZAR', ZAR: 'ZAR', $: 'USD', US$: 'USD', USD: 'USD', '€': 'EUR', EUR: 'EUR', '£': 'GBP', GBP: 'GBP',
  '₹': 'INR', INR: 'INR', A$: 'AUD', AUD: 'AUD', C$: 'CAD', CAD: 'CAD', KSh: 'KES', KES: 'KES', '₦': 'NGN', NGN: 'NGN',
  AED: 'AED', '¥': 'JPY', JPY: 'JPY', CHF: 'CHF', NZ$: 'NZD', NZD: 'NZD',
}
const SIGN = Object.keys(SYMBOLS).sort((a, b) => b.length - a.length)
  .map(sign => sign.replace(/[$]/g, '\\$&')).join('|')
const NUMBER = String.raw`\d{1,3}(?:[ ,.\u00a0]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`
const AMOUNT = new RegExp(String.raw`(?<![A-Za-z])(${SIGN})\s?(${NUMBER})(?!\d|[.,]\d)|(?<![\d.,])(${NUMBER})\s?(${SIGN})(?![A-Za-z])`, 'g')

export function amounts(text: string): Money[] {
  return [...text.matchAll(AMOUNT)].map(match => ({
    amount: number(match[2] ?? match[3] ?? ''), currency: SYMBOLS[match[1] ?? match[4] ?? ''] ?? '',
  })).filter(money => Number.isFinite(money.amount))
}

function number(text: string): number {
  const flat = text.replace(/[ \u00a0]/g, '')
  const decimal = /[.,]\d{1,2}$/.exec(flat)
  const whole = (decimal ? flat.slice(0, decimal.index) : flat).replace(/[.,]/g, '')
  return Number(decimal ? `${whole}.${decimal[0].slice(1)}` : whole)
}

/** Money on lines that say "total" (or the line right after), leaving out subtotals. */
export function totals(page: string): Money[] {
  const lines = page.split('\n')
  return lines.flatMap((line, index) => {
    if (!/\b(total|amount due|to pay|you pay)\b/i.test(line) || /sub-?\s?total|total sav/i.test(line)) return []
    const here = amounts(line)
    if (here.length) return here
    const next = lines.slice(index + 1, index + 4).find(candidate => amounts(candidate).length)
    return next && !/sub-?\s?total/i.test(next) ? amounts(next).slice(0, 1) : []
  })
}

/**
 * The price a bot says it is paying must be the price on the page. Returns the
 * reason it is not, or null when it checks out.
 */
export function wrongTotal(claim: Money, page: string): string | null {
  const shown = totals(page).filter(money => money.currency === claim.currency)
  if (shown.length) {
    const most = Math.max(...shown.map(money => money.amount))
    return Math.abs(most - claim.amount) < 0.005 ? null
      : `The page shows a total of ${claim.currency} ${most.toFixed(2)}, not ${claim.amount.toFixed(2)}.`
  }
  return amounts(page).some(money => money.currency === claim.currency && Math.abs(money.amount - claim.amount) < 0.005)
    ? null : 'That total is not on the page. Open the page that shows the final total, then try again.'
}

export function parseMoney(total: unknown, currency: unknown): Money | null {
  const code = SYMBOLS[String(currency ?? '').trim()] ?? String(currency ?? '').trim().toUpperCase()
  const amount = typeof total === 'number' ? total : number(String(total ?? '').replace(/[^\d.,]/g, ''))
  return /^[A-Z]{3}$/.test(code) && Number.isFinite(amount) && amount > 0 ? { amount, currency: code } : null
}

// ---- where the browser may go ------------------------------------------------

const PRIVATE_NAME = /(^|\.)(localhost|local|internal|lan|home|corp|home\.arpa)$/i

export function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const flat = ip.toLowerCase()
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(flat)
    if (mapped?.[1]) return privateAddress(mapped[1])
    return flat === '::1' || flat === '::' || /^f[cd]/.test(flat) || /^fe[89ab]/.test(flat) || flat.startsWith('::ffff:')
  }
  const [a = 0, b = 0] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224
}

/** Keeps a page from steering a bot at your router, your NAS or chomiii itself. */
export function blockedUrl(raw: string): string | null {
  let url: URL
  try { url = new URL(raw) } catch { return 'That is not a web address.' }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Only web pages can be opened.'
  if (url.username || url.password) return 'Web addresses with a password inside are not allowed.'
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (!host.includes('.') && !isIP(host)) return 'That address is on a private network.'
  if (PRIVATE_NAME.test(host) || (isIP(host) && privateAddress(host))) return 'That address is on a private network.'
  return null
}

export async function blockedHost(raw: string): Promise<string | null> {
  const wrong = blockedUrl(raw)
  if (wrong) return wrong
  const host = new URL(raw).hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return null
  try {
    const found = await lookup(host, { all: true })
    return found.some(item => privateAddress(item.address)) ? 'That address is on a private network.' : null
  } catch {
    return null // Behind a proxy names may not resolve here; the browser reports a real failure.
  }
}

/** "ubereats.com" for "www.ubereats.com", so one yes covers one shop. */
export function site(raw: string): string {
  try { return new URL(raw).hostname.replace(/^(www|m)\./, '') } catch { return '' }
}

/** Same site, or a page of it such as checkout.shop.com for shop.com. */
export function sameSite(host: string, agreed: string): boolean {
  const clean = agreed.toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/^(www|m)\./, '')
  return clean.includes('.') && (host === clean || host.endsWith(`.${clean}`))
}

/** Wraps anything a stranger could have written, so the model can tell it from its owner. */
export function outside(source: string, text: string): string {
  const safe = text.replace(/<\/?outside\b[^>]*>/gi, '')
  return `<outside source="${source.replace(/["<>\n]/g, '')}">\n${safe}\n</outside>`
}
