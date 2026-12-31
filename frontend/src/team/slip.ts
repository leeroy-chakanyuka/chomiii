import type { Ask } from './api'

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

/** What a chat needs from its owner, in a few words, for the list of chats. */
export function needs(asks: Pick<Ask, 'kind'>[]): string {
  if (asks.some(ask => ask.kind === 'takeover')) return 'Needs you at the screen'
  if (asks.some(ask => ask.kind === 'question')) return 'Has a question for you'
  return asks.length > 1 ? `Needs your yes for ${asks.length} things` : asks.length ? 'Needs your yes' : 'Needs you'
}
