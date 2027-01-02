import { useState } from 'react'
import { team, type Bot } from './api'
import { Confirm, Face, Field } from './parts'
import { setTeammates, useTeammates } from './trying'
import { useAction } from './useAction'

const COLOURS = ['green', 'blue', 'violet', 'amber', 'rose', 'slate']
const STARTERS: { name: string; colour: string; job: string }[] = [
  { name: 'Scout', colour: 'blue', job: 'Research things on the web. Compare at least three sources, say which facts disagree, and always give links. Save long write-ups as a file.' },
  { name: 'Shopper', colour: 'amber', job: 'Find the best price for things I want to buy, including delivery. Fill the basket, then ask before paying.' },
  { name: 'Clerk', colour: 'violet', job: 'Handle forms, bookings and admin on websites. Tell me exactly what you are about to submit and hand over for logins.' },
  { name: 'Writer', colour: 'rose', job: 'Draft posts, letters and documents in my voice: short sentences, plain words. Save drafts as files and never publish them yourself.' },
]

export function Teammates({ bots, refresh }: { bots: Bot[]; refresh: () => Promise<unknown> }) {
  const [editing, setEditing] = useState<Bot | 'new' | null>(null)
  const on = useTeammates()
  if (editing && on) return <Teammate key={editing === 'new' ? 'new' : editing.id} bot={editing === 'new' ? null : editing}
    onDone={async () => { await refresh(); setEditing(null) }} onCancel={() => setEditing(null)} />
  return <div className="stack">
    {/* An experiment: off until it is turned on here. While it is off, the page says nothing else about teammates. */}
    <label className="switch"><span>Use teammates<small>chomiii does everything by itself. A teammate is a helper for one kind of job: you pick it when you start a chat, and chomiii can ask it for help.</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={event => setTeammates(event.target.checked)} /></label>
    {on && <>
      <ul className="rows">{bots.map(bot => <li key={bot.id}><Face bot={bot} size={34} />
        <div><strong>{bot.name}</strong><small className="one-line">{bot.front ? 'Your main helper' : bot.job}</small></div>
        <button type="button" className="text-button" aria-label={`Change ${bot.name}`} onClick={() => setEditing(bot)}>Change</button></li>)}</ul>
      <button type="button" className="outline-button" onClick={() => setEditing('new')}>Add a teammate</button>
    </>}
  </div>
}

function Teammate({ bot, onDone, onCancel }: { bot: Bot | null; onDone: () => Promise<unknown>; onCancel: () => void }) {
  const [form, setForm] = useState({ name: bot?.name ?? '', job: bot?.job ?? '', colour: bot?.colour ?? 'blue', model: bot?.model ?? '' })
  const { busy, notice, run } = useAction()
  return <form className="stack" onSubmit={event => { event.preventDefault(); void run(async () => { await team.saveBot(bot?.id ?? null, form); await onDone() }) }}>
    {!bot && <div className="starters" role="group" aria-label="Start from an example">{STARTERS.map(starter => <button type="button" key={starter.name} onClick={() => setForm({ ...starter, model: '' })}>
      <Face bot={starter} size={32} /><span>{starter.name}</span></button>)}</div>}
    <Field label="Name"><input autoFocus required maxLength={40} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></Field>
    <Field label="What it does" hint="Write it like you would for a new helper."><textarea required rows={6} maxLength={4000} value={form.job} onChange={event => setForm({ ...form, job: event.target.value })} /></Field>
    <fieldset className="colours"><legend>Colour</legend>{COLOURS.map(colour => <label key={colour}><input type="radio" name="colour" checked={form.colour === colour} onChange={() => setForm({ ...form, colour })} />
      <Face bot={{ colour }} size={34} /><span className="visually-hidden">{colour}</span></label>)}</fieldset>
    <details><summary>More options</summary>
      <Field label="Its own model" hint="Leave this empty to use the same one as chomiii. It has to be from the same company."><input value={form.model} onChange={event => setForm({ ...form, model: event.target.value })} autoComplete="off" spellCheck={false} /></Field>
    </details>
    <div className="row start"><button type="submit" className="primary-button" disabled={busy}>Save</button><button type="button" className="outline-button" onClick={onCancel}>Cancel</button></div>
    {notice}
    {bot && !bot.front && <Confirm label={`Remove ${bot.name}`} question={`Remove ${bot.name}? Its chats stay, and chomiii answers there from now on.`} yes="Remove" busy={busy}
      onYes={() => void run(async () => { await team.removeBot(bot.id); await onDone() })} />}
  </form>
}
