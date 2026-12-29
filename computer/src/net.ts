// One way out for every call to the hosted half and to the model. Opening a new
// secure connection costs several trips before the first word is sent, so the
// connections stay open between calls. HTTPS_PROXY and NO_PROXY are respected.
import { EnvHttpProxyAgent, fetch as send, type RequestInit, type Response } from 'undici'

export type { Response }
const lines = new EnvHttpProxyAgent({ keepAliveTimeout: 120_000, keepAliveMaxTimeout: 600_000, connect: { timeout: 20_000 }, headersTimeout: 0, bodyTimeout: 0 })

export function fetch(url: string, init: RequestInit = {}): Promise<Response> { return send(url, { ...init, dispatcher: lines }) }
