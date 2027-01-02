import { useEffect, useRef, useState } from 'react'
import { Field, Sheet } from './parts'
import { useAction } from './useAction'

/**
 * On a phone: what can be done with the chat on the screen, as a sheet from the bottom.
 * None of it is needed often, so it waits behind one button in the corner, and the list of chats stays a plain list.
 */
export function ChatMenu({ title, watch, files, onWatch, onFiles, onRename, onRemove, onClose }: {
  title: string; /** The live screen can be watched right now. */ watch: boolean; /** There is a computer with files on it. */ files: boolean
  onWatch: () => void; onFiles: () => void; onRename: (title: string) => Promise<void>; onRemove: () => Promise<void>; onClose: () => void
}) {
  const [doing, setDoing] = useState<'menu' | 'rename' | 'remove'>('menu')
  const [name, setName] = useState(title)
  const { busy, notice, run } = useAction()
  const leave = (then: () => void) => { onClose(); then() }
  // The phone's own Back button leaves the chat. The sheet goes with it.
  // One listener for as long as the sheet is up: the page is drawn again in the middle of that same change of address,
  // and a listener that was put there then would not hear it.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => { const left = () => close.current(); addEventListener('hashchange', left); return () => removeEventListener('hashchange', left) }, [])
  return <Sheet label={doing === 'remove' ? `Delete “${title}”?` : `This chat: ${title}`} onClose={onClose}>
    <div className="sheet-body">
      {doing === 'menu' ? <>
        <p className="sheet-name">{title}</p>
        <ul className="sheet-list">
          {watch && <li><button type="button" onClick={() => leave(onWatch)}>Watch the screen</button></li>}
          {files && <li><button type="button" onClick={() => leave(onFiles)}>Files</button></li>}
          <li><button type="button" onClick={() => setDoing('rename')}>Rename</button></li>
          <li><button type="button" className="danger" onClick={() => setDoing('remove')}>Delete</button></li>
        </ul>
        <button type="button" className="outline-button sheet-wide" onClick={onClose}>Close</button>
      </> : doing === 'rename' ? <form className="stack" onSubmit={event => {
        event.preventDefault()
        const next = name.trim()
        if (next) void run(async () => { if (next !== title) await onRename(next); onClose() })
      }}>
        <Field label="Name of this chat"><input autoFocus maxLength={80} value={name} enterKeyHint="done" autoComplete="off" onChange={event => setName(event.target.value)} /></Field>
        {notice}
        <div className="sheet-pair">
          <button type="button" className="outline-button" onClick={() => setDoing('menu')}>Cancel</button>
          <button type="submit" className="primary-button" disabled={busy || !name.trim()}>Save</button>
        </div>
      </form> : <div className="stack" role="group" aria-label={`Delete “${title}”?`}>
        <p className="sheet-name">{title}</p>
        <p className="sheet-ask">Delete this chat and everything in it?</p>
        {notice}
        <div className="sheet-pair">
          <button type="button" className="outline-button" autoFocus onClick={() => setDoing('menu')}>Keep it</button>
          <button type="button" className="danger-button" disabled={busy} onClick={() => void run(onRemove)}>Delete</button>
        </div>
      </div>}
    </div>
  </Sheet>
}
