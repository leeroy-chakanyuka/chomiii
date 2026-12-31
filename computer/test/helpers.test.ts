import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { Model, PRESETS, type Message } from '../src/model.ts'
import { openOffice } from './office.ts'

const said = (messages: Message[]) => messages.map(message => message.content ?? '').join('\n')

test('helpers look things up side by side and bring back only their answer', { timeout: 60_000 }, async () => {
  const office = await openOffice()
  try {
    const { world } = office, port = new URL(world.url).port
    let inside = 0, most = 0
    const place = (price: number) => async () => {
      most = Math.max(most, ++inside)
      await new Promise(resolve => setTimeout(resolve, 200))
      inside--
      return `<h1>Pizza</h1><p>Margherita R${price}</p><p>A very long story about dough.</p>`
    }
    world.sites = { 'pretend-luigi': place(95), 'pretend-mario': place(110) }
    const tools: string[][] = []
    world.think = (messages, offered) => {
      const page = messages.at(-1)!.content ?? ''
      if (messages[0]!.content!.startsWith('You look one thing up')) {
        tools.push(offered)
        const name = /pretend-\w+/.exec(messages[1]!.content!)![0]
        return page.includes('Margherita') ? { say: `${name}: ${/R\d+/.exec(page)![0]}` } : { do: [['open', { url: `http://${name}.localhost:${port}/` }]] }
      }
      return messages.at(-1)!.role === 'tool' ? { say: page.includes('pretend-luigi: R95') && page.includes('pretend-mario: R110') ? 'Luigi is cheaper.' : page }
        : { do: [['look_into', { questions: ['Price of a margherita at pretend-luigi?', 'Price of a margherita at pretend-mario?'] }]] }
    }
    await office.run(office.job({ goal: 'Where is the pizza cheapest?' })).work()
    assert.equal(office.ended[0]?.text, 'Luigi is cheaper.')
    assert.equal(most, 2, 'both pages were open at the same time')
    assert.ok(tools.every(offered => offered.join() === 'search,open'), 'a helper can only read')
    assert.ok(!said(world.asked.at(-1)!).includes('dough'), 'what the helpers read stays with them')
    assert.equal(office.asks.length, 0)
  } finally { await office.close() }
})

test('the backup model steps in when the first one has no credit', async () => {
  const seen: { model: string; messages: Message[] }[] = []
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw) as { model: string; messages: Message[] }
    seen.push(body)
    if (body.model === 'first') return void response.writeHead(402, { 'content-type': 'application/json' }).end('{"error":{"message":"Insufficient Balance"}}')
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"choices":[{"message":{"role":"assistant","content":"Here I am."}}]}')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    const settings = (model: string) => ({ provider: 'custom', baseUrl, apiKey: '', model })
    const messages: Message[] = [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello', reasoning_content: 'private notes' }, { role: 'user', content: 'Still there?' }]
    const reply = await new Model(settings('first'), new Model(settings('second'))).next(messages, [], new AbortController().signal, 'first')
    assert.equal(reply.content, 'Here I am.')
    assert.deepEqual(seen.map(body => body.model), ['first', 'second'])
    assert.equal(seen[1]!.messages[1]!.reasoning_content, undefined)
    await assert.rejects(new Model(settings('first')).next(messages, [], new AbortController().signal), /no credit/)
  } finally { server.close() }
})

test('a tool call that the model writes out as words is asked for again, and the owner never sees it', async () => {
  const spilled = '<｜｜DSML｜｜ calls> <｜｜DSML｜｜ invoke name="browser_read"> <｜｜DSML｜｜ parameter name="find" string="true">ZNZ 3:20</｜｜DSML｜｜ parameter> </｜｜DSML｜｜ invoke> </｜｜DSML｜｜ calls>'
  const stream = (words: string) => words.match(/.{1,9}/gs)!.map(piece => `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`).join('') + 'data: [DONE]\n\n'
  let asked = 0, always = false
  const server = createServer(async (request, response) => {
    for await (const _ of request) { /* read to the end */ }
    asked++
    response.writeHead(200, { 'content-type': 'text/event-stream' }).end(stream(always || asked === 1 ? spilled : 'The cheapest is R6 573.'))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const model = new Model({ provider: 'custom', apiKey: '', baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, model: 'm' })
    const heard: string[] = []
    const reply = await model.next([{ role: 'user', content: 'Cheapest flight?' }], [], new AbortController().signal, undefined, words => heard.push(words))
    assert.equal(reply.content, 'The cheapest is R6 573.')
    assert.equal(asked, 2, 'asked once more')
    assert.ok(!heard.some(words => words.includes('DSML')), 'the owner never saw the tool call')
    assert.equal(heard.at(-1), 'The cheapest is R6 573.')
    // An answer may speak of such a tag further down. Only one that begins with it, or uses the model's own marks, is a spilled call.
    always = true
    await assert.rejects(model.next([{ role: 'user', content: 'Cheapest flight?' }], [], new AbortController().signal), /wrote its next step out as text/)
  } finally { server.close() }
})

test('a turn that was written without thinking does not stop a model that thinks', async () => {
  const bodies: { thinking: { type: string }; messages: Message[] }[] = []
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    bodies.push(JSON.parse(raw) as typeof bodies[number])
    response.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: {"choices":[{"delta":{"content":"Ready."}}]}\n\ndata: [DONE]\n\n')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  // A provider goes by its address.
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  PRESETS.pretend = { ...PRESETS.deepseek!, baseUrl }
  try {
    const model = new Model({ provider: 'custom', apiKey: 'x', baseUrl, model: 'm' })
    const call = (id: string) => [{ id, type: 'function' as const, function: { name: 'look', arguments: '{}' } }]
    const messages: Message[] = [{ role: 'user', content: 'Go.' }, { role: 'assistant', content: '', tool_calls: call('a'), reasoning_content: 'Hm.' } as Message, { role: 'tool', tool_call_id: 'a', content: 'x' },
      { role: 'assistant', content: '', tool_calls: call('b') }, { role: 'tool', tool_call_id: 'b', content: 'y' }]
    await model.next(messages, [], new AbortController().signal)
    await model.next(messages, [], new AbortController().signal, undefined, undefined, true)
    assert.deepEqual(bodies.map(body => body.thinking.type), ['enabled', 'disabled'])
    // DeepSeek refuses the whole conversation when one of its own messages comes back without this.
    assert.deepEqual(bodies[0]!.messages.filter(message => message.role === 'assistant').map(message => (message as { reasoning_content?: string }).reasoning_content), ['Hm.', ''])
  } finally { delete PRESETS.pretend; server.close() }
})
