import { useEffect, useRef, useState } from 'react'
import { team, type JobRun } from './api'

/** The steps that change what chomiii's own page shows. Your computer keeps a picture of each for a few days. */
const PICTURED = /^(browser_(open|scroll|back|click|type|choose)|basket_add|checkout|buy_again|pay|hand_over)$/
/** How many pictures a job shows before you ask for all of them. */
const FEW = 6
/** Pictures that were fetched once, so a chat opened again shows them at once. Only the newest are held on to. */
const HELD = 60
const fetched = new Map<string, string>()
const named = (job: string, seq: number) => `${job}/${seq}`
function hold(name: string, image: string): void {
  fetched.set(name, image)
  for (const oldest of fetched.keys()) { if (fetched.size <= HELD) break; fetched.delete(oldest) }
}
/** One request at a time, whichever job asks. Your computer answers only so many at once, and the live screen needs its share. */
let line: Promise<unknown> = Promise.resolve()
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const mine = line.then(work, work)
  line = mine.catch(() => {})
  return mine
}

/** What the page looked like after each step. The pictures come from your computer when the job comes into view. */
export function Shots({ job, online }: { job: JobRun; online: boolean }) {
  const steps = job.steps.filter(step => PICTURED.test(step.tool) && (step.state === 'done' || step.state === 'waiting')).length
  const any = steps > 0
  const [seqs, setSeqs] = useState<number[]>([])
  const [all, setAll] = useState(false)
  const [large, setLarge] = useState<number | null>(null)
  const [, draw] = useState(0)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (seen || !box.current) return
    const watch = new IntersectionObserver(found => { if (found.some(each => each.isIntersecting)) setSeen(true) }, { rootMargin: '200px' })
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [seen, any])

  // Which steps have a picture. Asked again with every step, and once more when the job ends.
  useEffect(() => {
    if (!seen || !online || !steps) return
    let over = false
    inLine(async () => over ? undefined : team.ask<{ shots?: unknown }>('shots', { runId: job.id })).then(found => {
      if (!over && Array.isArray(found?.shots)) setSeqs(found.shots.filter((seq): seq is number => typeof seq === 'number'))
    }, () => {})
    return () => { over = true }
  }, [seen, online, steps, job.id, job.status])

  const wanted = (all ? seqs : seqs.slice(-FEW)).join(',')
  useEffect(() => {
    if (!online || !wanted) return
    let over = false
    void (async () => {
      // The newest first: that is the one you are waiting to see.
      for (const seq of wanted.split(',').map(Number).reverse()) {
        if (over) return
        if (fetched.has(named(job.id, seq))) continue
        try {
          const found = await inLine(async () => over ? undefined : team.ask<{ image?: unknown }>('shot', { runId: job.id, seq }))
          if (typeof found?.image === 'string') { hold(named(job.id, seq), found.image); if (!over) draw(count => count + 1) }
        } catch { return }
      }
    })()
    return () => { over = true }
  }, [online, wanted, job.id])

  if (!any) return null
  const shown = wanted ? wanted.split(',').map(Number).filter(seq => fetched.has(named(job.id, seq))) : []
  const label = (seq: number) => job.steps.find(step => step.seq === seq)?.label ?? 'A step'
  const source = (seq: number) => `data:image/jpeg;base64,${fetched.get(named(job.id, seq))}`
  const at = large === null ? -1 : shown.indexOf(large)
  return <div className="shots" ref={box}>
    {shown.length > 0 && <ul className="shot-row" aria-label="Pictures of the steps">
      {!all && seqs.length > FEW && <li><button type="button" className="text-button" onClick={() => setAll(true)}>All {seqs.length} pictures</button></li>}
      {shown.map(seq => <li key={seq}><button type="button" className="shot" aria-expanded={large === seq} aria-label={`Picture: ${label(seq)}`}
        onClick={() => setLarge(large === seq ? null : seq)}><img src={source(seq)} alt="" draggable={false} /></button></li>)}
    </ul>}
    {at >= 0 && <figure className="shot-large">
      <img src={source(shown[at])} alt={`The page after this step: ${label(shown[at])}`} />
      <figcaption>
        <span>{label(shown[at])}</span>
        <button type="button" className="text-button" disabled={at === 0} onClick={() => setLarge(shown[at - 1])}>Back</button>
        <button type="button" className="text-button" disabled={at === shown.length - 1} onClick={() => setLarge(shown[at + 1])}>Next</button>
        <button type="button" className="text-button" onClick={() => setLarge(null)}>Close</button>
      </figcaption>
    </figure>}
  </div>
}
