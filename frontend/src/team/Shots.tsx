import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './parts'
import { PHONE, TOUCH, matches, useMedia, useSize } from './phone'
import { placeIn, useContentBox } from './trim'
import type { Picture } from './useShots'

/** A place in a picture: 0 to 1 across, 0 to 1 down. */
export interface Point { x: number; y: number }

/**
 * One page your teammate picked for you: as wide as the column it stands in, with its number and what it shows underneath.
 * A whole page in that width is too small to read, so the page's empty margins are left out and what it holds fills
 * the frame. Nothing slides. The frame has its size from the start, so nothing moves when the picture comes from your computer.
 */
export function Figure({ picture, number, onOpen }: {
  picture: Picture; /** Its place among the picked ones. Missing for a page nobody picked. */ number?: number
  /** Open it in the viewer. A tap with a finger also says where in the page to look. */ onOpen: (at?: Point) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const size = useSize(frame)
  const box = useContentBox(picture.src)
  const view = box && size?.w && size.h ? placeIn(box, size.w, size.h) : null
  // Where the room cannot be measured, the whole page is shown in the frame.
  const plain = typeof ResizeObserver === 'undefined'
  return <figure className="figure">
    <div className="row"><span className="in-margin" /><div className="in-body">
      <div className="figure-frame" ref={frame}>
        {picture.src && (view || plain)
          ? <button type="button" aria-label={`See it larger: ${picture.caption}`} onClick={event => {
            const page = event.currentTarget.querySelector('img')?.getBoundingClientRect()
            // Pressed with a finger on a page shown close up: that spot is what to read. From the keyboard there is no such place.
            if (view?.close && page && event.detail > 0 && matches(TOUCH)) onOpen({ x: (event.clientX - page.left) / page.width, y: (event.clientY - page.top) / page.height })
            else onOpen()
          }}><img src={picture.src} alt={`The page: ${picture.caption}`} draggable={false} decoding="async"
            style={view ? { width: view.width, height: view.height, left: -view.left, top: -view.top } : undefined} data-whole={view ? undefined : ''} /></button>
          : <p>Fetching this picture from your computer…</p>}
      </div>
    </div></div>
    <figcaption className="row"><span className="in-margin">{number ? `Fig. ${number}` : ''}</span><span className="in-body">{picture.caption}</span></figcaption>
  </figure>
}

/** The other picked pages, small, under the one that stands large. Each opens the viewer at itself. What follows them stands beside them. */
export function Strip({ pictures, number, onOpen, children }: {
  pictures: Picture[]; number: (seq: number) => number | undefined; onOpen: (seq: number) => void; children?: ReactNode
}) {
  if (!pictures.length && !children) return null
  return <div className="row figure-more"><span className="in-margin" /><div className="in-body">
    {pictures.length > 0 && <ul className="figure-strip">{pictures.map(picture => <li key={picture.seq}>
      <button type="button" className="shot" aria-label={`See Fig. ${number(picture.seq) ?? ''}: ${picture.caption}`} onClick={() => onOpen(picture.seq)}>
        <span className="shot-page">{picture.src && <img src={picture.src} alt="" draggable={false} decoding="async" />}</span>
        <span className="shot-name">Fig. {number(picture.seq)}</span>
      </button>
    </li>)}</ul>}
    {children}
  </div></div>
}

const far = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
const between = (touches: TouchList) => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 })

/** How wide a page is when it is as tall as its window, and how wide the window is, both without the edge around the page. */
function room(stage: HTMLElement, page: HTMLImageElement) {
  const edge = getComputedStyle(stage)
  return { tall: (stage.clientHeight - parseFloat(edge.paddingTop) * 2) * page.naturalWidth / page.naturalHeight, wide: stage.clientWidth - parseFloat(edge.paddingLeft) * 2 }
}
/** The whole page in the window. */
function whole(stage: HTMLElement, page: HTMLImageElement) { const { tall, wide } = room(stage, page); return Math.min(page.naturalWidth, wide, tall) }
/**
 * How wide the page is when it is shown large. With a mouse that is every dot of it. Under a finger, a page at full size is
 * three phones wide and is moved two ways at once, so there it fills the window in one direction and slides in the other.
 * Two fingers still make it any size.
 */
function large(stage: HTMLElement, page: HTMLImageElement) {
  if (!matches(TOUCH)) return page.naturalWidth
  const { tall, wide } = room(stage, page), fills = Math.max(tall, wide)
  return fills >= whole(stage, page) * 1.2 && fills < page.naturalWidth ? fills : page.naturalWidth
}

/**
 * Every picture of a job, one at a time, as large as the window allows.
 * The pictures stand side by side in a row that snaps: a swipe goes to the next one, and so do Back, Next, the arrow keys
 * and the strip. A tap on a picture shows it large at that place, a drag moves it, and two fingers make it any size between.
 */
export function Viewer({ pictures, at, by, start, onAt, onClose }: {
  pictures: Picture[]; at: number; /** Who picked the picked ones. */ by: string
  /** Open at full size on this place of the picture, as when it was tapped in the record on a phone. */ start?: Point | null
  onAt: (seq: number) => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLUListElement>(null)
  /**
   * Large: the page to move around in. Otherwise the whole page fits the window.
   * A whole page across an upright phone is too small to read, so there the viewer opens large, however it was opened.
   */
  const [full, setFull] = useState(() => !!start || (matches(PHONE) && matches(TOUCH) && matches('(orientation: portrait)')))
  const touch = useMedia(TOUCH)
  /** The latest of it, for what is done by a picture that arrives later. */
  const shown = useRef(full)
  shown.current = full
  /**
   * Where the picture in view was asked to stand: this place of it, under this place of the window.
   * It is kept until another picture is in view, so standing there can be done again after anything that lays the picture out anew.
   */
  const aim = useRef<(Point & { left?: number; top?: number }) | null>(start ?? null)
  /** The picture changed because the row was swiped, so the row is already where it should be. */
  const byHand = useRef(false)
  const pinching = useRef(false)
  const first = useRef(true)
  const index = Math.max(0, pictures.findIndex(picture => picture.seq === at))
  const picture = pictures[index]
  /** The picture in view, for what is done a moment after it changed. */
  const seen = useRef(index)
  if (seen.current !== index) aim.current = null
  seen.current = index
  const go = (to: number) => { const next = pictures[Math.min(pictures.length - 1, Math.max(0, to))]; if (next) onAt(next.seq) }

  const stageAt = (place: number) => track.current?.children[place]?.firstElementChild as HTMLElement | null | undefined
  /** A page keeps what matters in the middle and at the top, so that is where a picture stands until it is moved. */
  const rest = (stage: HTMLElement) => { stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2; stage.scrollTop = 0 }
  /** The picture takes the size of the way it is shown, and loses a size that two fingers gave it. */
  const plain = (stage: HTMLElement) => {
    const page = stage.querySelector('img')
    if (!page) return
    const wide = shown.current && page.naturalWidth ? large(stage, page) : 0
    // Every dot of it needs no width: that is the size a picture has by itself.
    page.style.width = wide && wide < page.naturalWidth ? `${wide}px` : ''
  }
  /** Puts the picture on the screen where it was asked to be looked at, once it is there to be measured. */
  const stand = () => {
    const stage = stageAt(seen.current), page = stage?.querySelector('img'), wish = aim.current
    if (!stage || !wish || !page) return
    if (!page.complete || !page.naturalWidth) { page.addEventListener('load', stand, { once: true }); return }
    const box = stage.getBoundingClientRect(), now = page.getBoundingClientRect()
    stage.scrollLeft += now.left + wish.x * now.width - (wish.left ?? box.left + box.width / 2)
    stage.scrollTop += now.top + wish.y * now.height - (wish.top ?? box.top + box.height * .4)
  }
  /** Every picture but the one in view goes back to where it stands by itself, so the next one is never found half way down. */
  const tidy = (also = false) => { [...track.current?.children ?? []].forEach((slide, place) => { const stage = slide.firstElementChild as HTMLElement | null; if (stage && (also || place !== seen.current)) { plain(stage); rest(stage) } }) }

  useLayoutEffect(() => {
    const box = dialog.current
    if (box && !box.open && typeof box.showModal === 'function') box.showModal()
  }, [])
  // Fit or full size was chosen: every picture takes that size. The one in view stands where it was pressed.
  useLayoutEffect(() => {
    if (pinching.current) return
    tidy(true)
    stand()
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

  /** Fit or full size, by the button or by a press on the picture. A press keeps what was pressed under the finger. */
  const size = (to: boolean, press?: { clientX: number; clientY: number }) => {
    const page = stageAt(seen.current)?.querySelector('img')?.getBoundingClientRect()
    aim.current = to && press && page ? { x: (press.clientX - page.left) / page.width, y: (press.clientY - page.top) / page.height, left: press.clientX, top: press.clientY } : null
    if (to === full) { tidy(true); stand() } else setFull(to)
  }

  // Two fingers: the picture takes any size between the whole page and twice full size, and what is between the fingers stays there.
  useEffect(() => {
    const row = track.current
    if (!row) return
    let held: { stage: HTMLElement; page: HTMLImageElement; wide: number; apart: number; x: number; y: number; least: number; most: number } | null = null
    const begin = (event: TouchEvent) => {
      if (event.touches.length !== 2) return
      const stage = stageAt(seen.current), page = stage?.querySelector('img')
      if (!stage || !page || !page.naturalWidth) return
      const now = page.getBoundingClientRect(), mid = between(event.touches)
      const least = whole(stage, page)
      aim.current = null
      held = { stage, page, wide: now.width, apart: far(event.touches) || 1, x: (mid.x - now.left) / now.width, y: (mid.y - now.top) / now.height, least, most: page.naturalWidth * 2 }
      pinching.current = true
      // The picture keeps the size it has while the page changes from "fits" to "any size".
      page.style.width = `${now.width}px`
      setFull(true)
    }
    const move = (event: TouchEvent) => {
      if (!held || event.touches.length !== 2) return
      if (event.cancelable) event.preventDefault()
      const { stage, page } = held, mid = between(event.touches)
      page.style.width = `${Math.min(held.most, Math.max(held.least, held.wide * far(event.touches) / held.apart))}px`
      const now = page.getBoundingClientRect()
      stage.scrollLeft += now.left + held.x * now.width - mid.x
      stage.scrollTop += now.top + held.y * now.height - mid.y
    }
    const end = (event: TouchEvent) => {
      if (!held || event.touches.length > 1) return
      const small = held.page.getBoundingClientRect().width <= held.least * 1.05
      held = null
      pinching.current = false
      // Pinched back to the whole page: it is the whole page again, for every picture.
      if (small) setFull(false)
      else tidy()
    }
    row.addEventListener('touchstart', begin, { passive: true })
    row.addEventListener('touchmove', move, { passive: false })
    row.addEventListener('touchend', end)
    row.addEventListener('touchcancel', end)
    return () => { row.removeEventListener('touchstart', begin); row.removeEventListener('touchmove', move); row.removeEventListener('touchend', end); row.removeEventListener('touchcancel', end) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <dialog ref={dialog} className="viewer" data-full={full || undefined} aria-label="Pictures of the steps" onClose={onClose}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft') go(index - 1)
      else if (event.key === 'ArrowRight') go(index + 1)
      else if (event.key === 'Home') go(0)
      else if (event.key === 'End') go(pictures.length - 1)
    }}>
    <span className="viewer-count">{index + 1} of {pictures.length}</span>
    <p className="viewer-says">{picture.caption}{picture.picked && <small>Picked by {by}</small>}</p>
    <button type="button" className="outline-button viewer-size" aria-pressed={full} onClick={() => size(!full)}>{full ? 'Whole page' : touch ? 'Zoom in' : 'Full size'}</button>
    <button type="button" className="icon-button viewer-close" aria-label="Close the pictures" onClick={onClose}><Icon name="close" /></button>
    <button type="button" className="viewer-turn" data-way="back" aria-label="Back" disabled={index === 0} onClick={() => go(index - 1)}><Icon name="back" size={24} /></button>
    <div className="viewer-track" ref={track} onScroll={swiped}>
      {pictures.map((each, place) => <div key={each.seq} className="viewer-slide" aria-hidden={place !== index}>
        <div className="viewer-stage">
          {each.src ? <img src={each.src} alt={`The page: ${each.caption}`} draggable={false} decoding="async" onClick={event => size(!full, event)}
            // It can only be measured once it is here. The one in view may be waiting to stand where it was pressed.
            onLoad={event => { const stage = event.currentTarget.parentElement; if (stage && !pinching.current) { plain(stage); if (place !== seen.current || !aim.current) rest(stage) } }} />
            : <p role="status">Fetching this picture from your computer…</p>}
        </div>
      </div>)}
    </div>
    <button type="button" className="viewer-turn" data-way="next" aria-label="Next" disabled={index === pictures.length - 1} onClick={() => go(index + 1)}><Icon name="next" size={24} /></button>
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
