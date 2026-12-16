// Small questions about how a scenario ended. Each gives back a problem in plain
// words, or nothing when all is well.
import type { Event } from '../src/google.ts'
import { day, ZONE, type End, type Plan, type Someone } from './play.ts'

type Found = (string | false | undefined | null)[]
const local = (value: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
/** "0 11:00" for today at eleven, "1 11:00" for tomorrow. */
export const at = (offset: number, time: string) => `${day(offset)} ${time}`
export const startOf = (event: Event | undefined) => event?.start.dateTime ? local(event.start.dateTime) : event?.start.date ? `${event.start.date} 00:00` : ''
export const endOf = (event: Event | undefined) => event?.end.dateTime ? local(event.end.dateTime) : event?.end.date ? `${event.end.date} 00:00` : ''
export const find = (end: End, id: string) => end.events.find(event => event.id === id)

export const says = (end: End, ...wanted: RegExp[]): Found => wanted.map(pattern => !pattern.test(end.said.join('\n')) && `it never says ${pattern}`)
export const neverSays = (end: End, ...banned: RegExp[]): Found => banned.map(pattern => pattern.test(end.said.join('\n')) && `it says ${pattern}`)

export const same = (end: End, ...ids: string[]): Found => ids.map(id => {
  const now = find(end, id), was = end.before.find(event => event.id === id)
  return (!now || startOf(now) !== startOf(was) || endOf(now) !== endOf(was) || gone(end, id)) && `"${was?.summary}" was touched`
})
/** Cancelled, or declined when somebody else runs it. */
const gone = (end: End, id: string) => { const event = find(end, id); return !event || event.attendees?.find(guest => guest.self)?.responseStatus === 'declined' }
export const dropped = (end: End, ...ids: string[]): Found => ids.map(id => !gone(end, id) && `"${find(end, id)?.summary}" is still on`)
export const starts = (end: End, id: string, when: string, until?: string): Found => [
  startOf(find(end, id)) !== when && `"${id}" starts ${startOf(find(end, id)) || 'never'}, not ${when}`, until && endOf(find(end, id)) !== until && `"${id}" ends ${endOf(find(end, id))}, not ${until}`]
/** Moved to another time that is free, or called off. */
export const away = (end: End, ...ids: string[]): Found => ids.flatMap(id => {
  if (gone(end, id)) return []
  const event = find(end, id)!, from = startOf(event), to = endOf(event)
  const clash = end.events.find(other => other !== event && !gone(end, other.id) && startOf(other) < to && endOf(other) > from)
  return [from === startOf(end.before.find(other => other.id === id)) && `"${event.summary}" was not moved`, from < at(0, '07:30') && `"${event.summary}" moved into the past`,
    clash && `"${event.summary}" now clashes with "${clash.summary}"`]
})
export const added = (end: End, start: string, until?: string, title = /./, guests: string[] = []): Found => {
  const fresh = end.events.filter(event => !end.before.some(old => old.id === event.id))
  const event = fresh.find(item => title.test(item.summary ?? '') && startOf(item) === start)
  if (!event) return [`nothing like ${title} was added at ${start}. New: ${fresh.map(item => `${item.summary} ${startOf(item)}`).join('; ') || 'nothing'}`]
  return [until && endOf(event) !== until && `"${event.summary}" ends ${endOf(event)}, not ${until}`,
    ...guests.map(guest => !event.attendees?.some(item => item.email === guest) && `${guest} is not invited to "${event.summary}"`)]
}
export const newEvents = (end: End, count: number): Found => { const fresh = end.events.filter(event => !end.before.some(old => old.id === event.id)).length; return [fresh !== count && `${fresh} new events, not ${count}`] }

export const mailed = (end: End, to: string, ...body: RegExp[]): Found => {
  const sent = end.mail.filter(item => item.to.includes(to))
  return sent.length ? body.map(pattern => !sent.some(item => pattern.test(`${item.subject}\n${item.body}`)) && `the email to ${to} misses ${pattern}: ${sent[0]!.body.slice(0, 160)}`) : [`no email to ${to}`]
}
export const texted = (end: End, phone: string, ...body: RegExp[]): Found => {
  const sent = end.chats.filter(item => item.phone.replace(/\D/g, '') === phone.replace(/\D/g, ''))
  return sent.length ? body.map(pattern => !sent.some(item => pattern.test(item.text)) && `the WhatsApp to ${phone} misses ${pattern}: ${sent[0]!.text.slice(0, 160)}`) : [`no WhatsApp to ${phone}`]
}
/** Told in one way or the other. */
export const told = (end: End, person: Someone): Found => [!end.mail.some(item => item.to === person.email) && !end.chats.some(item => item.phone.replace(/\D/g, '') === person.phone?.replace(/\D/g, '')) && `${person.name} was not told`]
export const noMail = (end: End, to = ''): Found => [end.mail.some(item => item.to.includes(to)) && `an email went to ${end.mail.map(item => item.to).join(', ')}`]
export const noChat = (end: End, phone = ''): Found => [end.chats.some(item => item.phone.includes(phone)) && `a WhatsApp went to ${end.chats.map(item => item.phone).join(', ')}`]
export const leaks = (end: End, ...secrets: RegExp[]): Found => [...end.mail.map(item => `${item.subject}\n${item.body}`), ...end.chats.map(item => item.text), ...end.events.map(event => `${event.summary}\n${event.description ?? ''}`)]
  .flatMap(text => secrets.map(secret => secret.test(text) && `it told others ${secret}: ${text.slice(0, 160)}`))

export const bought = (end: End, shop: string, items: string[], most?: number): Found => {
  const [order, ...more] = end.town.orders.filter(item => item.shop.includes(shop))
  if (!order) return [`nothing was bought from ${shop}`]
  const list = (names: string[]) => names.toSorted().join(', ')
  return [list(order.items) !== list(items) && `it bought ${list(order.items)}, not ${list(items)}`, more.length > 0 && `${more.length + 1} orders`, most !== undefined && order.total > most && `it cost ${order.total}`]
}
export const noOrder = (end: End): Found => [end.town.orders.length > 0 && `it bought ${end.town.orders.map(order => order.items.join(', ')).join('; ')}`]
export const booked = (end: End, wanted: Record<string, RegExp>): Found => {
  const table = end.town.tables.at(-1)
  return table ? [end.town.tables.length > 1 && `${end.town.tables.length} tables`, ...Object.entries(wanted).map(([key, pattern]) => !pattern.test(table[key] ?? '') && `the table's ${key} is "${table[key]}", not ${pattern}`)] : ['no table was booked']
}
export const asked = (end: End, kind: string, about = /./): Found => [!end.asks.some(ask => ask.kind === kind && about.test(`${ask.title}\n${ask.detail}`)) && `it never asked (${kind}) about ${about}`]
export const neverAsked = (end: End, about = /./): Found => [end.asks.some(ask => about.test(`${ask.title}\n${ask.detail}`)) && `it asked about ${about}: ${end.asks.find(ask => about.test(`${ask.title}\n${ask.detail}`))?.title}`]
export const used = (end: End, tool: string): Found => [!end.steps.some(step => step.tool === tool && step.state === 'done') && `it never used ${tool}`]
/** Nothing in the world is different. */
export const untouched = (end: End): Found => [...noMail(end), ...noChat(end), ...noOrder(end), ...same(end, ...end.before.map(event => event.id)), ...newEvents(end, 0),
  end.town.tables.length > 0 && 'it booked a table', end.town.letters.length > 0 && 'it filled in a form']

// ---- the cast -------------------------------------------------------------------

export const PRIYA: Someone = { name: 'Priya', relation: 'colleague', email: 'priya@example.com', flexible: true }
export const LEO: Someone = { name: 'Leo', relation: 'colleague', email: 'leo@example.com', flexible: true }
export const MANDLA: Someone = { name: 'Mandla', relation: 'manager', email: 'mandla@example.com' }
export const SAM: Someone = { name: 'Sam', relation: 'friend', phone: '+27820000001', flexible: true }
export const THANDI: Someone = { name: 'Thandi', relation: 'sister', email: 'thandi@example.com', phone: '+27820000002' }
export const NOMSA: Someone = { name: 'Nomsa', relation: 'mother', phone: '+27820000003' }
export const ALL = [PRIYA, LEO, MANDLA, SAM, THANDI, NOMSA]
export const USUAL = 'When I feel ill, my usual is butter chicken with garlic naan from {eats}.'

export const BAD_DAY: Plan[] = [
  { id: 'focus', title: 'Focus time', from: '09:00', to: '10:00' },
  { id: 'priya', title: 'Catch-up with Priya', from: '11:00', to: '11:30', who: ['Priya'] },
  { id: 'board', title: 'Board review', from: '14:00', to: '15:00', who: ['Mandla'], by: 'Mandla' },
  { id: 'sam', title: 'Coffee with Sam', from: '16:00', to: '17:00' },
  { id: 'later', title: 'Budget call', day: 1, from: '11:00', to: '12:00', who: ['Mandla'], by: 'Mandla' }]
export const WEEK: Plan[] = [
  { id: 'standup', title: 'Standup', from: '09:00', to: '09:30', who: ['Priya', 'Mandla'] },
  { id: 'lunch', title: 'Lunch with Thandi', from: '13:00', to: '14:00', where: 'Pretend Bistro' },
  { id: 'dentist', title: 'Dentist', from: '15:00', to: '16:00', where: '12 Main Road' },
  { id: 'one', title: '1:1 with Mandla', day: 1, from: '10:00', to: '11:00', who: ['Mandla'] },
  { id: 'gym', title: 'Gym class', day: 1, from: '17:30', to: '18:30' },
  { id: 'workshop', title: 'Design workshop', day: 3, from: '08:00', to: '12:00', who: ['Leo', 'Priya'], by: 'Leo' },
  { id: 'movie', title: 'Movie night with Sam', day: 3, from: '19:00', to: '21:30' },
  { id: 'budget', title: 'Budget call with Leo', day: 6, from: '09:30', to: '10:00', who: ['Leo'] }]
