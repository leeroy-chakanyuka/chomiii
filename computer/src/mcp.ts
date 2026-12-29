// Extra tools from MCP servers listed in mcp.json, in the format other apps use.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

interface ServerConfig { command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string> }
export interface McpTool { server: string; name: string; description: string; schema: object; readOnly: boolean; call(args: unknown): Promise<string> }

export async function connectMcp(root: string, log: (line: string) => void): Promise<{ tools: McpTool[]; close(): Promise<void> }> {
  const file = path.join(root, 'mcp.json')
  if (!existsSync(file)) return { tools: [], close: async () => {} }
  const servers = (JSON.parse(readFileSync(file, 'utf8')) as { mcpServers?: Record<string, ServerConfig> }).mcpServers ?? {}
  const clients: Client[] = []
  const tools: McpTool[] = []
  await Promise.all(Object.entries(servers).map(async ([server, config]) => {
    try {
      const client = new Client({ name: 'chomiii', version: '0.2.0' })
      if (config.url) await client.connect(new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers ?? {} } }))
      else if (config.command) await client.connect(new StdioClientTransport({ command: config.command, args: config.args ?? [],
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...config.env }, stderr: 'ignore' }))
      else throw new Error('needs a command or a url')
      clients.push(client)
      for (const tool of (await client.listTools()).tools) {
        tools.push({ server, name: tool.name, description: (tool.description ?? '').slice(0, 1_000), schema: tool.inputSchema,
          readOnly: tool.annotations?.readOnlyHint === true, async call(args) {
            const result = await client.callTool({ name: tool.name, arguments: args as Record<string, unknown> }, undefined, { timeout: 120_000 })
            const text = (result.content as { type: string; text?: string }[]).map(item => item.text ?? `[${item.type}]`).join('\n')
            if (result.isError) throw new Error(text.slice(0, 1_000) || 'The tool failed.')
            return text.slice(0, 20_000)
          } })
      }
      log(`Connected extra tools: ${server}`)
    } catch (error) {
      log(`Could not connect extra tools "${server}": ${(error as Error).message}`)
    }
  }))
  return { tools, close: async () => { await Promise.all(clients.map(client => client.close().catch(() => {}))) } }
}
