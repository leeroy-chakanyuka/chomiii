// Messages a friend on WhatsApp the way you would at a desk: WhatsApp Web, in the
// bot's own browser, opened on that person's number with the words filled in.
import type { Browsers, Tab } from './browser.ts'
import type { Env } from './config.ts'

export class WhatsAppNotLinked extends Error {
  constructor() {
    super('WhatsApp Web is not signed in yet. Use hand_over so the owner can link it on the screen: on their phone, WhatsApp, Settings, Linked devices, Link a device.')
  }
}

const SEND = ['button[aria-label="Send"]', '[role="button"][aria-label="Send"]', 'button:has([data-icon="send"])', '[data-icon^="wds-ic-send"]']
const SIGNED_OUT = ['canvas[aria-label*="scan" i]', 'canvas[aria-label*="QR" i]', '[data-ref] canvas', 'text=/link with phone number/i', 'text=/log in with phone number/i']
const NOT_A_NUMBER = 'text=/phone number shared via url is invalid|isn.t on whatsapp/i'

export function chatLink(base: string, phone: string, text = ''): string {
  // WhatsApp wants the number with its country code and nothing else: no plus, spaces or leading zeroes.
  const digits = phone.replace(/\D/g, '')
  if (!/^[1-9]\d{6,14}$/.test(digits)) throw new Error('That phone number needs its country code, like +27 82 000 0000.')
  return `${base}/send?phone=${digits}${text ? `&text=${encodeURIComponent(text)}` : ''}`
}

export async function sendWhatsApp(browsers: Browsers, env: Env, tab: Tab, phone: string, text: string): Promise<void> {
  const page = await browsers.page(tab)
  await page.goto(chatLink(env.whatsappWeb, phone, text), { waitUntil: 'domcontentloaded', timeout: 60_000 })
  const send = page.locator(SEND.join(', ')).first()
  const out = SIGNED_OUT.map(item => page.locator(item).first())
  const invalid = page.locator(NOT_A_NUMBER).first()
  const elsewhere = page.getByRole('button', { name: /^use here$/i }).first()
  const deadline = Date.now() + 60_000
  for (;;) {
    if (await send.isVisible().catch(() => false)) break
    if (await elsewhere.isVisible().catch(() => false)) await elsewhere.click().catch(() => {})
    if (await invalid.isVisible().catch(() => false)) throw new Error('That number is not on WhatsApp. Ask the owner for the right one.')
    for (const sign of out) if (await sign.isVisible().catch(() => false)) throw new WhatsAppNotLinked()
    if (Date.now() > deadline) throw new Error('WhatsApp Web did not get ready in time. Look at the page with browser_read and finish it there, or use hand_over.')
    await page.waitForTimeout(100)
  }
  const words = text.split('\n').find(line => line.trim())?.trim().slice(0, 80) ?? ''
  const ticked = page.locator('.message-out', { hasText: words }).locator('[data-icon^="msg-check"], [data-icon^="msg-dblcheck"]')
  const before = await ticked.count()
  await send.click({ timeout: 10_000 })
  // The send button goes away once the message has left the box.
  await send.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {
    throw new Error('I pressed send but could not see it leave. Look at the page before trying again, so it is not sent twice.')
  })
  // A tick beside the message means WhatsApp has it. A clock means it is still waiting.
  for (let look = 0; look < 20; look++) {
    if (await ticked.count() > before) return
    await page.waitForTimeout(50)
  }
  await page.locator('[data-icon="msg-time"]').last().waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => {
    throw new Error('The message is still waiting to leave. Check the page before trying again, so it is not sent twice.')
  })
}
