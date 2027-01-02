// Reads a question into the thing it is about, so it can be laid out like that thing: an email as an email, an order as a receipt.
// An ask only carries a title and some lines of detail, so this goes by their words. Anything it does not recognise stays plain.
import type { Ask } from './api'
import { quoted } from './when'

export interface Row { label: string; value: string; /** A web or email address, or an amount of money: set in the mono face. */ exact: boolean }
export type Shape =
  | { kind: 'email'; title: string; rows: Row[]; words: string }
  | { kind: 'message'; title: string; words: string }
  | { kind: 'order'; title: string; rows: Row[]; upTo: string | null; notes: string[] }
  | { kind: 'plain'; title: string; rows: Row[]; notes: string[] }

const MONEY = /(?:[A-Z]{3}|R)\s?\d[\d ,.]*\d/
const EXACT = /^(\S+@\S+\.\S+|[\w-]+(\.[\w-]+)+(\/\S*)?|(?:[A-Z]{3}|R)\s?\d[\d ,.]*)$/
const row = (label: string, value: string): Row => ({ label, value, exact: EXACT.test(value) })

/** The first lines that read "Label: value" are rows. What follows a blank line, or does not read like that, is said in sentences. */
function lines(detail: string): { rows: Row[]; rest: string } {
  const all = detail.split('\n'), rows: Row[] = []
  let at = 0
  for (; at < all.length; at++) {
    const found = /^([A-Z][a-z]+(?: [a-z]+)?): (\S.*)$/.exec(all[at])
    if (!found || found[1].length > 12) break
    rows.push(row(found[1], found[2]))
  }
  return { rows, rest: all.slice(at).join('\n').trim() }
}
const notes = (rest: string) => rest.split(/\n+/).map(line => line.trim()).filter(Boolean).map(quoted)
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function shapeOf(ask: Pick<Ask, 'kind' | 'title' | 'detail'>): Shape {
  const { rows, rest } = lines(ask.detail)
  const title = quoted(ask.title)

  if (ask.kind === 'spend') {
    // "Yes means: the shop, one order, up to ZAR 250.00 in total."
    const means = rows.find(each => each.label === 'Yes means')
    const parts = means?.value.replace(/\.$/, '').split(', ') ?? []
    const limit = parts.find(part => /^up to /i.test(part) && MONEY.test(part))
    if (means && limit) {
      const others = parts.filter(part => part !== limit)
      return { kind: 'order', title, upTo: MONEY.exec(limit)![0],
        rows: [...rows.filter(each => each !== means), ...others.map(part => row(EXACT.test(part) ? 'Where' : /\borders?\b/i.test(part) ? 'How many' : 'Also', EXACT.test(part) ? part : capital(part)))], notes: notes(rest) }
    }
    return { kind: 'order', title, upTo: null, rows, notes: notes(rest) }
  }
  if (ask.kind === 'approval') {
    const email = /^Email (.+?): (.+)$/.exec(ask.title)
    const to = rows.find(each => each.label === 'To')
    if (email && to) return { kind: 'email', title: `Email ${email[1]}`, rows: [to, ...rows.filter(each => each !== to), row('Subject', email[2])], words: rest }
    if (/^WhatsApp \S/.test(ask.title) && !rows.length && rest) return { kind: 'message', title, words: rest }
  }
  return { kind: 'plain', title, rows, notes: notes(rest) }
}

/** What kind of thing a question is about, as the name of its icon: a meeting, an email, a message, something to buy. Null when it is none of these. */
export function signOf(ask: Pick<Ask, 'kind' | 'title' | 'detail'>): 'calendar' | 'mail' | 'chat' | 'bag' | null {
  const shape = shapeOf(ask)
  if (shape.kind === 'email') return 'mail'
  if (shape.kind === 'message') return 'chat'
  if (shape.kind === 'order') return 'bag'
  // A meeting that moves says what it is now and what is new. One that is cancelled says when it was.
  return ask.kind === 'approval' && shape.rows.some(each => each.label === 'Now' || each.label === 'New' || each.label === 'When') ? 'calendar' : null
}

/** One piece of a day and time ("Thu 31 Dec", "11:00"), and whether the other side says something else there. */
export interface Part { text: string; changed: boolean }
/** Something that moves in time: what it is now and what it will be, piece by piece, so only what really changes is marked. */
export interface Move { was: Part[]; will: Part[] }

/** An hour and the same hour with its end ("11:00", "11:00 to 11:30") say the same start. */
const sameStart = (one = '', other = '') => one === other || one.split(' to ')[0] === other.split(' to ')[0]

/**
 * The rows "Now" and "New" of a meeting that moves, read side by side. In "Thu 31 Dec, 11:00" and "Fri 1 Jan, 11:00 to 11:30"
 * the day changes and the hour does not. Null when the rows are not there.
 */
export function moveOf(rows: Row[]): Move | null {
  const was = rows.find(each => each.label === 'Now')?.value.split(', '), will = rows.find(each => each.label === 'New')?.value.split(', ')
  if (!was || !will) return null
  return { was: was.map((text, at) => ({ text, changed: !sameStart(text, will[at]) })), will: will.map((text, at) => ({ text, changed: !sameStart(text, was[at]) })) }
}

/** One line of what a question is about, for where it is folded to a row: the subject of an email, the first words of a message, the limit of an order. */
export function gist(ask: Pick<Ask, 'kind' | 'title' | 'detail' | 'choices'>): string {
  const shape = shapeOf(ask)
  switch (shape.kind) {
    case 'email': return shape.rows.find(each => each.label === 'Subject')?.value ?? shape.words
    case 'message': return shape.words
    case 'order': return shape.upTo ? `Up to ${shape.upTo}. Buying has its own yes.` : 'Buying has its own yes.'
    default: return shape.rows[0]?.value ?? shape.notes[0] ?? (ask.choices.length ? `${ask.choices.length} to choose from` : '')
  }
}

/** Choices that are all built the same way ("Name, 08:00, R650") can be set in columns that line up. */
export function columns(choices: string[]): string[][] | null {
  const split = choices.map(choice => choice.split(', '))
  return choices.length > 1 && split[0].length > 1 && split.every(parts => parts.length === split[0].length) ? split : null
}

/** What the owner said to a question, as it stands in the record. */
export function said(ask: Pick<Ask, 'kind' | 'status' | 'answer'>): string {
  if (ask.kind === 'question' && ask.answer) return `You said: ${ask.answer}`
  switch (ask.status) {
    case 'once': return ask.kind === 'spend' ? 'You said yes, buy it' : 'You said yes'
    case 'always': return 'You said always'
    case 'denied': return ask.kind === 'takeover' ? 'You skipped this' : 'You said no'
    case 'answered': return ask.kind === 'takeover' ? 'You did this yourself' : 'You answered'
    case 'closed': return 'No longer needed'
    default: return ''
  }
}

/** What a chat needs from its owner, in a few words, for the list of chats. Several yeses are counted as the chat counts them. */
export function needs(asks: Pick<Ask, 'kind'>[]): string {
  if (asks.some(ask => ask.kind === 'takeover')) return 'Needs you at the screen'
  if (asks.some(ask => ask.kind === 'question')) return 'Has a question for you'
  const permits = asks.filter(ask => ask.kind === 'approval').length
  if (asks.length > 1) return permits > 1 ? `${permits} things need your yes` : `${asks.length} things need you`
  return asks[0]?.kind === 'spend' ? 'Needs your yes to buy' : asks.length ? 'Needs your yes' : 'Needs you'
}
