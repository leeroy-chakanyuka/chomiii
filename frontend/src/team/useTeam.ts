import { useCallback, useEffect, useRef, useState } from 'react'
import { team, type TeamState, type ThreadDetail, type Words } from './api'
import { arrive, olderCursor, withOlder, type Known } from './chats'
import { Line } from './line'

const OVER = ['done', 'failed', 'cancelled']

/** Keeps the page in step with the server. News arrives by itself, answers while they are written. */
export function useTeam(chat: string | null) {
  const [state, setState] = useState<TeamState | null>(null)
  const [known, setKnown] = useState<Known | null>(null)
  /** Chats read so far, so going back to one shows it at once. Null means it does not exist any more. */
  const [details, setDetails] = useState<Record<string, ThreadDetail | null>>({})
  const [words, setWords] = useState<Record<string, Words>>({})
  const [error, setError] = useState('')
  const [signedOut, setSignedOut] = useState(false)
  const line = useRef<Line | null>(null)

  const show = useCallback((next: TeamState) => {
    setState(next)
    setKnown(before => arrive(before, next))
    setError('')
  }, [])

  useEffect(() => {
    const opened = new Line({
      state: show, error: setError, signedOut: () => setSignedOut(true),
      view: (next, id, detail) => {
        show(next)
        if (id) setDetails(before => ({ ...before, [id]: detail }))
        const over = new Set(detail?.runs.filter(run => OVER.includes(run.status)).map(run => run.id))
        setWords(before => Object.keys(before).some(run => over.has(run)) ? Object.fromEntries(Object.entries(before).filter(([run]) => !over.has(run))) : before)
      },
      // They can overtake each other on the way. Longer is newer.
      words: said => setWords(before => {
        const old = before[said.runId]
        return old && (old.part > said.part || (old.part === said.part && old.text.length >= said.text.length)) ? before : { ...before, [said.runId]: said }
      }),
    })
    line.current = opened
    return () => opened.stop()
  }, [show])
  useEffect(() => line.current?.watch(chat), [chat])

  const refresh = useCallback(async () => show(await team.state()), [show])
  const loadOlder = useCallback(async () => {
    if (!known) return
    const page = await team.older(olderCursor(known))
    setKnown(before => before && withOlder(before, page))
  }, [known])
  const rename = useCallback(async (id: string, title: string) => {
    await team.rename(id, title)
    setKnown(before => before && { ...before, threads: before.threads.map(thread => thread.id === id ? { ...thread, title } : thread) })
    setDetails(before => before[id] ? { ...before, [id]: { ...before[id], thread: { ...before[id].thread, title } } } : before)
  }, [])
  const remove = useCallback(async (id: string) => {
    await team.remove(id)
    setKnown(before => before && { ...before, threads: before.threads.filter(thread => thread.id !== id) })
  }, [])

  return { state, threads: known?.threads ?? [], more: known?.more ?? false, detail: chat ? details[chat] : undefined, words, error, signedOut,
    refresh, loadOlder, rename, remove }
}
