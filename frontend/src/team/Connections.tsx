import { useEffect, useId, useState, type ReactNode } from 'react'
import { team, type Computer } from './api'
import type { SetupStep } from './chats'
import { NextStep } from './NextStep'
import { Confirm, Field } from './parts'
import { useTeammates } from './trying'
import { useAction } from './useAction'
import { useStatus } from './useStatus'

type Which = 'computer' | 'google' | 'whatsapp'

export function Connections({ computer, steps, code, open: given, refresh, onWhatsApp }: {
  computer: Computer; steps: SetupStep[]; code?: string; open?: string; refresh: () => Promise<unknown>; onWhatsApp: () => Promise<void>
}) {
  const [open, setOpen] = useState<string | undefined>(given ?? (computer.paired ? undefined : 'computer'))
  const [fresh, setFresh] = useState(false)
  useEffect(() => { if (given) setOpen(given) }, [given])
  const { status, reload, busy, notice, run } = useStatus(computer.online)
  const toggle = (which: Which) => setOpen(open === which ? undefined : which)
  const teammates = useTeammates()
  const off = computer.paired ? `Turn ${computer.name} on first` : 'Connect your computer first'
  const checking = notice ? 'Could not check' : 'Checking…'
  const card = (which: Which, title: string, state: ReactNode, good: boolean, button: ReactNode, body: ReactNode) =>
    <Card key={which} title={title} state={state} good={good} open={open === which && !!body} button={button ??
      <button type="button" className="outline-button" disabled={which !== 'computer' && !computer.online} aria-expanded={open === which}
        aria-label={open === which ? `Close ${title}` : `Connect ${title}`} onClick={() => toggle(which)}>{open === which ? 'Close' : 'Connect'}</button>}>{body}</Card>

  return <div className="stack">
    {fresh && <NextStep computer={computer} steps={steps} />}
    {computer.paired
      ? card('computer', 'Your computer', `${computer.name} is ${computer.online ? 'on' : 'off. Start chomiii on it and it connects by itself'}`, computer.online,
        <Confirm label="Disconnect" name="Disconnect your computer" question={`Disconnect ${computer.name}? chomiii stops working until you connect one again.`} yes="Disconnect" busy={busy}
          onYes={() => void run(async () => { await team.unpair(); setOpen('computer'); setFresh(false); await refresh() })} />, null)
      : card('computer', 'Your computer', 'Not connected', false, null, <ConnectComputer key={code} code={code} onDone={async () => { await refresh(); setFresh(true); setOpen(undefined); location.hash = '#/settings/connections' }} />)}
    {status?.google
      ? card('google', 'Google', `Connected as ${status.google}`, true, <Confirm label="Disconnect" name="Disconnect Google" question="Disconnect Google? chomiii can no longer see your calendar and email." yes="Disconnect" busy={busy}
        onYes={() => void run(async () => { await team.ask('google.unlink'); await reload(); await refresh() })} />, null)
      : card('google', 'Google', !computer.online ? off : !status ? checking : 'Not connected. For your calendar and email', false, null,
        computer.online && status && <ConnectGoogle onCheck={async () => { await reload(); await refresh() }} />)}
    {status?.whatsapp
      ? card('whatsapp', 'WhatsApp', 'Connected', true, <button type="button" className="outline-button" aria-label="Open WhatsApp" disabled={busy} onClick={() => void run(onWhatsApp)}>Open</button>, null)
      : card('whatsapp', 'WhatsApp', !computer.online ? off : !status ? checking : status.whatsapp === false ? 'Not connected. For messages to friends' : 'For messages to friends', false, null,
        computer.online && <ConnectWhatsApp onOpen={onWhatsApp} />)}
    {notice}
    <p className="quiet-note">Your logins, your key and your files stay on your computer. This site keeps your chats{teammates ? ', your teammates' : ''} and what chomiii remembers.</p>
  </div>
}

function Card({ title, state, good, open, button, children }: { title: string; state: ReactNode; good: boolean; open: boolean; button: ReactNode; children: ReactNode }) {
  const id = useId()
  return <section className="link-card" aria-labelledby={id} data-good={good || undefined}>
    <div className="link-head"><div><h3 id={id}>{title}</h3><p><i aria-hidden="true" />{state}</p></div>{button}</div>
    {open && <div className="link-body">{children}</div>}
  </section>
}

function Line({ children }: { children: string }) {
  const [copied, setCopied] = useState(false)
  return <span className="copy-line"><code>{children}</code>
    <button type="button" className="text-button" aria-label={`Copy ${children}`} onClick={() => void navigator.clipboard?.writeText(children).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</button></span>
}

function ConnectComputer({ code: given = '', onDone }: { code?: string; onDone: () => Promise<unknown> }) {
  const [code, setCode] = useState(given)
  const [, , , expiry, port, nonce] = location.hash.split('/')
  const expiresAt = code && code === given && /^\d{13}$/.test(expiry) ? Number(expiry) : 0
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!expiresAt) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [expiresAt])
  // Started from its own folder, chomiii opens a page with a fresh code each time it starts.
  const here = ['127.0.0.1', 'localhost'].includes(location.hostname)
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const expired = expiresAt > 0 && seconds === 0
  const canRenew = given && location.hostname === '127.0.0.1' && /^\d{4,5}$/.test(port) && /^[a-f0-9-]{36}$/.test(nonce)
  const renew = async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/renew/${nonce}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000) })
      const link = await response.text()
      if (!response.ok || !/^#\/pair\/[A-Z0-9]{4}-[A-Z0-9]{4}\/\d{13}\//.test(link) || !link.endsWith(`/${port}/${nonce}`)) throw new Error()
      if (location.hash.split('/')[2] === given) location.replace(link)
    } catch {
      throw new Error('Could not get a new code. Open the newest link from your computer.')
    }
  }
  const { busy, notice, run } = useAction()
  return <form className="stack" onSubmit={event => { event.preventDefault(); void run(async () => { await team.pair(code); await onDone() }) }}>
    {given ? <p>Only connect if you started chomiii on that computer yourself. It will be able to act as you.</p> : here ? <ol className="plain-steps">
      <li>Close the chomiii window on this computer. It is the one you keep open while you use chomiii.</li>
      <li>Start chomiii again. A new page opens by itself, with a button that says <strong>Connect this computer</strong>.</li>
      <li>If you see a code instead, type it here.</li>
    </ol> : <>
      <p>chomiii works on a computer you choose, like your laptop or an old PC. It has to stay on while chomiii works.</p>
      <ol className="plain-steps">
        <li>On that computer, install <a href="https://nodejs.org" target="_blank" rel="noopener noreferrer">Node.js</a>. It is a free program that chomiii needs to run.</li>
        <li>Copy the chomiii folder onto it, and open the folder called <strong>computer</strong> inside it.</li>
        <li>Open a terminal there (a window where you type commands). Paste these one after the other, and press Enter after each:
          <Line>npm install</Line><Line>{`npm start -- ${location.origin}`}</Line></li>
        <li>It shows a code. Type it here.</li>
      </ol></>}
    <Field label="Code"><input value={code} onChange={event => setCode(event.target.value.toUpperCase())} placeholder="ABCD-EFGH" autoComplete="off" spellCheck={false} maxLength={9} /></Field>
    {expiresAt > 0 && <strong role="timer">{expired ? 'This code is too old' : `Works for ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} more`}</strong>}
    {expired && !canRenew && <p>Open the newest link from your computer.</p>}
    {expired && canRenew ? <button type="button" className="primary-button" disabled={busy} onClick={() => void run(renew)}>Get a new code</button>
      : <button type="submit" className="primary-button" disabled={busy || expired || code.replace(/\W/g, '').length < 8}>{busy ? 'Connecting…' : 'Connect this computer'}</button>}
    {notice}
  </form>
}

function ConnectGoogle({ onCheck }: { onCheck: () => Promise<unknown> }) {
  const [clientId, setClientId] = useState('')
  const [clientSecret, setSecret] = useState('')
  const [address, setAddress] = useState('')
  const [url, setUrl] = useState('')
  const { busy, notice, run } = useAction()
  const page = (path: string, words: string) => <a href={`https://console.cloud.google.com/${path}`} target="_blank" rel="noopener noreferrer">{words}</a>
  if (url) return <div className="stack">
    <p>Now sign in. Google will say it has not checked this app. That is because it is your own: press <strong>Advanced</strong>, then continue.</p>
    <a className="primary-button" href={url} target="_blank" rel="noopener noreferrer">Sign in with Google</a>
    <button type="button" className="outline-button" disabled={busy} onClick={() => void run(onCheck)}>I have signed in</button>
    <details><summary>The last page did not load</summary>
      <p>That is normal on a phone or another computer. Copy the whole address of that page and paste it here.</p>
      <Field label="Address of the last page"><input value={address} onChange={event => setAddress(event.target.value)} placeholder="http://127.0.0.1:…" autoComplete="off" /></Field>
      <button type="button" className="outline-button" disabled={busy || !address.trim()} onClick={() => void run(async () => { await team.ask('google.finish', { address }); await onCheck() })}>Finish</button>
    </details>
    <button type="button" className="text-button" onClick={() => setUrl('')}>Go back</button>
    {notice}
  </div>
  return <form className="stack" onSubmit={event => { event.preventDefault(); void run(async () => setUrl((await team.ask<{ url: string }>('google.start', { clientId, clientSecret })).url)) }}>
    <p>This is the longest step, and you only do it once. You make your own private link to Google, so nobody else sits in between.</p>
    <ol className="plain-steps">
      <li>{page('projectcreate', 'Make a project at Google')}. Any name will do. Press <strong>Create</strong>.</li>
      <li>Turn on {page('apis/library/calendar-json.googleapis.com', 'Google Calendar')} and {page('apis/library/gmail.googleapis.com', 'Gmail')}. Press <strong>Enable</strong> on each page.</li>
      <li>{page('auth/overview', 'Fill in who it is for')}. Choose <strong>External</strong>. When it is saved, open <strong>Audience</strong> and press <strong>Publish app</strong>. If you skip that, Google signs you out every 7 days.</li>
      <li>{page('auth/clients', 'Make a client')} and choose <strong>Desktop app</strong>. Google shows you two codes. Paste them here.</li>
    </ol>
    <Field label="Client ID"><input value={clientId} onChange={event => setClientId(event.target.value)} autoComplete="off" spellCheck={false} /></Field>
    <Field label="Client secret"><input type="password" value={clientSecret} onChange={event => setSecret(event.target.value)} autoComplete="off" /></Field>
    <button type="submit" className="primary-button" disabled={busy || !clientId.trim() || !clientSecret.trim()}>Next</button>
    {notice}
  </form>
}

function ConnectWhatsApp({ onOpen }: { onOpen: () => Promise<void> }) {
  const { busy, notice, run } = useAction()
  return <div className="stack">
    <ol className="plain-steps">
      <li>Press the button below. WhatsApp opens in chomiii’s own browser and shows a square code.</li>
      <li>On your phone, open WhatsApp, then <strong>Settings</strong>, <strong>Linked devices</strong>, <strong>Link a device</strong>.</li>
      <li>Point your phone at the code. Your chats appear when it worked.</li>
    </ol>
    <button type="button" className="primary-button" disabled={busy} onClick={() => void run(onOpen)}>{busy ? 'Opening…' : 'Open WhatsApp'}</button>
    <p className="quiet-note">Only use it for people you know, one at a time. WhatsApp can close accounts that send lots of automatic messages, so this is at your own risk.</p>
    {notice}
  </div>
}
