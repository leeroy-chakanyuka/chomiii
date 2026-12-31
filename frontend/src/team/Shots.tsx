import { useEffect, useRef } from 'react'
import { Icon } from './parts'
import type { Picture } from './useShots'

/** One page your teammate picked for you: as wide as the record, with its number and what it shows underneath. */
export function Figure({ picture, number, onOpen }: { picture: Picture; /** Its place among the picked ones. Missing for a page nobody picked. */ number?: number; onOpen: () => void }) {
  return <figure className="figure">
    {picture.src
      ? <button type="button" className="figure-frame" aria-label={`See it larger: ${picture.caption}`} onClick={onOpen}><img src={picture.src} alt={`The page: ${picture.caption}`} draggable={false} /></button>
      : <div className="figure-frame"><p>Fetching this picture from your computer…</p></div>}
    <figcaption className="row"><span className="in-margin">{number ? `Fig. ${number}` : ''}</span><span className="in-body">{picture.caption}</span></figcaption>
  </figure>
}

/** Every picture of a job, one at a time, as large as the window allows. */
export function Viewer({ pictures, at, onAt, onClose }: { pictures: Picture[]; at: number; onAt: (seq: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const box = dialog.current
    if (box && !box.open && typeof box.showModal === 'function') box.showModal()
  }, [])
  const index = Math.max(0, pictures.findIndex(picture => picture.seq === at))
  const picture = pictures[index]
  const go = (by: number) => { const next = pictures[index + by]; if (next) onAt(next.seq) }
  return <dialog ref={dialog} className="viewer" aria-label="Pictures of the steps" onClose={onClose}
    onKeyDown={event => { if (event.key === 'ArrowLeft') go(-1); else if (event.key === 'ArrowRight') go(1) }}>
    <header>
      <p>{picture.caption}</p>
      <span>{index + 1} of {pictures.length}</span>
      <button type="button" className="icon-button" aria-label="Close the pictures" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="viewer-stage">
      {picture.src ? <img src={picture.src} alt={`The page: ${picture.caption}`} draggable={false} /> : <p role="status">Fetching this picture from your computer…</p>}
    </div>
    <nav aria-label="All pictures">
      <button type="button" className="outline-button" disabled={index === 0} onClick={() => go(-1)}>Back</button>
      <ul className="viewer-strip">
        {pictures.map(each => <li key={each.seq}><button type="button" className="shot" aria-current={each.seq === picture.seq} aria-label={`Picture: ${each.caption}`}
          onClick={() => onAt(each.seq)}>{each.src && <img src={each.src} alt="" draggable={false} />}</button></li>)}
      </ul>
      <button type="button" className="outline-button" disabled={index === pictures.length - 1} onClick={() => go(1)}>Next</button>
    </nav>
  </dialog>
}
