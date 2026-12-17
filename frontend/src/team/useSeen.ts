import { useCallback, useEffect, useState } from 'react'
import type { Thread } from './api'
import { firstLook, isUnseen, markSeen, type Seen } from './chats'
import { keep, recall } from './keep'

/** Which chats have something the owner has not seen. `reading` is the chat on the screen. */
export function useSeen(threads: Thread[] | null, reading: Thread | undefined) {
  const [seen, setSeen] = useState<Seen | null>(() => recall<Seen | null>('seen', null))
  useEffect(() => {
    if (!threads) return
    const look = () => setSeen(before => {
      const start = before ?? firstLook(threads)
      return reading && !document.hidden ? markSeen(start, reading) : start
    })
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [threads, reading])
  useEffect(() => { if (seen) keep('seen', seen) }, [seen])
  return useCallback((thread: Thread) => !!seen && thread.id !== reading?.id && isUnseen(thread, seen), [seen, reading?.id])
}
