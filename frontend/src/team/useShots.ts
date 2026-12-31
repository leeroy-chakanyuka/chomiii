import { useEffect, useRef, useState, type RefObject } from 'react'
import { team, type JobRun, type Step } from './api'

/** The steps that change what chomiii's own page shows. Your computer keeps a picture of each for a few days. */
const PICTURED = /^(browser_(open|scroll|back|click|type|choose)|basket_add|checkout|buy_again|pay|hand_over|show_page)$/
/** The step with which a teammate picks a page for you to see. */
const PICKED = 'show_page'
/** How many of the other pictures are fetched before you ask for all of them. */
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

/** One picture of a page. `picked` means the teammate chose it for you. `src` is empty until it has come from your computer. */
export interface Picture { seq: number; caption: string; picked: boolean; src: string | null }

function caption(step: Step | undefined): string {
  if (!step) return 'A step'
  if (step.tool !== PICKED) return step.label
  const words = step.label.replace(/^Showed you /, '')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The pictures of a job, oldest first. They come from your computer once `box` is in view.
 * The ones the teammate picked are always fetched, and the newest few of the rest. `all` fetches every one.
 */
export function useShots(job: JobRun, online: boolean): { box: RefObject<HTMLDivElement>; expected: boolean; /** Your computer has said which pictures it has. */ listed: boolean; pictures: Picture[]; all: () => void } {
  const steps = job.steps.filter(step => PICTURED.test(step.tool) && (step.state === 'done' || step.state === 'waiting')).length
  const expected = steps > 0
  const picked = new Set(job.steps.filter(step => step.tool === PICKED).map(step => step.seq))
  const [seqs, setSeqs] = useState<number[]>([])
  const [every, setEvery] = useState(false)
  const [listed, setListed] = useState(false)
  const [, draw] = useState(0)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (seen || !box.current) return
    const watch = new IntersectionObserver(found => { if (found.some(each => each.isIntersecting)) setSeen(true) }, { rootMargin: '200px' })
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [seen, expected])

  // Which steps have a picture. Asked again with every step, and once more when the job ends.
  useEffect(() => {
    if (!seen || !online || !steps) return
    let over = false
    inLine(async () => over ? undefined : team.ask<{ shots?: unknown }>('shots', { runId: job.id })).then(found => {
      if (!over && Array.isArray(found?.shots)) { setSeqs(found.shots.filter((seq): seq is number => typeof seq === 'number')); setListed(true) }
    }, () => {})
    return () => { over = true }
  }, [seen, online, steps, job.id, job.status])

  // The picked ones first, then the newest: those are the ones you are waiting to see.
  const rest = seqs.filter(seq => !picked.has(seq))
  const wanted = [...seqs.filter(seq => picked.has(seq)).reverse(), ...(every ? rest : rest.slice(-FEW)).reverse()].join(',')
  useEffect(() => {
    if (!online || !wanted) return
    let over = false
    void (async () => {
      for (const seq of wanted.split(',').map(Number)) {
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

  const pictures = seqs.map(seq => {
    const image = fetched.get(named(job.id, seq))
    return { seq, caption: caption(job.steps.find(step => step.seq === seq)), picked: picked.has(seq), src: image ? `data:image/jpeg;base64,${image}` : null }
  })
  return { box, expected, listed, pictures, all: () => setEvery(true) }
}

