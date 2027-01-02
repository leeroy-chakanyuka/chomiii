// What the page needs to know to sit well in a hand. A phone is told by the width of the window and by
// what the finger can do (`pointer: coarse`, `hover: none`), never by the name of the device.
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'

/** One column: the list or a chat, never both. The same width the style sheet turns at. */
export const PHONE = '(max-width: 760px)'
/** A finger, not a mouse. */
export const TOUCH = '(pointer: coarse)'

export const matches = (query: string): boolean => typeof matchMedia !== 'undefined' && matchMedia(query).matches

/** Whether the window is like that right now. It follows a turn of the phone and a window being resized. */
export function useMedia(query: string): boolean {
  const [yes, setYes] = useState(() => matches(query))
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const list = matchMedia(query)
    const change = () => setYes(list.matches)
    change()
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [query])
  return yes
}

/** The room an element has inside its border, in the pixels the styles count in. Null until it has been measured. */
export function useSize(box: RefObject<HTMLElement>): { w: number; h: number } | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const w = element.clientWidth, h = element.clientHeight
      setSize(before => before && before.w === w && before.h === h ? before : { w, h })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [box])
  return size
}

/** A yes or a no was taken: where the phone can, the hand feels it. A computer and an iPhone feel nothing, and nothing depends on it. */
export function tick(): void {
  if (matches(TOUCH) && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(8)
}

/**
 * Tells the style sheet how much of the page the keyboard covers, as `--keyboard`.
 * Android makes the page shorter by itself (`interactive-widget=resizes-content`), and then this stays 0.
 * An iPhone lays the keyboard over the page: there the page is made shorter by this much, so the box to type in
 * and the last message stay in view and the top bar stays where it is.
 */
export function watchKeyboard(): () => void {
  const view = window.visualViewport
  if (!view) return () => {}
  const root = document.documentElement
  let frame = 0
  const measure = () => {
    frame = 0
    // Zoomed in with two fingers, the window also shows less than the page. That is not a keyboard.
    const zoomed = Math.abs(view.scale - 1) > 0.01
    const covered = zoomed ? 0 : Math.max(0, Math.round(window.innerHeight - view.height))
    // Anything under a row of keys is a toolbar moving, not a keyboard.
    root.style.setProperty('--keyboard', `${covered > 80 ? covered : 0}px`)
    // An iPhone slides the page up to show what is typed in. The page is short enough now, so it goes back.
    if (!zoomed && view.offsetTop > 0 && matches(TOUCH)) window.scrollTo(0, 0)
  }
  const soon = () => { if (!frame) frame = requestAnimationFrame(measure) }
  view.addEventListener('resize', soon)
  view.addEventListener('scroll', soon)
  measure()
  return () => {
    view.removeEventListener('resize', soon)
    view.removeEventListener('scroll', soon)
    if (frame) cancelAnimationFrame(frame)
    root.style.removeProperty('--keyboard')
  }
}
