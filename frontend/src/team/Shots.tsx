import { useEffect, useRef, useState } from 'react'
import type { JobRun } from './api'
import { Icon } from './parts'
import { useShots, type Picture } from './useShots'

/** The pages your teammate picked for you, full size in the chat. Every other picture is one tap away. */
export function Shots({ job, online }: { job: JobRun; online: boolean }) {
  const { box, expected, pictures, all } = useShots(job, online)
  const [open, setOpen] = useState<number | null>(null)
  if (!expected) return null
  const ready = pictures.filter(picture => picture.src)
  const picked = ready.filter(picture => picture.picked)
  // Nothing was picked: the newest page is the one worth seeing.
  const shown = picked.length ? picked : ready.slice(-1)
  const look = (seq: number) => { all(); setOpen(seq) }
  return <div className="shots" ref={box}>
    {shown.map(picture => <figure key={picture.seq} className="shot-full">
      <button type="button" aria-label={`See it larger: ${picture.caption}`} onClick={() => look(picture.seq)}><img src={picture.src!} alt={`The page: ${picture.caption}`} draggable={false} /></button>
      <figcaption>{picture.caption}</figcaption>
    </figure>)}
    {pictures.length > shown.length && shown.length > 0 && <button type="button" className="text-button" onClick={() => look(shown[shown.length - 1].seq)}>All {pictures.length} pictures</button>}
    {open !== null && pictures.length > 0 && <Viewer pictures={pictures} at={open} onAt={setOpen} onClose={() => setOpen(null)} />}
  </div>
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
