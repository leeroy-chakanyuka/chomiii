import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { team } from './api'
import { Icon, Panel } from './parts'
import { TOUCH, useMedia } from './phone'

interface Shot { image: string; url: string; width: number; height: number }
const KEYS = new Set(['Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

/** The browser a chat is using, live. Click and type in it as if it were yours. */
export function Screen({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const [shot, setShot] = useState<Shot | null>(null)
  const [error, setError] = useState('')
  const [address, setAddress] = useState('')
  const [typing, setTyping] = useState('')
  const again = useRef<() => void>(() => {})
  const typed = useRef('')
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const touch = useMedia(TOUCH)
  // On a phone the screen is a window on the page, larger than the phone, so a box in it can be read and tapped.
  // It opens on the middle and slides sideways.
  const frame = useRef<HTMLDivElement>(null)
  const there = !!shot
  useLayoutEffect(() => { const box = frame.current; if (box && there) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2 }, [there])

  useEffect(() => {
    let over = false
    let wait: ReturnType<typeof setTimeout>
    const look = async () => {
      if (over) return
      try {
        if (!document.hidden) { setShot(await team.ask<Shot>('screen', { threadId })); setError('') }
        wait = setTimeout(() => void look(), 1_000)
      } catch (failed) {
        setError(failed instanceof Error ? failed.message : 'The screen is not available.')
        wait = setTimeout(() => void look(), 4_000)
      }
    }
    again.current = () => { clearTimeout(wait); wait = setTimeout(() => void look(), 120) }
    void look()
    return () => { over = true; clearTimeout(wait) }
  }, [threadId])

  // One after the other, so quick typing arrives in the right order.
  const send = useCallback((input: object) => {
    queue.current = queue.current.then(() => team.ask('input', { threadId, input })).then(() => again.current(),
      failed => setError(failed instanceof Error ? failed.message : 'That did not arrive.'))
  }, [threadId])
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (typed.current) send({ type: 'text', text: typed.current })
    typed.current = ''
  }, [send])

  return <Panel title="chomiii’s browser" wide onClose={onClose}>
    <form className="address" onSubmit={event => { event.preventDefault(); if (address.trim()) send({ type: 'goto', url: address.trim() }); setAddress('') }}>
      <button type="button" className="outline-button" aria-label="Go back a page" onClick={() => send({ type: 'back' })}><Icon name="back" /></button>
      <input aria-label="Web address" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" placeholder={shot?.url && shot.url !== 'about:blank' ? shot.url : 'Type a web address'} value={address} onChange={event => setAddress(event.target.value)} />
      <button type="submit" className="outline-button" disabled={!address.trim()}>Go</button>
    </form>
    <div className="screen" ref={frame} tabIndex={0} role="application" aria-label="Live browser. Click it, then type. Press Shift and Tab together to leave it."
      onKeyDown={event => {
        if (event.ctrlKey || event.metaKey || event.altKey || (event.key === 'Tab' && event.shiftKey)) return
        if (KEYS.has(event.key)) { event.preventDefault(); flush(); send({ type: 'key', key: event.key }) }
        else if (event.key.length === 1) { event.preventDefault(); typed.current += event.key; clearTimeout(timer.current); timer.current = setTimeout(flush, 180) }
      }}
      onPaste={event => { event.preventDefault(); flush(); send({ type: 'text', text: event.clipboardData.getData('text') }) }}>
      {shot ? <img src={`data:image/jpeg;base64,${shot.image}`} alt="" draggable={false}
        onWheel={event => { clearTimeout(timer.current); const dy = event.deltaY; timer.current = setTimeout(() => send({ type: 'scroll', dy: Math.sign(dy) * 500 }), 90) }}
        onClick={event => {
          const box = event.currentTarget.getBoundingClientRect()
          flush()
          send({ type: 'click', x: Math.round((event.clientX - box.left) / box.width * shot.width), y: Math.round((event.clientY - box.top) / box.height * shot.height) })
        }} /> : <p>{error || 'Opening the browser…'}</p>}
    </div>
    {shot && error && <p role="alert" className="error">{error}</p>}
    <form className="address" onSubmit={event => { event.preventDefault(); if (typing) send({ type: 'text', text: typing }); setTyping('') }}>
      <input aria-label="Type into the page" placeholder={touch ? 'Tap a box, then type here' : 'On a phone: tap a box above, then type here'} value={typing} onChange={event => setTyping(event.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="send" />
      <button type="submit" className="outline-button" disabled={!typing}>Type it</button>
      <button type="button" className="outline-button" onClick={() => send({ type: 'key', key: 'Enter' })}>Enter</button>
      <button type="button" className="outline-button" onClick={() => send({ type: 'scroll', dy: 500 })}>Scroll</button>
    </form>
    <p className="quiet-note">What you type goes straight to your computer. It is not saved or shown in the chat.</p>
  </Panel>
}
