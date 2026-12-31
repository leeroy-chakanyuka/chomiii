import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import type { Bot } from './api'

/** A teammate's face: the three strokes of the name, in its own colour. */
export function Face({ bot, size = 40 }: { bot?: Pick<Bot, 'colour'>; size?: number }) {
  return <span className="face" data-colour={bot?.colour ?? 'slate'} style={{ width: size, height: size }} aria-hidden="true">
    <i /><i /><i />
  </span>
}

/** A side panel on a wide screen and a full page on a phone. */
export function Panel({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const before = document.activeElement
    close.current?.focus()
    // Back to the button that opened it, unless closing led somewhere else.
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus() }
  }, [])
  return <aside className={wide ? 'panel wide' : 'panel'} aria-label={title} onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !(event.target as HTMLElement).closest('.screen')) onClose()
  }}>
    <header><h2>{title}</h2><button ref={close} type="button" className="icon-button" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><Icon name="close" /></button></header>
    <div className="panel-body">{children}</div>
  </aside>
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactElement }) {
  const id = useId()
  return <div className="field"><label><span>{label}</span>{hint ? cloneElement(children, { 'aria-describedby': id }) : children}</label>{hint && <small id={id}>{hint}</small>}</div>
}

/** A button that asks once more in its own place before it does something that cannot be undone. */
export function Confirm({ label, name, question, yes, busy, onYes, quiet = false }: {
  label: string; name?: string; question: string; yes: string; busy: boolean; onYes: () => void; quiet?: boolean
}) {
  const [asking, setAsking] = useState(false)
  const no = useRef<HTMLButtonElement>(null)
  const ask = useRef<HTMLButtonElement>(null)
  const id = useId()
  const was = useRef(false)
  useEffect(() => {
    if (asking) no.current?.focus()
    else if (was.current) ask.current?.focus()
    was.current = asking
  }, [asking])
  if (!asking) return <button ref={ask} type="button" className={quiet ? 'text-button danger' : 'outline-button danger'} aria-label={name} disabled={busy} onClick={() => setAsking(true)}>{label}</button>
  return <div className="confirm" role="group" aria-labelledby={id} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setAsking(false) } }}>
    <p id={id}>{question}</p>
    <div className="row">
      <button ref={no} type="button" className="outline-button" aria-describedby={id} onClick={() => setAsking(false)}>Keep it</button>
      <button type="button" className="danger-button" disabled={busy} onClick={() => { setAsking(false); onYes() }}>{yes}</button>
    </div>
  </div>
}

const SHAPES = {
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  dots: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
  back: <path d="m15 5-7 7 7 7" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
}
export function Icon({ name, size = 20 }: { name: keyof typeof SHAPES; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SHAPES[name]}</svg>
}
