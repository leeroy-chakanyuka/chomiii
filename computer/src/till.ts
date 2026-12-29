// Walks through a shop's till. Asking the model what to press on every page is what
// makes buying slow, and nearly every page asks the same few things. What is not
// clear is left to the model, and the button that pays is never pressed here.
import { classify } from './policy.ts'

export type Turn = { press: string; label: string; role: string } | { last: string; label: string } | { stop: string }
interface Control { role: string; name: string; ref: string; checked: boolean; line: number; deep: number }

/** Buttons that lead one page further. */
const ON = /^(proceed|continue|next( step)?$|go to (the )?(secure )?(checkout|till)|(secure )?check ?out\b|(go to|view) (cart|basket|trolley|bag)|deliver (to|here)|ship (to|here)|(use|select|choose|confirm|save) (this|my|and|&|delivery|shipping|address|slot|time|method|location)\b|review (my |your )?order)/i
/** Offers nobody asked for. */
const DECLINE = /^(no[, ]? ?thank|no,? continue|skip\b|not (now|today|interested)|maybe later|continue without|don'?t add|remind me later)/i
const ELSEWHERE = /shopping|browsing|guest|google|facebook|apple|paypal|samsung|back\b|sign (in|up)|log ?in|register|create/i
const SMALL = new Set(['the', 'to', 'a', 'an', 'my', 'me', 'at', 'of', 'in', 'on', 'or', 'and', 'by', 'for', 'it', 'is', 'use', 'with', 'this', 'that', 'pay', 'please', 'option', 'saved'])

const parts = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word && !SMALL.has(word)).map(word => word.slice(0, 5))
/** How much of what was wished for stands in these words, from 0 to 1. */
export function fits(text: string, wishes: string[]): number {
  const here = new Set(parts(text))
  return Math.max(0, ...wishes.map(wish => { const words = parts(wish); return words.length ? words.filter(word => here.has(word)).length / words.length : 0 }))
}

function controls(lines: string[]): Control[] {
  const outer: { deep: number }[] = []
  return lines.flatMap((text, line) => {
    const deep = text.length - text.trimStart().length
    while (outer.length && deep <= outer.at(-1)!.deep) outer.pop()
    if (/^\s*- (navigation|contentinfo)\b/.test(text)) outer.push({ deep })
    const found = /^\s*- '?(button|link|radio) "((?:[^"\\]|\\.)*)"([^\n]*?)\[ref=((?:f\d+)?e\d+)\]/.exec(text)
    if (!found || outer.length || /\[disabled\]/.test(text)) return []
    return [{ role: found[1]!, name: found[2]!.replaceAll('\\"', '"').trim(), ref: found[4]!, checked: /\[checked\]/.test(text), line, deep }]
  })
}

/** Everything written in the part of the page that belongs to this button and to none of its twins. */
function around(lines: string[], one: Control, twins: Control[]): string {
  let words = one.name
  for (let deep = one.deep; deep > 0;) {
    let from = one.line
    while (from > 0 && lines[from]!.length - lines[from]!.trimStart().length >= deep) from--
    deep = lines[from]!.length - lines[from]!.trimStart().length
    let to = from + 1
    while (to < lines.length && lines[to]!.length - lines[to]!.trimStart().length > deep) to++
    if (twins.some(other => other !== one && other.line >= from && other.line < to)) break
    words = lines.slice(from, to).join(' ')
    if (!from) break
  }
  return words
}

/** The one that fits best, or nothing when two fit equally well. */
function best<T>(all: T[], score: (one: T) => number): T | undefined {
  const [first, second] = all.map(one => ({ one, at: score(one) })).filter(({ at }) => at > 0).sort((a, b) => b.at - a.at)
  return first && (!second || first.at > second.at) ? first.one : undefined
}

/** What to do on this page of the till: press something, stop at the last button, or leave it to the model. */
export function tillStep(page: string, wishes: string[]): Turn {
  const lines = page.split('\n'), all = controls(lines)
  if (/textbox "[^"]*\b(password|cvv|cvc|security code|card number|one[- ]time|otp)\b/i.test(page)) return { stop: 'The shop asks for something only the owner can fill in. Hand the screen to them.' }

  const choices = all.filter(one => one.role === 'radio'), open = choices.filter(one => !one.checked)
  const chosen = Math.max(0, ...choices.filter(one => one.checked).map(one => fits(one.name, wishes)))
  const wanted = best(open, one => { const at = fits(one.name, wishes); return at >= 0.5 && at > chosen ? at : 0 }) ?? (choices.length === 1 ? open[0] : undefined)
  if (wanted) return { press: wanted.ref, label: wanted.name, role: 'radio' }
  if (choices.length && open.length === choices.length) return { stop: `The shop asks to choose: ${choices.map(one => one.name).slice(0, 8).join(' / ')}.` }

  const buttons = all.filter(one => one.role !== 'radio' && one.name.length < 80), kind = (one: Control) => classify(one.name, page)
  const no = buttons.find(one => DECLINE.test(one.name) && kind(one) !== 'money')
  if (no) return { press: no.ref, label: no.name, role: no.role }
  const ahead = buttons.filter(one => ON.test(one.name) && !ELSEWHERE.test(one.name) && kind(one) !== 'money')
  if (ahead.length) {
    const names = new Set(ahead.map(one => one.name.toLowerCase()))
    // The same button at the top and at the bottom of a page is one button. One next to every address is not.
    const one = ahead.length === 1 || (names.size === 1 && !/\b(this|here|select|choose|use)\b/i.test(ahead[0]!.name)) ? ahead[0]
      // What all of them say tells nothing about which one is right.
      : best(ahead, each => fits(names.size > 1 ? around(lines, each, ahead) : around(lines, each, ahead).replaceAll(each.name, ''), wishes)) ?? (names.size > 1 ? best(ahead, each => /check ?out|till/i.test(each.name) ? 1 : 0) : undefined)
    return one ? { press: one.ref, label: one.name, role: one.role } : { stop: `There is more than one way on: ${ahead.map(each => each.name).slice(0, 6).join(' / ')}.` }
  }
  const last = buttons.find(one => kind(one) === 'money')
  return last ? { last: last.ref, label: last.name } : { stop: 'There is no clear way on from here.' }
}
