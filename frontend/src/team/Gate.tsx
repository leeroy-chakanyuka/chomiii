import { useState } from 'react'
import { team, type Me } from './api'
import { Field } from './parts'
import { useAction } from './useAction'
import { Wordmark } from './Logo'

export function Gate({ me, onIn }: { me: Me; onIn: () => void }) {
  const [fresh, setFresh] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const { busy, notice, run } = useAction()
  return <main className="gate">
    <h1 className="wordmark"><Wordmark /></h1>
    <p>An assistant that gets things done on your own computer.</p>
    <form className="stack" onSubmit={event => { event.preventDefault(); void run(async () => { await (fresh ? team.signUp(email, password, code) : team.signIn(email, password)); onIn() }) }}>
      <Field label="Email"><input type="email" required autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" value={email} onChange={event => setEmail(event.target.value)} /></Field>
      <Field label="Password" hint={fresh ? 'At least 10 characters.' : undefined}><input type="password" required minLength={fresh ? 10 : undefined} autoComplete={fresh ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} /></Field>
      {fresh && me.signups === 'code' && <Field label="Setup code" hint="The person who runs this site has it."><input required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={code} onChange={event => setCode(event.target.value)} /></Field>}
      <button type="submit" className="primary-button" disabled={busy}>{busy ? 'One moment…' : fresh ? 'Create account' : 'Sign in'}</button>
      {notice}
    </form>
    {me.signups !== 'closed' && <button type="button" className="text-button" onClick={() => setFresh(!fresh)}>{fresh ? 'I have an account' : 'Create an account'}</button>}
  </main>
}
