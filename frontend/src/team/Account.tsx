import { useCallback, useEffect, useState } from 'react'
import { team, type Me, type Rule } from './api'
import { forgetAll } from './keep'
import { Confirm } from './parts'
import { useTeammates } from './trying'
import { useAction } from './useAction'
import type { Voice } from './useVoice'

export function Account({ me, revision, voice }: { me: Me; revision: number; voice: Voice }) {
  const { busy, notice, run } = useAction()
  const [tells, setTells] = useState(() => typeof Notification === 'undefined' ? 'missing' : Notification.permission)
  const leave = () => { forgetAll(); location.hash = '#/'; location.reload() }
  const teammates = useTeammates()
  return <div className="stack">
    {me.email && <p>Signed in as <strong>{me.email}</strong>.</p>}
    {voice.supported && <label className="check"><input type="checkbox" checked={voice.awake} onChange={event => voice.wake(event.target.checked)} />
      <span>Listen for “hey chomiii”<small>Works while this page is open. Your browser may send the sound to its maker to turn it into words.</small></span></label>}
    {voice.problem && <p role="alert" className="error">{voice.problem}</p>}
    {tells === 'granted' ? <p className="quiet-note">This browser tells you when chomiii needs you.</p>
      : tells === 'default' && <button type="button" className="outline-button" onClick={() => void Notification.requestPermission().then(setTells)}>Tell me when chomiii needs me</button>}
    <Rules revision={revision} />
    <section className="stack part"><h3>Leaving</h3>
      {me.email && <button type="button" className="outline-button" disabled={busy} onClick={() => void run(async () => { await team.signOut(); leave() })}>Sign out</button>}
      <Confirm label="Delete everything" busy={busy} yes="Delete everything"
        question={`This deletes your chats${teammates ? ', teammates' : ''} and memories${me.email ? ', and your account,' : ''} from this site. You cannot undo it. Files and logins on your own computer stay there.`}
        onYes={() => void run(async () => { await team.deleteEverything(); leave() })} />
      {notice}
    </section>
  </div>
}

/** What the owner said "always" to. */
function Rules({ revision }: { revision: number }) {
  const [rules, setRules] = useState<Rule[] | null>(null)
  const { busy, notice, run } = useAction()
  const reload = useCallback(async () => setRules(await team.rules()), [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void run(reload) }, [reload, revision])
  return <section className="stack part" aria-labelledby="always"><h3 id="always">Always allowed</h3>
    <p className="quiet-note">{rules?.length ? 'You said “always” to these. Remove one and chomiii asks you again. Buying something always asks.' : 'When you press “Always allow” in a chat, it shows up here. Buying something always asks.'}</p>
    {!!rules?.length && <ul className="rows">{rules.map(rule => <li key={rule.id}><div>{rule.label}</div>
      <button type="button" className="text-button danger" disabled={busy} aria-label={`Remove “${rule.label}”`} onClick={() => void run(async () => { await team.removeRule(rule.id); await reload() })}>Remove</button></li>)}</ul>}
    {notice}
  </section>
}
