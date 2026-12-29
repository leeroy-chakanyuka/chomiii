import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TeamMessage, ThreadDetail } from './api'
import { useOutbox } from './useOutbox'

let calls: { path: string; body: Record<string, unknown> }[] = []
let answer: () => Response | Promise<Response>
const json = (value: unknown, status = 201) => new Response(JSON.stringify(value), { status })
const message = (id: string, seq: number): TeamMessage => ({ id, seq, author: 'user', botId: null, runId: null, text: 'Hello', at: '2026-12-28T09:00:00Z' })
const detail = (chat: string, messages: TeamMessage[]) => ({ thread: { id: chat }, messages }) as ThreadDetail

beforeEach(() => {
  localStorage.clear()
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    calls.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> })
    return answer()
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('gives every message its own key, also on a page without https, where the browser makes none', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  answer = () => json(message('m1', 1))
  const { result } = renderHook(() => useOutbox())
  await act(() => result.current.say('chat-1', 'Hello'))
  await act(() => result.current.say('chat-1', 'Hello again'))
  const keys = calls.map(call => String(call.body.key))
  expect(new Set(keys).size).toBe(2)
  for (const key of keys) expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

it('keeps a message that did not arrive, and sends the very same one again', async () => {
  answer = () => { throw new TypeError('offline') }
  const { result } = renderHook(() => useOutbox())
  await act(() => result.current.say('chat-1', 'Hello'))
  const [failed] = result.current.outbox
  expect(failed).toMatchObject({ chat: 'chat-1', text: 'Hello', state: 'failed' })
  expect(failed.problem).toMatch(/No connection/)

  answer = () => json(message('m1', 1))
  await act(() => result.current.retry(failed.key))
  expect(calls.map(call => call.path)).toEqual(['/api/team/threads/chat-1/messages', '/api/team/threads/chat-1/messages'])
  // The same key twice, so a lost reply never makes two messages.
  expect(calls[1].body).toEqual(calls[0].body)
  expect(result.current.outbox[0].state).toBe('sent')
})

it('starts a chat once, however often it is tried', async () => {
  const started = vi.fn()
  answer = () => json({ title: 'Broken' }, 500)
  const { result } = renderHook(() => useOutbox())
  await act(async () => { expect(await result.current.start('Hello', 'bot-2')).toBeNull() })
  const [failed] = result.current.outbox
  expect(failed.problem).toBe('Broken')

  answer = () => json({ id: calls[0].body.id })
  await act(async () => started(await result.current.retry(failed.key)))
  expect(calls[1].body).toEqual({ id: calls[0].body.id, text: 'Hello', botId: 'bot-2' })
  expect(started).toHaveBeenCalledWith(calls[0].body.id)
})

it('lets go of a message once the chat shows it, and not before', async () => {
  answer = () => json(message('m2', 2))
  const { result } = renderHook(() => useOutbox())
  await act(() => result.current.say('chat-1', 'Hello'))
  act(() => result.current.settle(detail('chat-1', [message('m1', 1)])))
  expect(result.current.outbox).toHaveLength(1)
  act(() => result.current.settle(detail('chat-2', [message('m2', 2)])))
  expect(result.current.outbox).toHaveLength(1)
  act(() => result.current.settle(detail('chat-1', [message('m1', 1), message('m2', 2)])))
  expect(result.current.outbox).toHaveLength(0)
})

it('still has the text after the page was closed in the middle of sending', async () => {
  answer = () => new Promise(() => {})
  const first = renderHook(() => useOutbox())
  act(() => { void first.result.current.say('chat-1', 'Do not lose me') })
  await waitFor(() => expect(first.result.current.outbox[0].state).toBe('sending'))
  first.unmount()
  const { result } = renderHook(() => useOutbox())
  expect(result.current.outbox).toMatchObject([{ text: 'Do not lose me', state: 'failed' }])
})

it('hands the text back for editing', async () => {
  answer = () => json({ title: 'Too long' }, 400)
  const { result } = renderHook(() => useOutbox())
  await act(() => result.current.say('chat-1', 'Hello'))
  act(() => result.current.take(result.current.outbox[0].key))
  expect(result.current.outbox).toEqual([])
})
