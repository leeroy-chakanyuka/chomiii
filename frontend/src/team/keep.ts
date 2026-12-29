import { useCallback, useState } from 'react'

const PREFIX = 'chomiii.'

/** Small things this browser remembers. A browser that refuses to store anything still works, it only forgets. */
export function recall<T>(name: string, otherwise: T): T {
  try {
    const kept = localStorage.getItem(PREFIX + name)
    return kept === null ? otherwise : JSON.parse(kept) as T
  } catch { return otherwise }
}
export function keep(name: string, value: unknown): void {
  try {
    if (value === undefined || value === '') localStorage.removeItem(PREFIX + name)
    else localStorage.setItem(PREFIX + name, JSON.stringify(value))
  } catch { /* Full or blocked. */ }
}
/** For signing out: the next person at this browser must not find what the last one typed. */
export function forgetAll(): void {
  try { for (const name of Object.keys(localStorage)) if (name.startsWith(PREFIX)) localStorage.removeItem(name) } catch { /* Blocked. */ }
}

/** What is typed but not sent. Each chat has its own, and it survives a reload. */
export function useDraft(chat: string): [string, (text: string) => void] {
  const [text, setText] = useState(() => recall(`draft.${chat}`, ''))
  return [text, useCallback((next: string) => { setText(next); keep(`draft.${chat}`, next) }, [chat])]
}
