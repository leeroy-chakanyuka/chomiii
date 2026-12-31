// A pretend world: a calendar, a mailbox, a food shop, a chat app and a scripted
// model. Tests use it, and so does `npm run demo`. Nothing here reaches anybody.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { toUtc } from '../src/time.ts'
import type { Event } from '../src/google.ts'
import type { Message, ToolCall } from '../src/model.ts'

/** What a pretend model does next. `silence` is a model that never answers. */
export type Think = (messages: Message[], tools: string[]) => { say?: string; do?: [string, object][] } | 'silence'

export interface Letter { id: string; from: string; to?: string; subject: string; body: string; date?: string }
/** One more website in the pretend world. Returns the page, or an address to go on to. */
export type Page = string | { goTo: string } | { file: Uint8Array; type: string } | { missing: string }
export type Site = (path: string, method: string, form: URLSearchParams) => Page | Promise<Page>

export interface World {
  url: string; shop: string; chat: string
  events: Event[]; mail: string[]; chats: { phone: string; text: string }[]; orders: number; asked: Message[][]
  chatLinked: boolean; think: Think
  /** Milliseconds between the pretend model's words. */
  pace: number
  mailbox: Letter[]
  /** Other websites, by the first part of their address. */
  sites: Record<string, Site>
  /** Things that are broken right now. */
  down: Set<'calendar' | 'mail' | 'whatsapp'>
  /** Puts the calendar back and empties the outbox. */
  reset(): void
  close(): Promise<void>
}

export async function startWorld(zone: string, port = 0, now = new Date()): Promise<World> {
  const day = (offset: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' }).format(now.getTime() + offset * 86_400_000)
  const event = (id: string, title: string, start: string, end: string, who: [string, string][] = [], mine = true): Event => ({ id, summary: title, status: 'confirmed',
    start: { dateTime: toUtc(`${day(0)}T${start}:00`, zone), timeZone: zone }, end: { dateTime: toUtc(`${day(0)}T${end}:00`, zone), timeZone: zone },
    organizer: mine ? { email: 'you@example.com', self: true } : { email: who[0]![1] },
    ...(who.length ? { attendees: [{ email: 'you@example.com', self: true }, ...who.map(([displayName, email]) => ({ displayName, email }))] } : {}) })

  const today = (): Event[] => [event('focus1', 'Focus time', '09:00', '10:00'), event('priya1', 'Catch-up with Priya', '11:00', '11:30', [['Priya', 'priya@example.com']]),
      event('doctor1', 'Board review', '14:00', '15:00', [['Mandla', 'mandla@example.com']], false), event('sam1', 'Coffee with Sam', '16:00', '17:00')]
  const letters = (): Letter[] => [{ id: 'm1', from: 'Priya <priya@example.com>', subject: 'Today', body: 'See you at 11?' }]
  const world: World = { mailbox: letters(), sites: {}, down: new Set(), url: '', shop: '', chat: '', mail: [], chats: [], orders: 0, asked: [], chatLinked: true, think: sickDay, pace: 0, events: today(),
    reset: () => { Object.assign(world, { events: today(), mailbox: letters(), mail: [], chats: [], orders: 0, asked: [] }) },
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve()) }) }

  const server = createServer((request, response) => {
    void serve(world, zone, request, response).catch(error => response.writeHead(500).end(String(error)))
  })
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve))
  const at = (server.address() as { port: number }).port
  world.url = `http://127.0.0.1:${at}`
  // Browsers send every *.localhost name to this computer.
  world.shop = `http://pretend-eats.localhost:${at}`
  world.chat = `http://pretend-chat.localhost:${at}`
  return world
}

async function serve(world: World, zone: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', `http://${request.headers.host}`)
  let raw = ''
  for await (const chunk of request) raw += chunk
  const json = (body: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body))
  const html = (body: string) => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><meta charset=utf-8><title>Pretend</title><style>body{font:17px system-ui;max-width:640px;margin:40px auto;padding:0 20px;color:#202b2b}button,.button{font:inherit;background:#176859;color:#fff;border:0;border-radius:10px;padding:12px 18px;display:inline-block;text-decoration:none;cursor:pointer}small{color:#667}li{margin:8px 0}#box{border:1px solid #ccd;border-radius:10px;padding:12px;min-height:60px;margin:16px 0}</style>${body}`)

  const extra = world.sites[url.hostname.split('.')[0]!]
  if (extra) {
    const page = await extra(url.pathname + url.search, request.method ?? 'GET', new URLSearchParams(raw))
    if (typeof page !== 'string' && 'file' in page) return void response.writeHead(200, { 'content-type': page.type }).end(page.file)
    if (typeof page !== 'string' && 'missing' in page) return void response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end(page.missing)
    return void (typeof page === 'string' ? html(page) : response.writeHead(303, { location: page.goTo }).end())
  }
  if (world.down.has('whatsapp') && url.hostname.startsWith('pretend-chat')) return void response.writeHead(503).end()
  if (url.pathname.includes('/calendars/') && world.down.has('calendar')) return void json({ error: { message: 'Backend Error' } }, 503)
  if (url.pathname.includes('/messages') && world.down.has('mail')) return void json({ error: { message: 'Backend Error' } }, 503)
  if (url.hostname.startsWith('pretend-eats')) return shop(world, url, request.method ?? 'GET', html, response)
  if (url.hostname.startsWith('pretend-chat')) return chat(world, url, raw, html, json)
  if (url.pathname === '/v1/models') return void json({ data: [{ id: 'pretend-model' }] })
  if (url.pathname === '/v1/chat/completions') {
    const body = JSON.parse(raw) as { stream?: boolean; messages: Message[]; tools?: { function: { name: string } }[] }
    world.asked.push(body.messages)
    const next = world.think(body.messages, (body.tools ?? []).map(tool => tool.function.name))
    if (next === 'silence') return
    const calls: ToolCall[] = (next.do ?? []).map(([name, args], index) => ({ id: `call_${index}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }))
    if (!body.stream) return void json({ choices: [{ message: { role: 'assistant', content: next.say ?? null, ...(calls.length ? { tool_calls: calls } : {}) } }] })
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const piece = (delta: object) => response.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`)
    for (const word of next.say?.match(/\S+\s*/g) ?? []) { piece({ content: word }); if (world.pace) await new Promise(resolve => setTimeout(resolve, world.pace)) }
    calls.forEach((call, index) => { piece({ tool_calls: [{ index, id: call.id, type: 'function', function: { name: call.function.name, arguments: '' } }] }); piece({ tool_calls: [{ index, function: { arguments: call.function.arguments } }] }) })
    return void response.end('data: [DONE]\n\n')
  }
  if (url.pathname === '/token') return void json({ access_token: 'pretend', expires_in: 3600, refresh_token: 'pretend' })
  if (url.pathname.endsWith('/profile')) return void json({ emailAddress: 'you@example.com' })
  if (url.pathname.endsWith('/messages/send')) {
    world.mail.push(Buffer.from((JSON.parse(raw) as { raw: string }).raw, 'base64url').toString())
    return void json({ id: `sent${world.mail.length}` })
  }
  if (url.pathname.endsWith('/messages')) return void json({ messages: found(world.mailbox, url.searchParams.get('q') ?? '').map(({ id }) => ({ id })) })
  const letter = world.mailbox.find(item => item.id === /\/messages\/([^/]+)$/.exec(url.pathname)?.[1])
  if (letter) return void json({ id: letter.id, threadId: `t-${letter.id}`, snippet: letter.body.replace(/\s+/g, ' ').slice(0, 120), payload: { mimeType: 'text/plain',
    headers: [['From', letter.from], ['To', letter.to ?? 'you@example.com'], ['Subject', letter.subject], ['Date', letter.date ?? ''], ['Message-ID', `<${letter.id}@example.com>`]].map(([name, value]) => ({ name, value })),
    body: { data: Buffer.from(letter.body).toString('base64url') } } })

  const path = /\/calendars\/primary\/events(?:\/([^/]+))?$/.exec(url.pathname)
  if (!path) return void response.writeHead(404).end()
  const event = world.events.find(item => item.id === path[1])
  const local = (change: Partial<Event>) => {
    for (const side of ['start', 'end'] as const) if (change[side]?.dateTime) change[side] = { dateTime: toUtc(change[side]!.dateTime!, zone), timeZone: zone }
    return change
  }
  if (!path[1] && request.method === 'GET') {
    const from = Date.parse(url.searchParams.get('timeMin')!), to = Date.parse(url.searchParams.get('timeMax')!)
    return void json({ items: world.events.filter(item => Date.parse(item.start.dateTime!) < to && Date.parse(item.end.dateTime!) > from) })
  }
  if (!path[1]) {
    const made = { id: `new${world.events.length}`, organizer: { self: true }, ...local(JSON.parse(raw) as Partial<Event>) } as Event
    world.events.push(made)
    return void json(made)
  }
  if (!event) return void json({ error: { message: 'Not Found' } }, 404)
  if (request.method === 'DELETE') { world.events = world.events.filter(item => item !== event); return void response.writeHead(204).end() }
  if (request.method === 'PATCH') {
    Object.assign(event, local(JSON.parse(raw) as Partial<Event>))
  }
  json(event)
}

/** Enough of Gmail's search for a pretend mailbox: from:, to:, subject: and plain words, with OR. */
function found(mailbox: Letter[], query: string): Letter[] {
  const hit = (letter: Letter, term: string): boolean => {
    const [, key, value] = /^(-?\w+):(.*)$/.exec(term) ?? []
    const has = (text: string | undefined, part: string) => (text ?? '').toLowerCase().includes(part.toLowerCase())
    const word = (value ?? term).replace(/["()]/g, '')
    if (key === 'from') return has(letter.from, word)
    if (key === 'to') return has(letter.to ?? 'you@example.com', word)
    if (key === 'subject') return has(letter.subject, word)
    return key ? true : !word || has(`${letter.from} ${letter.subject} ${letter.body}`, word)
  }
  const sides = query.split(/\s+OR\s+|[{}]/).map(side => side.match(/\w+:"[^"]*"|"[^"]*"|\w+:\([^)]*\)|\S+/g) ?? [])
  return mailbox.filter(letter => sides.some(side => side.length > 0 && side.every(term => hit(letter, term))) || !query.trim())
}

// The made-up shop should look like a shop, because the owner is shown pictures of it.
const LOOK = `<style>body{max-width:none;margin:0;padding:0;background:#f6f3ee}header{background:#c2410c;color:#fff;font-weight:700;font-size:22px;padding:18px max(24px,calc(50% - 360px))}header small{color:#ffd9c7;font-weight:400;font-size:14px;margin-left:12px}
main{max-width:720px;margin:0 auto;padding:28px 24px 60px}h1{font-size:30px;margin:0 0 20px}section{background:#fff;border:1px solid #e7e0d6;border-radius:14px;padding:20px 22px;margin:0 0 14px;display:flex;gap:18px;align-items:center}section>div{flex:1}
p{margin:4px 0}.quiet{color:#6b665f;font-size:15px}.sums{display:block}.total{font-weight:700;font-size:20px;border-top:1px solid #e7e0d6;margin-top:10px;padding-top:10px}button,.button{background:#c2410c;font-weight:600;white-space:nowrap}
.done{display:block;text-align:center;padding:44px 22px}.done i{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#1f7a4d;color:#fff;font:700 32px system-ui}.done h1{margin:16px 0 6px}</style>`
const DISH = `<svg aria-hidden=true width=92 height=92 viewBox="0 0 92 92"><circle cx=46 cy=46 r=44 fill="#f1e7da"/><circle cx=46 cy=46 r=33 fill="#fff"/><circle cx=46 cy=46 r=26 fill="#d9732b"/><circle cx=37 cy=41 r=7 fill="#f0a35e"/><circle cx=54 cy=50 r=8 fill="#f0a35e"/><circle cx=50 cy=35 r=5 fill="#f0a35e"/><path d="M34 56q4-6 8 0M52 38q3-4 6 0" stroke="#2f7d4f" stroke-width=3 fill=none stroke-linecap=round/></svg>`

function shop(world: World, url: URL, method: string, html: (body: string) => unknown, response: ServerResponse): void {
  if (url.pathname === '/order' && method === 'POST') { world.orders++; response.writeHead(303, { location: '/done' }).end(); return }
  const page = (body: string) => html(`${LOOK}<header>Pretend Eats <small>Made-up shop. Nothing is bought.</small></header><main>${body}</main>`)
  if (url.pathname === '/done') page('<section class=done><i aria-hidden=true>✓</i><h1>Order placed</h1><p>Arriving in 35 minutes.</p><p class=quiet>Order 4471, to Home. Pretend shop: nothing was bought.</p></section>')
  else if (url.pathname === '/checkout') page(`<h1>Checkout</h1><section>${DISH}<div><p>1 x Butter chicken with garlic naan</p><p class=quiet>Mild, with basmati rice</p></div></section>
    <section class=sums><p>Subtotal R164.00</p><p>Delivery R25.00</p><p class=total>Total R189.00</p></section>
    <section><div><p>Delivery to Home, 35 minutes</p><p>Payment method: card ending 0000</p></div><form method=post action=/order><button>Place order</button></form></section>`)
  else page(`<h1>Order again</h1><section>${DISH}<div><p>Butter chicken with garlic naan, R164.00</p><p class=quiet>Your usual. Last ordered three weeks ago.</p></div><a class=button href="/checkout">Reorder the usual</a></section>`)
}

function chat(world: World, url: URL, raw: string, html: (body: string) => unknown, json: (body: unknown) => unknown): void {
  if (url.pathname === '/sent') { world.chats.push(JSON.parse(raw) as { phone: string; text: string }); json({}); return }
  if (!world.chatLinked) { html('<h1>Pretend Chat</h1><canvas aria-label="Scan this QR code to link a device!" width=200 height=200 style="background:#ddd"></canvas>'); return }
  const text = (url.searchParams.get('text') ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  html(`<h1>Pretend Chat</h1><small>Nothing leaves this computer.</small><div id=box contenteditable>${text}</div><button id=send aria-label="Send">➤</button><ul id=list></ul><script>
    send.onclick = async () => { const text = box.innerText; await fetch('/sent', { method: 'POST', body: JSON.stringify({ phone: new URLSearchParams(location.search).get('phone'), text }) });
      const item = document.createElement('li'); item.className = 'message-out'; item.textContent = text + ' '; const tick = document.createElement('span'); tick.dataset.icon = 'msg-check'; tick.textContent = '✓'; item.append(tick); list.append(item); box.textContent = ''; send.remove() }</script>`)
}

// ---- the scripted model ---------------------------------------------------------

/** Plays the owner's teammate on a sick day, reading real tool results as it goes. */
export function sickDay(messages: Message[]): ReturnType<Think> {
  const system = `${messages[0]!.content}\n${messages[1]?.content ?? ''}`
  const calls = messages.flatMap(message => message.tool_calls ?? []).map(call => call.function.name)
  const results = messages.filter(message => message.role === 'tool').map(message => message.content ?? '')
  // A picture shown to the owner says nothing about the page, so the page is in the result before it.
  const last = (calls.at(-1) === 'show_page' ? results.at(-2) : results.at(-1)) ?? ''
  const ref = (label: string) => new RegExp(`(?:button|link) "${label}" \\[ref=(\\w+)\\]`).exec(last)?.[1] ?? 'e0'
  const today = /\((\d{4}-\d\d-\d\d)T/.exec(system)![1]!
  const later = (days: number) => new Date(Date.parse(`${today}T12:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
  const shop = /pretend-eats\.localhost:\d+/.exec(system)?.[0] ?? process.env.CHOMIII_DEMO_SHOP ?? ''

  if (!/bad|sick|ill|rough|clear my day/i.test((messages[1]?.content ?? '').split('The owner says:').at(-1)!)) {
    return { say: 'This is the pretend demo, so I only know one trick. Tell me you are feeling bad today and ask me to move your day around.' }
  }
  if (!/^- Sam\b/m.test(system) && !calls.includes('save_person')) return { do: [
    ['save_person', { name: 'Sam', relation: 'friend', phone: '+27820000001', flexible: true }],
    ['save_person', { name: 'Priya', relation: 'colleague', email: 'priya@example.com', flexible: true }],
    ['remember', { fact: 'When I feel ill, my usual is butter chicken with garlic naan from Pretend Eats.' }]] }
  if (!calls.includes('calendar_list')) return { do: [['calendar_list', { from: `${today}T00:00`, to: `${later(3)}T00:00` }]] }
  if (!calls.includes('ask_to_buy')) {
    const id = (title: string) => new RegExp(`\\[(\\w+)\\] [^\\n]*${title}`).exec(results.join('\n'))?.[1] ?? ''
    return { do: [
      ['calendar_move', { event_id: id('Catch-up with Priya'), title: 'Catch-up with Priya', start: `${later(1)}T11:00`, end: `${later(1)}T11:30` }],
      ['email_send', { to: 'Priya', subject: 'Moving our catch-up to tomorrow', body: 'Hi Priya,\n\nI am not feeling well today, so I have moved our catch-up to 11:00 tomorrow. Shout if that does not work.\n\nThanks!' }],
      ['calendar_cancel', { event_id: id('Coffee with Sam'), title: 'Coffee with Sam' }],
      ['whatsapp_send', { to: 'Sam', message: 'Hey Sam, not feeling great today. Can we do coffee another day this week? Sorry!' }],
      ['ask_to_buy', { question: 'Want the usual? Butter chicken with garlic naan from Pretend Eats.', site: `http://${shop}`, max_total: 250, currency: 'ZAR' }]] }
  }
  // The order is made ready while the owner thinks. Only the last button waits for the yes.
  if (!calls.includes('browser_open') && (/Open a page first/.test(last) || (last === results[calls.indexOf('ask_to_buy')] && ref('Reorder the usual') === 'e0'))) return { do: [['browser_open', { url: `http://${shop}` }]] }
  if (ref('Reorder the usual') !== 'e0') return { do: [['browser_click', { ref: ref('Reorder the usual'), what: 'Reorder the usual' }]] }
  const shown = calls.filter(name => name === 'show_page').length
  if (!calls.includes('pay') && ref('Place order') !== 'e0') return { do: [shown ? ['pay', { ref: ref('Place order'), what: 'butter chicken with garlic naan', total: 189, currency: 'ZAR' }]
    : ['show_page', { caption: 'the order before paying, R189.00 in all' }]] }
  if (calls.includes('pay') && !/^(Not done|That did not work)/.test(results[calls.indexOf('pay')] ?? '') && shown < 2) return { do: [['show_page', { caption: 'the order went through' }]] }
  const ok = (name: string) => { const at = calls.indexOf(name); return at >= 0 && !/^(Not done|That did not work)/.test(results[at] ?? '') }
  const did = [ok('calendar_move') && 'I moved Priya to 11:00 tomorrow', ok('email_send') && 'emailed Priya', ok('calendar_cancel') && 'cancelled coffee with Sam',
    ok('whatsapp_send') && 'told Sam on WhatsApp', ok('pay') && 'ordered your usual (R189.00, about 35 minutes)'].filter(Boolean)
  return { say: `${did.length ? `${did.join(', ')}.` : 'I left everything as it was.'} The 14:00 board review with Mandla is still on, because you have not told me it can move. Feel better soon.` }
}
