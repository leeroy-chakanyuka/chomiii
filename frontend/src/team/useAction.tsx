import { useState } from 'react'

/** Runs one action at a time and shows what went wrong in plain words. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true)
    setError('')
    try { await action(); return true } catch (failed) {
      setError(failed instanceof Error ? failed.message : 'That did not work.')
      return false
    } finally { setBusy(false) }
  }
  return { busy, error, run, notice: error && <p role="alert" className="error">{error}</p> }
}

export function ago(at: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 24 * 60) return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })
}
