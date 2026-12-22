import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryPanel } from './MemoryPanel'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const updated = (content: string) => ({
  id: 'memory-1', content, source: 'user_explicit', status: 'active',
  confidence: 1,
  createdAt: '2026-11-04T09:00:00Z', updatedAt: '2026-11-04T10:00:00Z',
})

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status, headers: { 'Content-Type': 'application/json' },
  })
}

it('explicitly saves, corrects and deletes a personal memory', async () => {
  let existing: ReturnType<typeof updated>[] = []
  const requests: { method: string; body: string }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    requests.push({ method, body: String(init?.body ?? '') })
    if (url.endsWith('/memories') && method === 'GET') return jsonResponse(existing)
    if (url.endsWith('/memories') && method === 'POST') {
      const payload = JSON.parse(String(init?.body)) as { content: string }
      existing = [updated(payload.content)]
      return jsonResponse(existing[0], 201)
    }
    if (url.endsWith('/memories/memory-1') && method === 'PUT') {
      const payload = JSON.parse(String(init?.body)) as { content: string }
      existing = [updated(payload.content)]
      return jsonResponse(existing[0])
    }
    if (url.endsWith('/memories/memory-1') && method === 'DELETE') {
      existing = []
      return new Response(null, { status: 204 })
    }
    throw new Error('Unexpected endpoint: ' + url)
  }))

  render(<MemoryPanel />)
  await screen.findByText('Nothing yet.')

  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), {
    target: { value: 'My usual groceries are milk and oats' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Remember this' }))
  await screen.findByText('My usual groceries are milk and oats')
  expect(requests.some(entry => entry.method === 'POST'
    && entry.body.includes('My usual groceries are milk and oats'))).toBe(true)

  fireEvent.click(screen.getByRole('button', { name: /^Change/ }))
  fireEvent.change(screen.getByLabelText('Change this memory'), {
    target: { value: 'My usual groceries are fruit' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('My usual groceries are fruit')

  fireEvent.click(screen.getByRole('button', { name: /^Forget “/ }))
  await screen.findByText('Nothing yet.')
  expect(requests.map(entry => entry.method)).toEqual(['GET', 'POST', 'PUT', 'DELETE'])
})

it('lets the user explicitly replace an older fact while keeping it as history', async () => {
  const old = updated('I commute by bus')
  const suggestion = { ...updated('I now commute by bicycle'), id: 'memory-2', status: 'suggested', source: 'conversation_fact' }
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method) return jsonResponse([suggestion, old])
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ supersededMemoryId: 'memory-1' })
    return jsonResponse({ ...suggestion, status: 'active' })
  })
  vi.stubGlobal('fetch', fetchMock)

  render(<MemoryPanel />)
  await screen.findByText('I now commute by bicycle')
  fireEvent.click(screen.getByRole('button', { name: 'It replaces an older one' }))
  fireEvent.change(screen.getByLabelText('Which one does it replace?'), { target: { value: 'memory-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Replace it' }))
  await screen.findByText(/Something newer took its place/)
  expect(screen.getByText('I commute by bus')).toBeVisible()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('shows a provider error without pretending a memory was saved', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method) return jsonResponse([])
    return jsonResponse({ status: 409, title: 'Memory is full. Delete an old memory.' }, 409)
  }))

  render(<MemoryPanel />)
  await screen.findByText('Nothing yet.')
  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), {
    target: { value: 'I like tea' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Remember this' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Memory is full'))
  expect(screen.queryByText('I like tea', { selector: 'p' })).not.toBeInTheDocument()
})

it('asks once, in its own place, before forgetting everything', async () => {
  const methods: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    methods.push(init?.method ?? 'GET')
    return init?.method === 'DELETE' ? new Response(null, { status: 204 }) : jsonResponse([updated('I prefer Saturdays')])
  }))
  render(<MemoryPanel />)
  await screen.findByText('I prefer Saturdays')
  fireEvent.click(screen.getByRole('button', { name: 'Forget everything' }))
  fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
  expect(methods).toEqual(['GET'])
  fireEvent.click(screen.getByRole('button', { name: 'Forget everything' }))
  fireEvent.click(screen.getByRole('button', { name: 'Forget everything' }))
  await screen.findByText('Nothing yet.')
  expect(methods).toEqual(['GET', 'DELETE'])
})

it('keeps Save unavailable until the initial list has loaded, so a stale list cannot overwrite a new save', async () => {
  const requests: string[] = []
  let releaseList: (value: Response) => void = () => undefined
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    requests.push(method)
    if (method === 'GET') {
      return new Promise<Response>(resolve => { releaseList = resolve })
    }
    const payload = JSON.parse(String(init?.body)) as { content: string }
    return jsonResponse({ ...updated(payload.content), id: 'memory-2' }, 201)
  }))

  render(<MemoryPanel />)
  expect(await screen.findByText('Loading…')).toBeVisible()
  const save = screen.getByRole('button', { name: 'Remember this' })
  expect(save).toBeDisabled()
  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), { target: { value: 'I like tea' } })
  fireEvent.click(save) // must be a no-op while the list is still loading
  expect(requests).toEqual(['GET'])

  releaseList(jsonResponse([updated('I prefer Saturdays')]))
  await screen.findByText('I prefer Saturdays')
  await waitFor(() => expect(save).toBeEnabled())
  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), { target: { value: '' } })
  fireEvent.click(save) // empty content; still must not POST
  expect(requests).toEqual(['GET'])

  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), { target: { value: 'I like tea once more' } })
  fireEvent.click(save)
  await screen.findByText('I like tea once more')
  expect(requests).toEqual(['GET', 'POST'])
})

it('ignores an older load that finishes after a new memory was saved', async () => {
  const pending: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method) return new Promise<Response>(resolve => { pending.push(resolve) })
    return jsonResponse(updated('I enjoy tea'), 201)
  }))

  render(<StrictMode><MemoryPanel /></StrictMode>)
  await waitFor(() => expect(pending).toHaveLength(2))
  await act(async () => { pending[1](jsonResponse([])) })
  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), { target: { value: 'I enjoy tea' } })
  fireEvent.click(screen.getByRole('button', { name: 'Remember this' }))
  await screen.findByText('I enjoy tea')
  await act(async () => { pending[0](jsonResponse([])) })
  expect(screen.getByText('I enjoy tea')).toBeVisible()
})

it('reports a failed initial load instead of presenting it as an empty memory list', async () => {
  const requests: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(init?.method ?? 'GET')
    return new Response(null, { status: 500 })
  }))
  render(<MemoryPanel />)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not load'))
  expect(screen.queryByText('Nothing yet.')).not.toBeInTheDocument()
  const save = screen.getByRole('button', { name: 'Remember this' })
  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), {
    target: { value: 'I like tea' },
  })
  expect(save).toBeDisabled()
  fireEvent.click(save) // must not add while the real list is still unknown
  expect(requests).toEqual(['GET'])
})

it('retries a failed load and then shows and extends the real saved memories', async () => {
  let failing = true
  const requests: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(init?.method ?? 'GET')
    if (failing) return new Response(null, { status: 500 })
    if (init?.method === 'POST') {
      const payload = JSON.parse(String(init.body)) as { content: string }
      return jsonResponse({ ...updated(payload.content), id: 'memory-2' }, 201)
    }
    return jsonResponse([updated('I prefer Saturdays')])
  }))

  render(<MemoryPanel />)
  const retry = await screen.findByRole('button', { name: 'Try again' })
  expect(screen.queryByText('I prefer Saturdays')).not.toBeInTheDocument()

  failing = false
  fireEvent.click(retry)
  await screen.findByText('I prefer Saturdays')
  expect(screen.queryByText(/Could not load/)).not.toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('What should chomiii remember?'), {
    target: { value: 'I like tea' },
  })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remember this' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Remember this' }))
  await screen.findByText('I like tea')
  expect(screen.getByText('I prefer Saturdays')).toBeVisible()
  expect(requests).toEqual(['GET', 'GET', 'POST'])
})

it('says what forgetting cannot undo, and that a memory can be wrong', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'GET') return jsonResponse([updated('I prefer Saturdays')])
    throw new Error('Unexpected memory request')
  }))
  render(<MemoryPanel />)
  await screen.findByText('I prefer Saturdays')
  expect(screen.getByText(/does not take back what was already sent/)).toBeVisible()
  expect(screen.getByText(/can also get things wrong/)).toBeVisible()
})

it('asks about a guess, and only keeps it after a yes', async () => {
  const guess = { ...updated('I may prefer weekend shopping'), source: 'inferred', status: 'suggested', confidence: 0.76 }
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${String(input)}`)
    return jsonResponse(init?.method ? { ...guess, status: 'active' } : [guess])
  }))
  render(<MemoryPanel />)
  expect(await screen.findByText(/Is it right\?/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Yes, keep it' }))
  await waitFor(() => expect(screen.queryByText(/Is it right\?/)).not.toBeInTheDocument())
  expect(calls).toEqual(['GET /api/memories', 'POST /api/memories/memory-1/approve'])
})

it('has no words that only a programmer would know', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([updated('I prefer Saturdays')])))
  const { container } = render(<MemoryPanel />)
  await screen.findByText('I prefer Saturdays')
  expect(container.textContent).not.toMatch(/token|cookie|session|API|provider|probabilistic|confidence|extract|—/i)
})
