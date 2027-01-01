import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './parts'
import type { Picture } from './useShots'

/**
 * One page your teammate picked for you: as wide as the record, with its number and what it shows underneath.
 * A whole page is too small to read in the width of a phone. There the frame is a window on the page, larger than the phone:
 * it opens on the middle, slides sideways under a finger, and the rule under it shows which part is in view.
 */
export function Figure({ picture, number, onOpen }: { picture: Picture; /** Its place among the picked ones. Missing for a page nobody picked. */ number?: number; onOpen: () => void }) {
  const pan = useRef<HTMLDivElement>(null)
  const part = useRef<HTMLElement>(null)
  /** A finger has moved the page, so it is left where it was put. */
  const moved = useRef(false)
  const here = !!picture.src
  useLayoutEffect(() => {
    const box = pan.current
    if (!box || !here) return
    const centre = () => { if (!moved.current) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2 }
    centre()
    if (typeof ResizeObserver === 'undefined') return
    const sized = new ResizeObserver(centre)
    sized.observe(box)
    return () => sized.disconnect()
  }, [here])
  /** The part of the rule that stands for what is in view. It moves only by `transform`. */
  const mark = () => { const box = pan.current; if (box && part.current) part.current.style.transform = `translateX(${box.scrollLeft / box.clientWidth * 100}%)` }
  useLayoutEffect(mark)
  return <figure className="figure">
    <div className="figure-pan" ref={pan} onScroll={mark} onTouchStart={() => { moved.current = true }}>
      {picture.src
        ? <button type="button" className="figure-frame" aria-label={`See it larger: ${picture.caption}`} onClick={onOpen}><img src={picture.src} alt={`The page: ${picture.caption}`} draggable={false} decoding="async" /></button>
        : <div className="figure-frame"><p>Fetching this picture from your computer…</p></div>}
    </div>
    {here && <span className="figure-where" aria-hidden="true"><i ref={part} /></span>}
    <figcaption className="row"><span className="in-margin">{number ? `Fig. ${number}` : ''}</span><span className="in-body">{picture.caption}</span></figcaption>
  </figure>
}

/**
 * Every picture of a job, one at a time, as large as the window allows.
 * The pictures stand side by side in a row that snaps: a swipe goes to the next one, and so do Back, Next, the arrow keys
 * and the strip.
 */
export function Viewer({ pictures, at, by, onAt, onClose }: { pictures: Picture[]; at: number; /** Who picked the picked ones. */ by: string; onAt: (seq: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLUListElement>(null)
  /** Full size: every dot of the page, to scroll around in. Otherwise the whole page fits the window. */
  const [full, setFull] = useState(false)
  /** The picture changed because the row was swiped, so the row is already where it should be. */
  const byHand = useRef(false)
  const first = useRef(true)
  const index = Math.max(0, pictures.findIndex(picture => picture.seq === at))
  const picture = pictures[index]
  /** The picture in view, for what is done a moment after it changed. */
  const seen = useRef(index)
  seen.current = index
  const go = (to: number) => { const next = pictures[Math.min(pictures.length - 1, Math.max(0, to))]; if (next) onAt(next.seq) }

  const stageAt = (place: number) => track.current?.children[place]?.firstElementChild as HTMLElement | null | undefined
  /** A page keeps what matters in the middle and at the top, so that is where a picture stands until it is moved. */
  const rest = (stage: HTMLElement) => { stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2; stage.scrollTop = 0 }
  /** Every picture but the one in view goes back to where it stands by itself, so the next one is never found half way down. */
  const tidy = (also = false) => { [...track.current?.children ?? []].forEach((slide, place) => { const stage = slide.firstElementChild as HTMLElement | null; if (stage && (also || place !== seen.current)) rest(stage) }) }

  useLayoutEffect(() => {
    const box = dialog.current
    if (box && !box.open && typeof box.showModal === 'function') box.showModal()
  }, [])
  // Fit or full size was chosen: every picture takes that size.
  useLayoutEffect(() => {
    tidy(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full])
  // Another picture was chosen with a button or a key: the row goes there at once, and the picture shows that it changed.
  useLayoutEffect(() => {
    const row = track.current
    if (!row) return
    if (byHand.current) { byHand.current = false; return }
    row.scrollLeft = index * row.clientWidth
    tidy()
    if (first.current) { first.current = false; return }
    const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!calm) stageAt(index)?.querySelector('img')?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])
  useEffect(() => { strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [at])

  // A swipe: the row moves by itself and snaps. The picture nearest the middle is the one in view.
  const still = useRef<ReturnType<typeof setTimeout>>()
  const swiped = () => {
    const row = track.current
    if (!row || !row.clientWidth) return
    const place = Math.round(row.scrollLeft / row.clientWidth)
    if (place !== index && pictures[place]) { byHand.current = true; onAt(pictures[place].seq) }
    clearTimeout(still.current)
    still.current = setTimeout(() => tidy(), 160)
  }
  useEffect(() => () => clearTimeout(still.current), [])

  return <dialog ref={dialog} className="viewer" data-full={full || undefined} aria-label="Pictures of the steps" onClose={onClose}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft') go(index - 1)
      else if (event.key === 'ArrowRight') go(index + 1)
      else if (event.key === 'Home') go(0)
      else if (event.key === 'End') go(pictures.length - 1)
    }}>
    <header>
      <span className="viewer-count">{index + 1} of {pictures.length}</span>
      <p>{picture.caption}{picture.picked && <small>Picked by {by}</small>}</p>
      <button type="button" className="outline-button" aria-pressed={full} onClick={() => setFull(!full)}>{full ? 'Fit to window' : 'Full size'}</button>
      <button type="button" className="icon-button" aria-label="Close the pictures" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="viewer-body">
      <button type="button" className="viewer-turn" aria-label="Back" disabled={index === 0} onClick={() => go(index - 1)}><Icon name="back" size={24} /></button>
      <div className="viewer-track" ref={track} onScroll={swiped}>
        {pictures.map((each, place) => <div key={each.seq} className="viewer-slide" aria-hidden={place !== index}>
          <div className="viewer-stage">
            {each.src ? <img src={each.src} alt={`The page: ${each.caption}`} draggable={false} decoding="async" onClick={() => setFull(!full)}
              // It can only be measured once it is here.
              onLoad={event => { const stage = event.currentTarget.parentElement; if (stage) rest(stage) }} />
              : <p role="status">Fetching this picture from your computer…</p>}
          </div>
        </div>)}
      </div>
      <button type="button" className="viewer-turn" aria-label="Next" disabled={index === pictures.length - 1} onClick={() => go(index + 1)}><Icon name="next" size={24} /></button>
    </div>
    <nav aria-label="All pictures">
      <ul className="viewer-strip" ref={strip}>
        {pictures.map((each, place) => <li key={each.seq}><button type="button" className="shot" aria-current={each.seq === picture.seq} aria-label={`Picture: ${each.caption}`} title={each.caption}
          onClick={() => onAt(each.seq)}><span className="shot-page">{each.src && <img src={each.src} alt="" draggable={false} decoding="async" />}</span>
          <span className="shot-name"><span>{place + 1}</span>{each.picked && <span>Picked</span>}</span></button></li>)}
      </ul>
      <p className="viewer-keys" aria-hidden="true">Arrow keys to move, Esc to close</p>
    </nav>
  </dialog>
}
