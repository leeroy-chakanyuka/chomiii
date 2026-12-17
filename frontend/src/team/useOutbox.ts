import { useCallback, useEffect, useRef, useState } from 'react'
import { team, type TeamMessage, type ThreadDetail } from './api'
import { keep, recall } from './keep'

/** Something the owner said, from pressing Send until the chat shows it. */
export interface Outgoing {
  /** Made here and sent along, so trying again can never say it twice. For a first message this is also the chat's id. */
  key: string
  chat: string
  text: string
  at: string
  /** The message that starts a chat, and who it is for. */
  first?: { botId?: string }
  state: 'sending' | 'failed' | 'sent'
  problem?: string
  message?: TeamMessage
}

const left = (): Outgoing[] => recall<Outgoing[]>('unsent', []).map(item =>
  item.state === 'sending' ? { ...item, state: 'failed', problem: 'The page was closed before this was sent.' } : item)

/** Browsers make keys themselves only on https and on this computer. Another device at home opens chomiii without https. */
function newKey() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = bytes[6] & 15 | 64
  bytes[8] = bytes[8] & 63 | 128
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}

export function useOutbox() {
  const [outbox, setOutbox] = useState(left)
  const now = useRef(outbox)
  const change = useCallback((next: (items: Outgoing[]) => Outgoing[]) => {
    now.current = next(now.current)
    setOutbox(now.current)
  }, [])
  useEffect(() => {
    const unsent = outbox.filter(item => item.state !== 'sent')
    keep('unsent', unsent.length ? unsent : undefined)
  }, [outbox])

  /** Resolves to the chat it went to, or to null when it did not get there. */
  const post = useCallback(async (item: Outgoing): Promise<string | null> => {
    const patch = (part: Partial<Outgoing>) => change(items => items.map(other => other.key === item.key ? { ...other, ...part } : other))
    patch({ state: 'sending', problem: undefined })
    try {
      if (item.first) { await team.start(item.key, item.text, item.first.botId); patch({ state: 'sent' }) }
      else patch({ state: 'sent', message: await team.say(item.chat, item.text, item.key) })
      return item.chat
    } catch (failed) {
      patch({ state: 'failed', problem: failed instanceof Error ? failed.message : 'That did not work.' })
      return null
    }
  }, [change])

  const add = useCallback((part: Pick<Outgoing, 'key' | 'chat' | 'text' | 'first'>) => {
    const item: Outgoing = { ...part, at: new Date().toISOString(), state: 'sending' }
    change(items => [...items, item])
    return post(item)
  }, [change, post])
  const say = useCallback((chat: string, text: string) => add({ key: newKey(), chat, text }), [add])
  const start = useCallback((text: string, botId?: string) => { const key = newKey(); return add({ key, chat: key, text, first: { botId } }) }, [add])
  const retry = useCallback(async (key: string) => {
    const item = now.current.find(other => other.key === key && other.state === 'failed')
    return item ? post(item) : null
  }, [post])
  const take = useCallback((key: string) => change(items => items.filter(item => item.key !== key)), [change])
  const settle = useCallback((detail: ThreadDetail) => {
    const shown = (item: Outgoing) => item.state === 'sent' && item.chat === detail.thread.id
      && (item.message ? detail.messages.some(message => message.seq >= item.message!.seq) : detail.messages.length > 0)
    if (now.current.some(shown)) change(items => items.filter(item => !shown(item)))
  }, [change])

  return { outbox, say, start, retry, take, settle }
}
export type Outbox = ReturnType<typeof useOutbox>
