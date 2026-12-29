/**
 * Where the server answers. Overridable at build time with VITE_API_BASE_URL, e.g.
 * `VITE_API_BASE_URL=http://localhost:8080/api` for a cross-origin deployment;
 * the default `/api` relies on the Vite development proxy to the backend.
 */
export function healthUrl(): string {
  const base = import.meta.env.VITE_API_BASE_URL
  if (typeof base === 'string' && base.length > 0) {
    return `${base.replace(/\/$/, '')}/health`
  }
  return '/api/health'
}
