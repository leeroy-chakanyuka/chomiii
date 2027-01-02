// The rules of the page that have nothing to do with drawing it.
import type { Ask, Computer, JobRun, TeamState, Thread } from './api'

/** The server writes times with and without fractions, so they only compare as numbers. */
export const time = (at: string) => Date.parse(at)
/** A chat with nothing in it yet was only just made. */
const when = (thread: Thread) => thread.last ? time(thread.last.at) : Infinity
const newestFirst = (threads: Thread[]) => [...threads].sort((a, b) => when(a) === when(b) ? 0 : when(b) - when(a))

// ---- the list ------------------------------------------------------------------

export function dayGroups(threads: Thread[], now = new Date()): { name: string; threads: Thread[] }[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
  const sorted = newestFirst(threads)
  return [
    { name: 'Today', threads: sorted.filter(thread => when(thread) >= today) },
    { name: 'Yesterday', threads: sorted.filter(thread => when(thread) < today && when(thread) >= yesterday) },
    { name: 'Earlier', threads: sorted.filter(thread => when(thread) < yesterday) },
  ].filter(group => group.threads.length)
}

/** The server sends this many of the newest chats, and with them any older one that is busy or being read. */
const PAGE = 50
export interface Known { threads: Thread[]; more: boolean; /** Everything newer than this is in `threads`. */ since: number }

export function arrive(known: Known | null, state: Pick<TeamState, 'threads' | 'more'>): Known {
  const threads = newestFirst(state.threads)
  if (!state.more) return { threads, more: false, since: 0 }
  const edge = when(threads[Math.min(PAGE, threads.length) - 1])
  if (!known || known.since >= edge || !known.since) return { threads, more: true, since: edge }
  // Older chats were loaded before. One that is newer than the edge and not in the news was deleted.
  const here = new Set(threads.map(thread => thread.id))
  const kept = known.threads.filter(thread => !here.has(thread.id) && when(thread) <= edge && when(thread) >= known.since)
  return { threads: newestFirst([...threads, ...kept]), more: known.more, since: known.since }
}

export const olderCursor = (known: Known): string => new Date(known.since).toISOString()

export function withOlder(known: Known, page: { threads: Thread[]; more: boolean }): Known {
  const here = new Set(known.threads.map(thread => thread.id))
  return { threads: newestFirst([...known.threads, ...page.threads.filter(thread => !here.has(thread.id))]), more: page.more,
    since: Math.min(known.since, ...page.threads.map(when)) }
}

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
/** The sentence at the top of the list on a phone, as design D says it. It answers "what needs me" before anything else. */
export const headline = (needs: number): string =>
  needs ? `${COUNTS[needs] ?? needs} ${needs === 1 ? 'thing needs' : 'things need'} you.` : 'Nothing needs you.'

/** What was said as plain words on one line, for the list: no marks of a table, a list, a link or bold. */
export const plain = (text: string): string => text
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/^\s*\|?[\s:|-]+\|\s*$/gm, ' ')
  .replace(/^\s*(?:[-*•]|\d+\.)\s+/gm, '')
  .replace(/^\s*[#>]+\s*/gm, '')
  .replace(/[*`|]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

// ---- what the owner has seen -----------------------------------------------------

/** The time of the newest thing seen in each chat. `since` stands in for chats without one. Only server times, so a wrong clock does not matter. */
export interface Seen { since: number; chats: Record<string, number> }

export const firstLook = (threads: Thread[]): Seen =>
  ({ since: Math.max(0, ...threads.flatMap(thread => thread.last ? [when(thread)] : [])), chats: {} })
export const markSeen = (seen: Seen, thread: Thread): Seen =>
  thread.last && when(thread) > (seen.chats[thread.id] ?? 0) ? { ...seen, chats: { ...seen.chats, [thread.id]: when(thread) } } : seen
export const isUnseen = (thread: Thread, seen: Seen): boolean =>
  !!thread.last && thread.last.author !== 'user' && when(thread) > (seen.chats[thread.id] ?? seen.since)

// ---- getting started ---------------------------------------------------------------

export interface SetupStep { id: 'computer' | 'model' | 'google'; state: 'done' | 'now' | 'later' }

/** What is still missing, with one step to do next. Empty when there is nothing to do, or no way to know. */
export function setupSteps(computer: Computer, googleSkipped: boolean): SetupStep[] {
  if (computer.paired && !computer.online) return []
  const google = !!computer.details?.google
  const steps: [SetupStep['id'], boolean][] = [['computer', computer.paired], ['model', !!computer.details?.model]]
  if (google || !googleSkipped) steps.push(['google', google])
  const next = steps.findIndex(([, done]) => !done)
  return next < 0 ? [] : steps.map(([id, done], index) => ({ id, state: done ? 'done' : index === next ? 'now' : 'later' }))
}

// ---- what is going on in a chat ------------------------------------------------------

/** What typing does while something is open. The server never buys on a typed yes, so this never suggests it. */
export function replyHint(asks: Pick<Ask, 'kind' | 'status'>[]): string | null {
  const open = asks.filter(ask => ask.status === 'pending')
  const has = (kind: Ask['kind']) => open.some(ask => ask.kind === kind)
  if (has('question')) return 'Type your answer'
  const permits = open.filter(ask => ask.kind === 'approval').length
  if (!permits || has('takeover')) return null
  if (has('spend')) return 'Type “yes” to allow it. Use the button to buy.'
  return permits > 1 ? `Type “yes” to allow all ${permits}` : 'Type “yes” or “no”'
}

const BROWSER = /^(browser_|shop_|basket_|pay$|checkout$|buy_again$|whatsapp_|hand_over$)/
const OPEN_JOB = ['running', 'waiting']
/** A step that still waits for a yes has not opened anything. */
export const usesBrowser = (runs: JobRun[]): boolean =>
  runs.some(run => OPEN_JOB.includes(run.status) && run.steps.some(step => BROWSER.test(step.tool) && step.state !== 'waiting'))
