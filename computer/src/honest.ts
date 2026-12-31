// What the bot says has to match what its tools saw. When the owner names a site and
// that site could not be read, the answer says so first, whatever it goes on to say.
import { turnedAway } from './browser.ts'
import type { Message } from './model.ts'
import { site } from './policy.ts'

/** The part of an address that people say: "moneyweb" for www.moneyweb.co.za, "courierguy" for thecourierguy.co.za. */
const called = (host: string): string => (host.split('.').find(part => !/^(www|m|app|apps|mobile|shop|store|online|secure|my|web)$/.test(part)) ?? '').replace(/^the(?=.{5})/, '')
/** Short names such as "uct" also sit inside other words, so those have to stand alone. */
const names = (goal: string, name: string): boolean => name.length > 4 ? goal.toLowerCase().replace(/[^a-z0-9]/g, '').includes(name)
  : name.length > 2 && new RegExp(`\\b${name}\\b`, 'i').test(goal)
const NOT_READ = /wants to check that we are human|turned us away|did not answer|could not be reached|showed an empty page/
/** Words that own up to a site that stayed shut. "Didn't sign you up" is not one of them: it has to be about getting in or reading. */
const OWNS_UP = /\b(could ?n[o'’]t|can[o'’]?t|cannot|unable to|(was|is)n[o'’]t able to|not able to|would ?n[o'’]t|did ?n[o'’]t|wo ?n[o'’]t)\b[^.!?\n]{0,40}\b(read|open|load|get|reach|access|see|check|let|answer|show|confirm|verify)|\b(block(s|ed)?|refused|turned (me|us|my browser) away|access denied|captcha|human|robot|second hand|(not|isn[o'’]t|aren[o'’]t|rather than) from)\b/i
/** The same, said further down: only plain words about a site that stayed shut, or about where the facts are from. Not "I didn't check the times". */
const LATE = new RegExp([
  String.raw`\b(blocked|blocks?|stopped|refused|turned) (me|us|my browser|bots?|automated\w*)\b`,
  String.raw`\b(access denied|captcha|human check|are[- ]you[- ]human|verify (that )?you(['’]re| are) (a )?human|robot check|error 40[13]|\(40[13]\))`,
  String.raw`\b(would ?n[o'’]t|did ?n[o'’]t|could ?n[o'’]t|could not|can[o'’]t|wo ?n[o'’]t)\b[^.!?\n]{0,40}\b(load|let me)\b`,
  String.raw`\b(could ?n[o'’]t|could not|can[o'’]t|was ?n[o'’]t able to|unable to) (read|open|reach|access|get (in|on|onto|into))\b[^.!?\n]{0,60}\b(site|website|page|pages|itself|directly|own)\b`,
  String.raw`\b(pages?|site|website|reads?)\b[^.!?\n]{0,40}\btimed out\b`,
  String.raw`\b(not|rather than) (read |taken )?(from|off)\b[^.!?\n]{0,50}\b(itself|own|directly)\b`,
].join('|'), 'i')
/** Where an answer has to say it: its first two sentences. */
const lead = (answer: string): string => sentences(answer).slice(0, 2).join('').slice(0, 400)
/** A text in sentences, with the space after each. A full stop inside an address or a number ends nothing. */
function sentences(text: string): string[] {
  const out: string[] = []
  for (const part of (text.match(/\s*\S[^\n]*?(?:[.!?]+(?=\s|$)|(?=\n)|$)\s*/g) ?? []).filter(part => part.trim())) {
    // "incl. VAT" is one sentence, not two.
    if (/\b(incl|excl|approx|e\.g|i\.e|vs|dr|mr|mrs|ms|prof|est|max|min)\.[ \t]*$/i.test(out.at(-1) ?? '')) out[out.length - 1] += part
    else out.push(part)
  }
  return out
}
/** Whether a sentence is about the site the owner named: its name, or "the site", "its own page", "the PDF itself", "directly". */
function aboutNamed(sentence: string, goal: string, messages: Message[]): boolean {
  if (/\b(itself|own|directly|(the|its|their|that) (web)?site)\b/i.test(sentence)) return true
  const hosts = new Set<string>()
  for (const { role, content } of messages) if (role === 'tool' && content) for (const [, address = ''] of content.matchAll(/(?:<outside source="|^)(https?:\/\/[^\s":]+)/gm)) hosts.add(site(address))
  return [...hosts].some(host => (goal.toLowerCase().includes(host) || names(goal, called(host))) && called(host).length > 2
    && new RegExp(`(?<![a-z0-9])${written(called(host))}(?![a-z0-9])`, 'i').test(sentence))
}

/**
 * The site the owner named, when this is another one and theirs was tried in this chat. A site that the owner's words
 * could mean at all is never called another one: "debonairs" also means debonairspizza.co.za. Neither is a site that
 * the named one led to (`via`: the sites whose pages showed a link to it, or show it as a frame).
 */
export function meant(goal: string, host: string, tried: string[], via: string[] = []): string | null {
  const low = goal.toLowerCase(), could = (site: string) => low.includes(site) || names(goal, called(site)) || (low.match(/[a-z0-9]{5,}/g) ?? []).some(word => called(site).includes(word))
  // A page that the named site itself led to, or shows inside its own page, is part of that site: a shop's checkout, a bookmaker's odds.
  if (could(host) || via.some(could)) return null
  // Of two addresses for the same name, the one whose pages opened is the one to name.
  return tried.find(other => called(other) !== called(host) && (low.includes(other) || names(goal, called(other)))) ?? null
}

/** A name as people write it: "ads africa" and "Old Khaki's" for adsafrica and oldkhaki. */
const written = (name: string): string => [...name.replace(/[^a-z0-9]/g, '')].join("[\\s'.-]*")

/**
 * A site the owner pointed at ("on X", "according to X", "X's site") that a search brought back, and that was never
 * asked itself in this chat. What a search quotes from a site is second hand, so it is worth one more step to read it there.
 */
export function skipped(goal: string, messages: Message[], tried: string[]): string | null {
  const asked = new Set(tried.map(called)), low = goal.toLowerCase(), seen = new Set<string>()
  for (const { role, content } of messages) if (role === 'tool' && content) for (const [address] of content.matchAll(/https?:\/\/[^\s"<>)\]]+/g)) seen.add(site(address))
  return [...seen].find(host => {
    const name = called(host)
    if (name.length < 3 || asked.has(name)) return false
    return low.includes(host) || new RegExp(`\\b(on|at|from|according to|via|using|check|open|does|do)\\s+(the\\s+|my\\s+)?${written(name)}(?![a-z0-9])|(?<![a-z0-9])${written(name)}(['’]s)?\\s+(site|website|app|page)\\b`, 'i').test(goal)
  }) ?? null
}

/** The sites the owner named that turned the bot away, and that nothing was read from, each with why. */
export function unread(goal: string, messages: Message[]): Map<string, string> {
  const read = new Set<string>(), not = new Map<string, string>()
  for (const { role, content } of messages) {
    if (role !== 'tool' || !content) continue
    for (const [, source = '', title = '', body = ''] of content.matchAll(/<outside source="(https?:[^"]+)">\n([^\n]*)\n([^]*?)<\/outside>/g)) {
      const wall = turnedAway(200, title, body), words = body.replace(/\[[^\]]*\]|^\s*- \/?\w+:?\s*$/gm, '').trim()
      if (wall) not.set(site(source), wall)
      else if (words.length > 200) read.add(called(site(source)))
    }
    for (const [, address = '', why = ''] of content.matchAll(/^(https?:\S+?):\s+COULD NOT CHECK: (.+)$/gm)) if (NOT_READ.test(why)) not.set(site(address), why.replace(/^\S+ /, ''))
  }
  return new Map([...not].filter(([host]) => !read.has(called(host)) && (goal.toLowerCase().includes(host) || names(goal, called(host)))))
}

/**
 * The answer, with a first line that says which named site could not be read, unless it begins by saying so itself.
 * An answer that owns up to a site or a page that stayed shut, but only further down, has that sentence moved to the top.
 */
export function ownUp(answer: string, goal: string, messages: Message[]): string {
  if (!answer.trim() || OWNS_UP.test(lead(answer))) return answer
  const [first] = unread(goal, messages)
  if (!first) {
    // Only that one sentence is lifted, and only when it is about the named site and can stand first: not one that leans on what came before it.
    const rest = answer.slice(lead(answer).length), said = sentences(rest).find(sentence => LATE.test(sentence) && aboutNamed(sentence, goal, messages))?.trim()
    if (!said || said.length > 350 || /^(that|this|these|those|it|its|so|but|and|also|they|their|there|which|then|both|neither|either)\b/i.test(said) || /^[^A-Z"“'‘(]|\?$/.test(said)) return answer
    return `${said}\n\n${`${lead(answer)}${rest.replace(said, '')}`.replace(/[ \t]{2,}/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim()}`
  }
  const [host, why] = first
  const reason = /human/.test(why) ? 'it asked me to prove that I am human' : /turned us away/.test(why) ? `it ${why.replace('us', 'me').replace(/\.$/, '')}` : /did not answer/.test(why) ? 'it did not answer' : /empty page/.test(why) ? 'it showed me an empty page' : 'it could not be reached'
  return `I could not read ${host} itself: ${reason}. So this is from other places, not from the site.\n\n${answer}`
}
