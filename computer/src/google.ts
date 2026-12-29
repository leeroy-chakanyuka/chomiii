// Your Google Calendar and Gmail, using a sign-in that belongs to you and stays here.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { Env, Store } from './config.ts'
import { Friendly } from './model.ts'

const SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send']

export interface Attendee { email: string; displayName?: string; self?: boolean; organizer?: boolean; resource?: boolean; responseStatus?: string }
export interface Event {
  id: string; status?: string; summary?: string; description?: string; location?: string; htmlLink?: string
  start: { dateTime?: string; date?: string; timeZone?: string }; end: { dateTime?: string; date?: string; timeZone?: string }
  attendees?: Attendee[]; organizer?: { email?: string; self?: boolean }; recurringEventId?: string
}
export interface Mail { id: string; threadId: string; from: string; to: string; subject: string; date: string; snippet: string; body?: string; messageId?: string }

export class Google {
  private readonly store: Store
  private readonly env: Env
  private access: { token: string; until: number } | null = null
  private linking: { verifier: string; state: string; redirect: string; clientId: string; clientSecret: string; server: Server } | null = null

  constructor(store: Store, env: Env) { this.store = store; this.env = env }

  get linked(): string { return this.store.settings.google?.email ?? '' }

  /** Starts the sign-in and returns the Google page to open. */
  async start(clientId: string, clientSecret: string): Promise<{ url: string }> {
    if (!/\.apps\.googleusercontent\.com$/.test(clientId.trim())) throw new Friendly('That does not look like a Google client ID. It ends in .apps.googleusercontent.com')
    this.linking?.server.close()
    const verifier = randomBytes(48).toString('base64url')
    const state = randomBytes(24).toString('base64url')
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (!url.searchParams.has('code') && !url.searchParams.has('error')) { response.writeHead(404).end(); return }
      this.finish(url.toString()).then(
        () => response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Google is connected. You can close this page and go back to chomiii.'),
        error => response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(String((error as Error).message)))
    })
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    server.unref()
    setTimeout(() => server.close(), 15 * 60_000).unref()
    const redirect = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    this.linking = { verifier, state, redirect, clientId: clientId.trim(), clientSecret: clientSecret.trim(), server }
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.search = new URLSearchParams({ client_id: clientId.trim(), redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', state, code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url') }).toString()
    return { url: url.toString() }
  }

  /** Accepts the address Google sent the browser to, whether it arrived here or was pasted in. */
  async finish(address: string): Promise<{ email: string }> {
    const linking = this.linking
    if (!linking) throw new Friendly('Start the Google sign-in again.')
    let params: URLSearchParams
    try { params = new URL(address.trim()).searchParams } catch { throw new Friendly('Paste the whole address, starting with http://127.0.0.1') }
    if (params.get('state') !== linking.state) throw new Friendly('That address is from a different sign-in. Start again.')
    const code = params.get('code')
    if (!code) throw new Friendly('Google did not give permission.')
    const reply = await this.tokens({ code, code_verifier: linking.verifier, redirect_uri: linking.redirect,
      grant_type: 'authorization_code', client_id: linking.clientId, client_secret: linking.clientSecret })
    if (!reply.refresh_token) throw new Friendly('Google did not give a lasting sign-in. Remove chomiii from your Google account\'s connected apps and try again.')
    this.access = { token: reply.access_token, until: Date.now() + (reply.expires_in - 60) * 1000 }
    this.store.save({ google: { clientId: linking.clientId, clientSecret: linking.clientSecret, refreshToken: reply.refresh_token, email: 'me' } })
    const profile = await this.call<{ emailAddress: string }>(`${this.env.gmailApi}/gmail/v1/users/me/profile`)
    this.store.save({ google: { ...this.store.settings.google!, email: profile.emailAddress } })
    linking.server.close()
    this.linking = null
    return { email: profile.emailAddress }
  }

  unlink(): void {
    this.store.save({ google: undefined })
    this.access = null
  }

  private async tokens(body: Record<string, string>): Promise<{ access_token: string; expires_in: number; refresh_token?: string }> {
    const response = await fetch(this.env.googleToken, { method: 'POST', body: new URLSearchParams(body), signal: AbortSignal.timeout(20_000) })
    const reply = await response.json().catch(() => ({})) as { access_token: string; expires_in: number; refresh_token?: string; error?: string }
    if (response.ok) return reply
    if (reply.error === 'invalid_grant') throw new Friendly('Your Google sign-in has expired. Connect Google again in Settings. If this happens every week, publish your Google app (see the setup guide).')
    throw new Friendly(`Google refused the sign-in (${reply.error ?? response.status}). Check the client ID and secret.`)
  }

  private async call<T>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const google = this.store.settings.google
    if (!google) throw new Friendly('Google is not connected yet. The owner can connect it in Settings.')
    for (let attempt = 0; ; attempt++) {
      if (!this.access || this.access.until < Date.now()) {
        const fresh = await this.tokens({ grant_type: 'refresh_token', refresh_token: google.refreshToken,
          client_id: google.clientId, client_secret: google.clientSecret })
        this.access = { token: fresh.access_token, until: Date.now() + (fresh.expires_in - 60) * 1000 }
      }
      const response = await fetch(url, { method: init.method ?? 'GET', signal: AbortSignal.timeout(30_000),
        headers: { authorization: `Bearer ${this.access.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
        ...(init.body ? { body: JSON.stringify(init.body) } : {}) })
      if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T
      if (response.status === 401 && attempt === 0) { this.access = null; continue }
      // Only reads are repeated: a send that failed halfway must not go out twice.
      // Being asked to slow down takes patience. A Google that is down should be known soon.
      const busy = response.status === 429
      if ((busy || response.status >= 500) && !init.method && attempt < (busy ? 3 : 2)) {
        await new Promise(resolve => setTimeout(resolve, (busy ? 800 : 300) * 2 ** attempt))
        continue
      }
      const reply = await response.json().catch(() => ({})) as { error?: { message?: string } }
      throw new Friendly(`Google said no (${response.status}): ${reply.error?.message ?? 'no reason given'}`.slice(0, 300))
    }
  }

  // ---- calendar -----------------------------------------------------------------

  private events(path = ''): string { return `${this.env.googleApi}/calendar/v3/calendars/primary/events${path}` }

  async list(from: string, to: string): Promise<Event[]> {
    const query = new URLSearchParams({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(),
      singleEvents: 'true', orderBy: 'startTime', maxResults: '60' })
    return (await this.call<{ items?: Event[] }>(this.events(`?${query}`))).items?.filter(event => event.status !== 'cancelled') ?? []
  }
  event(id: string) { return this.call<Event>(this.events(`/${encodeURIComponent(id)}`)) }

  move(event: Event, start: string, end: string): Promise<Event> {
    const zone = event.start.timeZone ?? this.env.timezone
    return this.call(this.events(`/${encodeURIComponent(event.id)}?sendUpdates=all`), { method: 'PATCH',
      body: { start: { dateTime: start, timeZone: zone, date: null }, end: { dateTime: end, timeZone: zone, date: null } } })
  }

  add(event: { title: string; start: string; end: string; notes?: string; location?: string; guests: string[] }): Promise<Event> {
    return this.call(this.events('?sendUpdates=all'), { method: 'POST', body: { summary: event.title, description: event.notes,
      location: event.location, start: { dateTime: event.start, timeZone: this.env.timezone }, end: { dateTime: event.end, timeZone: this.env.timezone },
      attendees: event.guests.map(email => ({ email })) } })
  }

  /** Cancels your own event, or says you are not coming when somebody else runs it. */
  async drop(event: Event): Promise<'cancelled' | 'declined'> {
    const path = `/${encodeURIComponent(event.id)}?sendUpdates=all`
    if (isOwn(event)) {
      await this.call(this.events(path), { method: 'DELETE' })
      return 'cancelled'
    }
    await this.call(this.events(path), { method: 'PATCH', body: { attendees: (event.attendees ?? [])
      .map(guest => guest.self ? { ...guest, responseStatus: 'declined' } : guest) } })
    return 'declined'
  }

  // ---- mail ---------------------------------------------------------------------

  private mail(path: string): string { return `${this.env.gmailApi}/gmail/v1/users/me${path}` }

  async search(query: string, max: number): Promise<Mail[]> {
    const found = await this.call<{ messages?: { id: string }[] }>(this.mail(`/messages?${new URLSearchParams({ q: query, maxResults: String(max) })}`))
    return Promise.all((found.messages ?? []).map(async item => describe(await this.call<RawMail>(
      this.mail(`/messages/${item.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`)))))
  }

  async read(id: string): Promise<Mail> {
    const raw = await this.call<RawMail>(this.mail(`/messages/${encodeURIComponent(id)}?format=full`))
    return { ...describe(raw), body: words(raw.payload).slice(0, 12_000) }
  }

  async send(mail: { to: string; subject: string; body: string; replyTo?: Mail }): Promise<{ id: string }> {
    return this.call(this.mail('/messages/send'), { method: 'POST', body: { raw: compose(mail).toString('base64url'),
      ...(mail.replyTo ? { threadId: mail.replyTo.threadId } : {}) } })
  }
}

/** Google leaves `self` out entirely when somebody else organises the event. */
export function isOwn(event: Event): boolean {
  return !event.organizer || event.organizer.self === true
}

/** A plain text email. Headers are encoded, so nothing in a subject can add another header. */
export function compose(mail: { to: string; subject: string; body: string; replyTo?: Mail }): Buffer {
  if (!/^[^\s<>,;"]+@[^\s<>,;"]+$/.test(mail.to)) throw new Error('That is not one email address.')
  const word = (text: string) => /^[\x20-\x7e]*$/.test(text) ? text
    : text.match(/[\s\S]{1,30}/gu)!.map(part => `=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`).join('\r\n ')
  const reference = mail.replyTo?.messageId?.replace(/[\r\n]/g, '')
  return Buffer.from([`To: ${mail.to}`, `Subject: ${word(mail.subject.replace(/[\r\n]+/g, ' '))}`,
    ...(reference ? [`In-Reply-To: ${reference}`, `References: ${reference}`] : []),
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(mail.body).toString('base64').replace(/.{76}/g, '$&\r\n')].join('\r\n'))
}

interface Part { mimeType?: string; body?: { data?: string }; parts?: Part[]; headers?: { name: string; value: string }[] }
interface RawMail { id: string; threadId: string; snippet?: string; payload?: Part }

function describe(raw: RawMail): Mail {
  const header = (name: string) => raw.payload?.headers?.find(item => item.name.toLowerCase() === name)?.value ?? ''
  return { id: raw.id, threadId: raw.threadId, from: header('from'), to: header('to'), subject: header('subject'),
    date: header('date'), snippet: raw.snippet ?? '', messageId: header('message-id') }
}

function words(part: Part | undefined): string {
  if (!part) return ''
  const own = part.body?.data ? Buffer.from(part.body.data, 'base64url').toString('utf8') : ''
  if (part.mimeType === 'text/plain') return own
  if (part.mimeType === 'text/html') return own.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n\s*\n+/g, '\n\n')
  const inner = part.parts ?? []
  return words(inner.find(item => item.mimeType === 'text/plain') ?? inner.find(item => words(item)))
}
