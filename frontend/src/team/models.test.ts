import { expect, it } from 'vitest'
import { goodModel } from './models'

it('picks the newest everyday model of a provider, whatever order the list is in', () => {
  expect(goodModel('gemini', ['models/gemini-embedding-2', 'models/gemini-2.5-flash', 'models/gemini-3.5-flash', 'models/gemini-3.5-flash-lite', 'models/gemini-3.5-flash-image'])).toBe('models/gemini-3.5-flash')
  expect(goodModel('openai', ['gpt-5', 'gpt-5.2', 'gpt-5.2-mini', 'gpt-audio', 'gpt-4.1'])).toBe('gpt-5.2')
})
it('does not take a date for a version', () => {
  expect(goodModel('anthropic', ['claude-sonnet-4-20250514', 'claude-sonnet-4-6', 'claude-haiku-4-5-20251001'])).toBe('claude-sonnet-4-6')
})
it('takes what is installed on the owner’s own computer', () => {
  expect(goodModel('ollama', ['qwen3:8b', 'llama3.1:8b'])).toBe('qwen3:8b')
})
it('leaves the choice to the owner when it cannot tell', () => {
  expect(goodModel('openai', ['something-else'])).toBeUndefined()
  expect(goodModel('custom', ['a', 'b'])).toBeUndefined()
  expect(goodModel('custom', ['only-one'])).toBe('only-one')
  expect(goodModel('gemini', [])).toBeUndefined()
})
