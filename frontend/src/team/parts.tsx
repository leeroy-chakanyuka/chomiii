import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import type { Bot } from './api'
import { PHONE, useMedia } from './phone'

/** A teammate's face: the three strokes of the name, in its own colour. */
export function Face({ bot, size = 40 }: { bot?: Pick<Bot, 'colour'>; size?: number }) {
  return <span className="face" data-colour={bot?.colour ?? 'slate'} style={{ width: size, height: size }} aria-hidden="true">
    <i /><i /><i />
  </span>
}

/**
 * A sheet that comes up from the bottom of a phone, over the page. It is a real dialog: the button in it closes it,
 * and so do a tap on the page behind it and Esc.
 */
export function Sheet({ label, onClose, children, className = 'sheet', onCancel }: {
  label: string; onClose: () => void; children: ReactNode; className?: string; /** Esc was pressed. Stop it to keep the sheet open. */ onCancel?: (event: { preventDefault: () => void }) => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const sheet = box.current
    if (!sheet || sheet.open || typeof sheet.showModal !== 'function') return
    sheet.showModal()
    // The sheet itself has the focus, not the first thing in it: no button looks pressed, and no keyboard comes up.
    sheet.focus()
  }, [])
  // The dialog fills nothing but its own box, so a press that lands on the dialog itself landed on the page behind.
  return <dialog ref={box} className={className} aria-label={label} tabIndex={-1} onClose={onClose} onCancel={onCancel}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>{children}</dialog>
}

/** A side panel on a wide screen. On a phone, a sheet from the bottom with its Done button under the thumb. */
export function Panel({ title, onClose, children, wide = false, short = false }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; /** On a phone, only as tall as what is in it. */ short?: boolean
}) {
  const close = useRef<HTMLButtonElement>(null)
  const phone = useMedia(PHONE)
  useEffect(() => {
    const before = document.activeElement
    // On a phone the sheet starts at its first line, as it is read. Done waits at the bottom.
    if (!phone) close.current?.focus()
    // Back to the button that opened it, unless closing led somewhere else.
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus() }
  }, [phone])
  if (phone) return <Sheet label={title} className={short ? 'panel sheet' : 'panel sheet tall'} onClose={onClose}
    // Esc belongs to the page in the live browser while that has the focus.
    onCancel={event => { if (document.activeElement?.closest('.screen')) event.preventDefault() }}>
    <header><h2>{title}</h2></header>
    <div className="panel-body">{children}</div>
    <footer><button ref={close} type="button" className="outline-button" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}>Done</button></footer>
  </Sheet>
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
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  back: <path d="m15 5-7 7 7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  down: <path d="m6 9 6 6 6-6" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  // What a question is about: a meeting, an email, a message to someone, something to buy.
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2" /><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" /></>,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4.5 8 7.5 5.5L19.5 8" /></>,
  chat: <path d="M6 5h12a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 17h-6.5L7 20.5V17H6a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 6 5Z" />,
  bag: <><path d="M6 8.5h12l1 10.4a1.5 1.5 0 0 1-1.5 1.6h-11A1.5 1.5 0 0 1 5 18.9Z" /><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" /></>,
  // What is not a chat: the files on the computer, and the settings.
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h3.7l2 2.5h7.3a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />,
  sliders: <><path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20" /><circle cx="15" cy="8" r="2.5" /><circle cx="9" cy="16" r="2.5" /></>,
  // Things to ask for: moving a day around, something that comes back every morning.
  swap: <path d="M4 8.5h15.5L16 5M20 15.5H4.5L8 19" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  // The sections of settings: the model, what is connected, what is remembered, the account, the teammates.
  chip: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5" /></>,
  plug: <><path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.5a5.5 5.5 0 0 1-11 0Z" /><path d="M12 16.5v4" /></>,
  bookmark: <path d="M7.5 4.5h9a1 1 0 0 1 1 1V20L12 16l-5.5 4V5.5a1 1 0 0 1 1-1Z" />,
  person: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5a7 7 0 0 1 14 0" /></>,
  people: <><circle cx="9.5" cy="9" r="3" /><path d="M3.5 19a6 6 0 0 1 12 0M15.5 6.2a3 3 0 0 1 0 5.6M18 14.6a6 6 0 0 1 2.5 4.4" /></>,
  // The list at the side: a panel with its left side marked.
  side: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15" /></>,
}
export type IconName = keyof typeof SHAPES
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SHAPES[name]}</svg>
}

const TICKS = {
  /** Done. */
  done: <path d="m3.5 8.5 3 3 6-7" />,
  /** Being done right now: the one thing on the page that moves. */
  now: <><circle cx="8" cy="8" r="5.5" className="tick-track" /><path d="M8 2.5A5.5 5.5 0 0 1 13.5 8" /></>,
  /** Not started yet. */
  next: <circle cx="8" cy="8" r="2.5" />,
  /** Left undone, because the owner said no. */
  no: <path d="M4 8h8" />,
  failed: <path d="m4.5 4.5 7 7m0-7-7 7" />,
  stopped: <rect x="5" y="5" width="6" height="6" rx="1" fill="currentColor" stroke="none" />,
  /** Waiting for the owner. */
  ask: <path d="M8 2.5 13.5 8 8 13.5 2.5 8Z" fill="currentColor" stroke="none" />,
}
export type TickKind = keyof typeof TICKS
/** The small mark in the margin of a record. It always stands next to words that say the same. */
export function Tick({ kind, fresh = false }: { kind: TickKind; /** It just changed, so it may show that. */ fresh?: boolean }) {
  return <svg className={fresh ? 'tick fresh' : 'tick'} data-kind={kind} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TICKS[kind]}</svg>
}
