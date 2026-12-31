// Live requests from your web app: the screen, files, the model and Google sign-in.
import type { Browsers, Input } from './browser.ts'
import type { Env, ModelSettings, Store } from './config.ts'
import type { Google } from './google.ts'
import { Friendly, Model, PRESETS } from './model.ts'
import { listFiles, readText, writeText } from './tools.ts'

interface Office { store: Store; model: ModelSettings | undefined; env: Env; browsers: Browsers; google: Google; changed(): void }
type Params = Record<string, unknown>

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
function chat(params: Params): { chat: string } {
  if (typeof params.threadId !== 'string' || !ID.test(params.threadId)) throw new Friendly('Which chat?')
  return { chat: params.threadId }
}
/** Which job's pictures. A name that is no job's has none. */
const job = (params: Params) => typeof params.runId === 'string' ? params.runId : ''
const text = (params: Params, name: string) => typeof params[name] === 'string' ? (params[name] as string).trim() : ''

export async function answerCall(method: string, params: Params, office: Office): Promise<unknown> {
  const { store, browsers, google, env } = office
  const files = () => store.folder('files')
  switch (method) {
    case 'status': {
      const model = store.settings.model
      return { model: model && { provider: model.provider, baseUrl: model.baseUrl, model: model.model, hasKey: !!model.apiKey },
        google: google.linked, timezone: env.timezone, shell: env.shell, folder: store.root,
        presets: Object.entries(PRESETS).map(([id, preset]) => ({ id, ...preset })) }
    }
    // The owner started typing. What the next job needs gets ready meanwhile.
    case 'warm': await Promise.all([office.model && new Model(office.model).warm(), browsers.warm()]); return {}
    case 'screen': return browsers.screen(chat(params))
    case 'input': await browsers.input(chat(params), params.input as Input); return {}
    case 'open': await browsers.input(chat(params), { type: 'goto', url: text(params, 'url') }); return {}
    // The pictures of a job's steps. They are kept here and go to the owner's page one at a time, when it asks.
    case 'shots': return { shots: browsers.shots.list(job(params)) }
    case 'shot': {
      const image = browsers.shots.read(job(params), Number(params.seq))
      if (!image) throw new Friendly('That picture is not on this computer any more.')
      return { image }
    }
    case 'files.list': return { files: await listFiles(files()) }
    case 'files.read': return { content: await readText(files(), text(params, 'path')) }
    case 'files.write': await writeText(files(), text(params, 'path'), String(params.content ?? '')); return {}
    case 'model.list': return { models: await new Model(modelFrom(params, store)).list() }
    case 'model.set': {
      const chosen = modelFrom(params, store)
      if (!chosen.model) throw new Friendly('Pick a model.')
      await new Model(chosen, undefined, async () => {}).next([{ role: 'user', content: 'Reply with the word ready.' }], [], AbortSignal.timeout(60_000))
      store.save({ model: chosen })
      office.changed()
      return {}
    }
    case 'google.start': return google.start(text(params, 'clientId'), text(params, 'clientSecret'))
    case 'google.finish': { const done = await google.finish(text(params, 'address')); office.changed(); return done }
    case 'google.unlink': google.unlink(); office.changed(); return {}
    default: throw new Friendly('This computer does not know that request. Update chomiii on it.')
  }
}

function modelFrom(params: Params, store: Store) {
  const provider = text(params, 'provider')
  const baseUrl = (PRESETS[provider]?.baseUrl ?? text(params, 'baseUrl')).replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s]+$/.test(baseUrl)) throw new Friendly('Give the full address of the model service, starting with https://')
  const saved = store.settings.model
  // A saved key only ever goes back to the address it was saved for.
  const apiKey = text(params, 'apiKey') || (saved?.baseUrl === baseUrl ? saved.apiKey : '')
  return { provider: PRESETS[provider] ? provider : 'custom', baseUrl, apiKey, model: text(params, 'model') }
}
