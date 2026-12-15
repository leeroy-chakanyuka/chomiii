// Searching the web. DeepSeek sells a search next to its models, on the same key,
// and answers in a second. Everybody else gets an ordinary search engine, read in
// the browser: free, but some of them turn programs away, so two are asked at once.
import type { Browsers, Tab } from './browser.ts'
import type { Env } from './config.ts'
import type { Model } from './model.ts'
import { within } from './time.ts'

export interface Hit { title: string; address: string; about: string }

export async function search(words: string, { browsers, mind, env, tab, signal }: { browsers: Pick<Browsers, 'hits'>; mind: Pick<Model, 'search'>; env: Env; tab: Tab; signal: AbortSignal }): Promise<Hit[]> {
  const quick = await within(mind.search(words, signal), 8_000, signal).catch(() => null)
  if (quick?.length) return quick
  signal.throwIfAborted()
  try {
    return await Promise.any(env.searchEngines.map(async (engine, index) => {
      const found = await browsers.hits({ chat: tab.chat, run: `${tab.run}/engine${index}` }, engine.replace('{words}', encodeURIComponent(words)))
      if (!found.length) throw new Error('nothing')
      return found
    }))
  } catch {
    if (quick) return []
    throw new Error('No search engine answered. Use shop_find for shops, or open a site you know.')
  }
}

/** The results on a search engine's page. This runs inside the page, so it stands alone. */
export function readHits(): Hit[] {
  const flat = (text: string) => text.replace(/\s+/g, ' ').trim(), found = new Map<string, Hit>()
  for (const link of document.querySelectorAll<HTMLAnchorElement>('h2 a[href], h3 a[href], a[href]:has(h2), a[href]:has(h3)')) {
    let url: URL
    try {
      url = new URL(link.href)
      // Both engines wrap the real address in one of their own.
      const inside = url.searchParams.get('uddg') ?? (url.pathname.startsWith('/ck/') && url.searchParams.get('u')?.startsWith('a1') ? atob(url.searchParams.get('u')!.slice(2).replaceAll('-', '+').replaceAll('_', '/')) : null)
      if (inside) url = new URL(inside)
    } catch { continue }
    if (!/^https?:$/.test(url.protocol) || url.hostname === location.hostname || /(^|\.)(duckduckgo|bing|microsoft)\.com$/.test(url.hostname) || found.has(url.href)) continue
    const box = link.closest('li, article, .result') as HTMLElement | null
    // Bing hides words it has not drawn yet, and innerText leaves out what is hidden.
    const title = flat(link.innerText || link.textContent || '')
    if (!title) continue
    found.set(url.href, { title, address: url.href, about: flat(box?.innerText || box?.textContent || '').replace(title, '').trim().slice(0, 400) })
    if (found.size >= 8) break
  }
  return [...found.values()]
}
