/** What a page of the browser's history remembers: the address it was reached from. Null for the page this visit began on. */
type Way = { from?: string | null } | null

const bare = (hash: string) => hash.replace(/^#\/?/, '')

/**
 * Each page remembers where it was reached from, so an arrow that leads back there can be the browser's own Back.
 * Without this an arrow adds a page, and the browser's Back button then walks in a circle.
 */
export function watchWay(): () => void {
  const mark = (from: string | null) => {
    const state = history.state as Way
    if (state?.from === undefined) history.replaceState({ ...state, from }, '')
  }
  mark(null)
  const moved = (event: HashChangeEvent) => mark(bare(new URL(event.oldURL).hash))
  addEventListener('hashchange', moved)
  return () => removeEventListener('hashchange', moved)
}

/** Goes back to `to`, an address like `#/settings`: by the browser's Back if this page was reached from there, and by the address if not. */
export function goBack(to: string): void {
  const from = (history.state as Way)?.from
  if (typeof from === 'string' && from === bare(to)) history.back()
  else location.hash = to
}
