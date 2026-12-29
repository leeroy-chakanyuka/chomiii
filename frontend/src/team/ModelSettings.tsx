import { useEffect, useState } from 'react'
import { team, type Computer } from './api'
import type { SetupStep } from './chats'
import { goodModel } from './models'
import { NextStep } from './NextStep'
import { Field } from './parts'
import { useStatus } from './useStatus'

export function ModelSettings({ computer, steps, refresh }: { computer: Computer; steps: SetupStep[]; refresh: () => Promise<unknown> }) {
  const { status, reload, busy, notice, run } = useStatus(computer.online)
  const [provider, setProvider] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setKey] = useState('')
  const [model, setModel] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [more, setMore] = useState(false)
  const [choose, setChoose] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (status) { setProvider(status.model?.provider ?? 'gemini'); setModel(status.model?.model ?? ''); setBaseUrl(status.model?.baseUrl ?? '') } }, [status])

  const intro = <p>The model is the brain chomiii thinks with. You choose a company, and it may charge you for what you use.</p>
  if (!computer.online) return <div className="stack">{intro}
    {computer.paired ? <p>{computer.name} is off. Turn it on to change this, because it keeps your key.</p>
      : <><p>Connect your computer first. It keeps your key safe at home.</p><a className="primary-button" href="#/settings/connections/computer">Connect your computer</a></>}
  </div>
  if (!status) return <>{notice || <p className="quiet-note">Asking your computer…</p>}</>

  const preset = status.presets.find(item => item.id === provider)
  const current = status.model
  const hasKey = !!current?.hasKey && current.provider === provider
  const free = provider === 'ollama'
  const settings = { provider, baseUrl, apiKey, model }
  const list = async () => {
    const { models: found } = await team.ask<{ models: string[] }>('model.list', settings)
    setModels(found)
    return found
  }
  const save = () => run(async () => {
    setSaved(false)
    setChoose(false)
    const chosen = model || goodModel(provider, models.length ? models : await list())
    if (!chosen) { setMore(true); setChoose(true); return }
    setModel(chosen)
    await team.ask('model.set', { ...settings, model: chosen })
    setKey('')
    setSaved(true)
    await reload()
    await refresh()
  })
  return <form className="stack" onSubmit={event => { event.preventDefault(); void save() }}>
    {intro}
    {saved && <NextStep computer={computer} steps={steps} />}
    {current && !saved && <p className="good">Using {status.presets.find(item => item.id === current.provider)?.name ?? 'your own model'} ({current.model.replace(/^models\//, '')}).</p>}
    <Field label="Company"><select value={provider} onChange={event => {
      const next = event.target.value
      setProvider(next); setKey(''); setModels([]); setChoose(false); setSaved(false)
      setModel(next === current?.provider ? current.model : '')
      setBaseUrl(next === current?.provider ? current.baseUrl : '')
    }}>
      {status.presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="custom">Another one</option></select></Field>
    {provider === 'custom' && <Field label="Web address of the service" hint="Its help page calls this the “base URL” of an OpenAI-style API."><input required value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://example.com/v1" autoComplete="off" spellCheck={false} /></Field>}
    {free ? <p className="quiet-note">Nothing to pay. It needs the free Ollama app on your computer, with a model already downloaded.</p>
      : <Field label="Key" hint={<>A key is like a password that lets chomiii use your account there. {preset?.keyUrl && <><a href={preset.keyUrl} target="_blank" rel="noopener noreferrer">Get a key from {preset.name}</a>, copy it and paste it here. </>}It is kept on your computer, not on this site.</>}>
        <input type="password" autoComplete="off" value={apiKey} onChange={event => { setKey(event.target.value); setSaved(false) }} placeholder={hasKey ? 'Saved. Paste a new one to replace it.' : 'Paste your key'} /></Field>}
    {choose && <p role="alert">One more thing: choose a model from the list below, then save.</p>}
    <details open={more} onToggle={event => setMore(event.currentTarget.open)}>
      <summary>More options</summary>
      <Field label="Model" hint="Leave this alone and chomiii picks a good all-round one. Bigger ones make fewer mistakes and cost more.">
        {models.length ? <select value={model} onChange={event => setModel(event.target.value)}><option value="">Pick a good one for me</option>
          {[...new Set([...(model ? [model] : []), ...models])].map(item => <option key={item} value={item}>{item.replace(/^models\//, '')}</option>)}</select>
          : <input value={model} onChange={event => setModel(event.target.value)} placeholder="Pick a good one for me" autoComplete="off" spellCheck={false} />}</Field>
      {!models.length && <button type="button" className="text-button" disabled={busy || !(free || apiKey || hasKey || provider === 'custom')} onClick={() => void run(list)}>Show me the choices</button>}
    </details>
    <button type="submit" className="primary-button" disabled={busy || !(free || apiKey || hasKey || provider === 'custom')}>{busy ? 'Trying it out…' : 'Save'}</button>
    {notice}
  </form>
}
