import type { Ask } from './api'

/** What a chat needs from its owner, in a few words, for the list of chats. */
export function needs(asks: Pick<Ask, 'kind'>[]): string {
  if (asks.some(ask => ask.kind === 'takeover')) return 'Needs you at the screen'
  if (asks.some(ask => ask.kind === 'question')) return 'Has a question for you'
  return asks.length > 1 ? `Needs your yes for ${asks.length} things` : asks.length ? 'Needs your yes' : 'Needs you'
}
