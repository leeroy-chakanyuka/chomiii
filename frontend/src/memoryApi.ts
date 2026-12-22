import { healthUrl } from './health'

export interface PersonalMemory {
  id: string
  content: string
  source: 'user_explicit' | 'conversation_fact' | 'inferred'
  status: 'active' | 'suggested' | 'superseded'
  confidence: number
  createdAt: string
  updatedAt: string
}

const root = () => healthUrl().replace(/\/health$/, '')

const sources = ['user_explicit', 'conversation_fact', 'inferred'] as const
const statuses = ['active', 'suggested', 'superseded'] as const

function parseMemory(value: unknown): PersonalMemory {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('chomiii did not answer properly. Try again.')
  }
  const v = value as Record<string, unknown>
  if (typeof v.id !== 'string' || typeof v.content !== 'string'
    || !sources.includes(v.source as typeof sources[number])
    || !statuses.includes(v.status as typeof statuses[number])
    || typeof v.confidence !== 'number'
    || !Number.isFinite(v.confidence) || v.confidence < 0 || v.confidence > 1
    || typeof v.createdAt !== 'string'
    || typeof v.updatedAt !== 'string') {
    throw new Error('chomiii did not answer properly. Try again.')
  }
  return { id: v.id as string, content: v.content as string,
    source: v.source as PersonalMemory['source'],
    status: v.status as PersonalMemory['status'],
    confidence: v.confidence,
    createdAt: v.createdAt as string, updatedAt: v.updatedAt as string }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(root() + '/memories' + path, {
    credentials: 'same-origin', cache: 'no-store', ...init,
  }).catch(() => { throw new Error('No connection to chomiii. Try again in a minute.') })
  if (!response.ok) {
    let title: unknown
    try { title = (await response.json() as { title?: unknown }).title } catch { /* empty response */ }
    const fallback = init?.method ? 'That was not saved. Try again.' : 'Could not load what chomiii remembers.'
    throw new Error(typeof title === 'string' ? title : fallback)
  }
  return response
}

export async function listMemories(): Promise<PersonalMemory[]> {
  const body: unknown = await (await request('')).json()
  if (!Array.isArray(body)) throw new Error('chomiii did not answer properly. Try again.')
  return body.map(parseMemory)
}

export async function addMemory(content: string): Promise<PersonalMemory> {
  const body: unknown = await (await request('', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })).json()
  return parseMemory(body)
}

export async function updateMemory(id: string, content: string): Promise<PersonalMemory> {
  const body: unknown = await (await request('/' + encodeURIComponent(id), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })).json()
  return parseMemory(body)
}

export async function removeMemory(id: string): Promise<void> {
  await request('/' + encodeURIComponent(id), { method: 'DELETE' })
}

export async function clearMemories(): Promise<void> {
  await request('', { method: 'DELETE' })
}

export async function approveMemory(id: string): Promise<PersonalMemory> {
  const body: unknown = await (await request('/' + encodeURIComponent(id) + '/approve',
    { method: 'POST' })).json()
  return parseMemory(body)
}

export async function approveMemoryReplacing(id: string, supersededMemoryId: string): Promise<PersonalMemory> {
  const body: unknown = await (await request('/' + encodeURIComponent(id) + '/approve-replacement', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ supersededMemoryId }),
  })).json()
  return parseMemory(body)
}
