import { afterEach, expect, it, vi } from 'vitest'
import { healthUrl } from './health'

afterEach(() => { vi.unstubAllEnvs() })

it('asks the same site unless another server was chosen at build time', () => {
  expect(healthUrl()).toBe('/api/health')
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:9000/')
  expect(healthUrl()).toBe('http://localhost:9000/health')
})
