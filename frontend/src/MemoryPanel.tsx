import { useEffect, useRef, useState } from 'react'
import { addMemory, approveMemory, approveMemoryReplacing, clearMemories, listMemories, removeMemory, updateMemory, type PersonalMemory } from './memoryApi'
import { Confirm, Field } from './team/parts'

const errorText = (error: unknown) => error instanceof Error ? error.message : 'That did not work.'

function where(item: PersonalMemory): string {
  if (item.status === 'suggested') return 'chomiii is not sure about this one. Is it right?'
  if (item.status === 'superseded') return 'Old. Something newer took its place.'
  return `${item.source === 'user_explicit' ? 'You added this' : 'From a chat'}, ${new Date(item.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'long' })}`
}

/** What chomiii remembers. A section of Settings. */
export function MemoryPanel() {
  const [items, setItems] = useState<PersonalMemory[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [content, setContent] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [replacing, setReplacing] = useState<{ id: string; old: string } | null>(null)
  const loadVersion = useRef(0)

  useEffect(() => {
    const version = loadVersion
    void load()
    return () => { version.current++ }
  }, [])

  async function load() {
    const version = ++loadVersion.current
    setLoadError('')
    setLoading(true)
    try {
      const found = await listMemories()
      if (version === loadVersion.current) setItems(found)
    } catch (reason) {
      if (version === loadVersion.current) setLoadError(errorText(reason))
    } finally {
      if (version === loadVersion.current) setLoading(false)
    }
  }

  async function run(action: () => Promise<void>) {
    if (working) return
    setWorking(true)
    setError('')
    try { await action() } catch (reason) { setError(errorText(reason)) } finally { setWorking(false) }
  }
  const swap = (saved: PersonalMemory) => setItems(previous => previous.map(item => item.id === saved.id ? saved : item))
  const unknown = loading || loadError !== ''

  return <div className="stack">
    <p>chomiii remembers small things about you, so you do not have to say them twice. Every chat can use them. It picks some up by itself, and you can add your own.</p>
    <form className="stack" onSubmit={event => {
      event.preventDefault()
      if (unknown || !content.trim()) return
      void run(async () => { const saved = await addMemory(content.trim()); setItems(previous => [saved, ...previous]); setContent('') })
    }}>
      <Field label="What should chomiii remember?" hint="Do not put passwords or card numbers here.">
        <textarea rows={2} maxLength={500} value={content} onChange={event => setContent(event.target.value)} placeholder="My usual shopping includes oats and milk." disabled={working} /></Field>
      <button type="submit" className="primary-button" disabled={working || unknown || !content.trim()}>Remember this</button>
    </form>
    {error && <p role="alert" className="error">{error}</p>}
    {loading ? <p className="quiet-note">Loading…</p> : loadError ? <>
      <p role="alert" className="error">{loadError}</p>
      <button type="button" className="outline-button" onClick={() => void load()}>Try again</button>
    </> : items.length === 0 ? <p className="quiet-note">Nothing yet.</p>
      : <ul className="rows memories">{items.map(item => <li key={item.id} data-status={item.status}>
        {editing?.id === item.id ? <form className="stack" onSubmit={event => {
          event.preventDefault()
          if (editing.text.trim()) void run(async () => { swap(await updateMemory(item.id, editing.text.trim())); setEditing(null) })
        }}>
          <textarea autoFocus rows={2} aria-label="Change this memory" value={editing.text} maxLength={500} disabled={working} onChange={event => setEditing({ id: item.id, text: event.target.value })} />
          <div className="row"><button type="button" className="text-button" disabled={working} onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="outline-button" disabled={working || !editing.text.trim()}>Save</button></div>
        </form> : <>
          <p>{item.content}</p>
          <small>{where(item)}</small>
          <div className="row start">
            {item.status === 'suggested' && <button type="button" className="outline-button" disabled={working} onClick={() => void run(async () => swap(await approveMemory(item.id)))}>Yes, keep it</button>}
            {item.status === 'suggested' && items.some(other => other.status === 'active') &&
              <button type="button" className="text-button" disabled={working} onClick={() => setReplacing({ id: item.id, old: '' })}>It replaces an older one</button>}
            {item.status !== 'suggested' && <button type="button" className="text-button" disabled={working} aria-label={`Change “${item.content}”`} onClick={() => setEditing({ id: item.id, text: item.content })}>Change</button>}
            <button type="button" className="text-button danger" disabled={working} aria-label={item.status === 'suggested' ? `No, forget “${item.content}”` : `Forget “${item.content}”`}
              onClick={() => void run(async () => { await removeMemory(item.id); setItems(previous => previous.filter(other => other.id !== item.id)) })}>{item.status === 'suggested' ? 'No, forget it' : 'Forget'}</button>
          </div>
          {replacing?.id === item.id && <div className="stack">
            <Field label="Which one does it replace?">
              <select value={replacing.old} disabled={working} onChange={event => setReplacing({ id: item.id, old: event.target.value })}>
                <option value="">Choose one</option>
                {items.filter(other => other.status === 'active').map(other => <option key={other.id} value={other.id}>{other.content}</option>)}
              </select></Field>
            <div className="row"><button type="button" className="text-button" disabled={working} onClick={() => setReplacing(null)}>Cancel</button>
              <button type="button" className="outline-button" disabled={working || !replacing.old} onClick={() => void run(async () => {
                const saved = await approveMemoryReplacing(item.id, replacing.old)
                setItems(previous => previous.map(other => other.id === item.id ? saved : other.id === replacing.old ? { ...other, status: 'superseded' } : other))
                setReplacing(null)
              })}>Replace it</button></div>
          </div>}
        </>}
      </li>)}</ul>}
    {!unknown && items.length > 0 && <Confirm label="Forget everything" question="Forget all of these? You cannot undo it." yes="Forget everything" busy={working}
      onYes={() => void run(async () => { await clearMemories(); setItems([]) })} />}
    <p className="quiet-note">chomiii sends the ones that help to the model you picked, so it can answer you. Forgetting one here does not take back what was already sent. chomiii can also get things wrong, so have a look now and then.</p>
  </div>
}
