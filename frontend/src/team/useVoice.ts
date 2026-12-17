import { useCallback, useEffect, useRef, useState } from 'react'

interface Heard { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>; resultIndex: number }
interface Recogniser {
  lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void
  onresult: ((event: Heard) => void) | null; onend: (() => void) | null; onerror: ((event: { error: string }) => void) | null
}
type Listen = new () => Recogniser

// Browsers keep the microphone shut on a page without https, which is how another device at home opens chomiii.
const available = (): Listen | undefined => typeof window === 'undefined' || window.isSecureContext === false ? undefined
  : (window as unknown as { SpeechRecognition?: Listen; webkitSpeechRecognition?: Listen }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: Listen }).webkitSpeechRecognition

/** Everything after "hey chomiii". Speech engines have never heard the name, so near misses count. */
export function afterWakeWord(heard: string): string | null {
  const match = /\b(?:hey|hi|hello|okay|ok)[\s,]+(?:chom\w*|chum+[iye]\w*|chow ?me|show ?me|jo ?me|homie|tommy|chomi\w*)\b[\s,.!?]*/i.exec(heard)
  return match ? heard.slice(match.index + match[0].length).trim() : null
}

/**
 * Talking instead of typing. `say` listens for one message. `awake` keeps
 * listening while the page is open and acts only on what follows "hey chomiii".
 * A browser listens to one thing at a time, so the whole page shares this.
 */
export function useVoice() {
  const [saying, setSaying] = useState(false)
  const [awake, setAwake] = useState(false)
  const mode = saying ? 'say' : awake ? 'awake' : 'off'
  const [heard, setHeard] = useState('')
  const [problem, setProblem] = useState('')
  const current = useRef<Recogniser | null>(null)
  /** Whoever is on the screen to take the message. */
  const send = useRef<(text: string) => void>(() => {})

  useEffect(() => {
    const Listener = available()
    if (mode === 'off' || !Listener) return
    let over = false
    let calledUntil = 0
    const start = () => {
      const listener = new Listener()
      current.current = listener
      listener.lang = navigator.language
      listener.continuous = mode === 'awake'
      listener.interimResults = true
      listener.onresult = event => {
        const result = event.results[event.results.length - 1]
        const text = result[0].transcript.trim()
        setHeard(text)
        if (!result.isFinal) return
        setHeard('')
        if (mode === 'say') { over = true; setSaying(false); if (text) send.current(text); return }
        const wanted = afterWakeWord(text)
        if (wanted) { calledUntil = 0; send.current(wanted) }
        else if (wanted === '') calledUntil = Date.now() + 8_000 // Just the name: the next words are the message.
        else if (Date.now() < calledUntil) { calledUntil = 0; send.current(text) }
      }
      listener.onerror = event => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          over = true
          setProblem('The microphone is blocked for this page. Allow it in your browser and try again.')
          setSaying(false)
          setAwake(false)
        }
      }
      listener.onend = () => {
        if (over) return
        if (mode === 'say') setSaying(false)
        else setTimeout(() => { if (!over) start() }, 400) // Browsers stop by themselves after a while.
      }
      try { listener.start() } catch { /* Already listening. */ }
    }
    start()
    return () => { over = true; current.current?.abort(); setHeard('') }
  }, [mode])

  const say = useCallback((on: boolean) => { setProblem(''); setSaying(on) }, [])
  const wake = useCallback((on: boolean) => { setProblem(''); setAwake(on) }, [])
  return { supported: !!available(), saying, awake, heard, problem, say, wake, send }
}
export type Voice = ReturnType<typeof useVoice>

/** Reads a reply out loud, for people who asked out loud. */
export function speak(text: string): void {
  if (typeof speechSynthesis === 'undefined') return
  speechSynthesis.cancel()
  speechSynthesis.speak(new SpeechSynthesisUtterance(text.replace(/[*_#`[\]]/g, '').slice(0, 600)))
}
