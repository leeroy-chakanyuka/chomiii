// Works one job through to the end: think, ask if needed, act, write it down.
import { ApiError, type Api, type Decision, type Finished, type Job, type Note, type Step } from './api.ts'
import { help } from './helper.ts'
import { ownUp, secondHand, skipped } from './honest.ts'
import { Journal } from './journal.ts'
import { Friendly, type Message, type Model, type ToolCall } from './model.ts'
import { fit, opening, spokenTime } from './prompt.ts'
import { search } from './search.ts'
import { after, Late, within } from './time.ts'
import { Refused, toolsFor, type Args, type Context, type Deal, type Question, type Tool } from './tools.ts'

const MAX_TURNS = 100
/** A model that is just writing its answer when the time is up may finish it. After that it gets one last, short go. Both as parts of the time for looking. */
const GRACE = 0.2, LAST = 0.45
/** After this many seconds of only looking, each round comes with a reminder that somebody is waiting. */
const NUDGE = 5
/** A search service that needs longer than this, in milliseconds, is having a bad day. */
const QUICK = 4_000
/** Models on your own computer are slower, and there is nobody to hurry for. */
const local = (address: string) => /^https?:\/\/(localhost|127\.|\[::1\]|host\.docker)/.test(address) ? 5 : 1

export interface Desk extends Pick<Context, 'api' | 'browsers' | 'google' | 'env' | 'store' | 'mcp' | 'shops'> {
  model(): Model
  /** Where that model lives. */
  readonly modelAddress: string
  /** Listens for an answer from now on, whenever the job gets round to needing it. */
  expectAnswer(runId: string, askId: string): Promise<Decision>
  expectResult(runId: string, childId: string): Promise<Finished>
  /** Frees this job's place for another one while it waits. */
  idle<T>(runId: string, wait: Promise<T>): Promise<T>
  /** Keeps the next poll back until this call is done, so the two cannot cross. */
  settle<T>(work: Promise<T>): Promise<T>
  /** The program is closing: stop where we are and write nothing more down. */
  readonly leaving: AbortSignal
}

/** The steps that change what the job's own page shows. Each of them leaves a picture for the owner's chat. */
const PICTURED = /^(browser_(open|scroll|back|click|type|choose)|basket_add|checkout|buy_again|pay|hand_over)$/
interface Item { id: string; seq: number; tool?: Tool; name: string; args: Args; asked?: { id: string; ask: string; reply: Decision | Promise<Decision> }[]; error?: Error }

export class Run {
  readonly job: Job
  readonly journal: Journal
  readonly stop = new AbortController()
  private readonly desk: Desk
  private readonly context: Context
  private readonly tools: Map<string, Tool>
  private readonly news: News
  /** Questions about money that the owner is still thinking about. */
  private readonly open = new Map<string, Promise<void>>()
  /** When the owner last had a say, and whether this job has done anything since but look around. */
  private since = performance.now()
  private looking = true
  private readonly begun = performance.now()
  private thinking = 0
  private thoughts = 0
  /** How long each tool ran, and how often, and how long the owner was waited for: the log says where a slow job lost its time. */
  private readonly took = new Map<string, { times: number; ms: number }>()
  /** Why an answer was sent back for one more step, for the log. */
  readonly sentBack: string[] = []
  private clock<T>(name: string, work: Promise<T>): Promise<T> {
    const from = performance.now(), spent = this.took.get(name) ?? { times: 0, ms: 0 }
    this.took.set(name, spent)
    return work.finally(() => { spent.times++; spent.ms += performance.now() - from })
  }

  constructor(job: Job, desk: Desk) {
    this.job = job
    this.desk = desk
    this.journal = new Journal(desk.store.folder('jobs'), job.id)
    this.context = { ...desk, job, tab: { chat: job.threadId, run: job.id }, seen: new Map(), answers: new Map(), shelf: new Map(), found: [], basket: new Map(), typed: '',
      // A teammate may pass on something it read on the web.
      tainted: job.origin === 'teammate' || this.journal.find('result').some(entry => entry.outside),
      deals: this.journal.find('deals').at(-1)?.deals.map(deal => ({ ...deal })) ?? [],
      saveDeals: () => this.journal.write({ t: 'deals', deals: this.context.deals.map(deal => ({ ...deal })) }),
      settled: async deal => { await this.owner(this.open.get(deal.id) ?? Promise.resolve()); this.since = performance.now() },
      leaving: this.stop.signal,
      search: (words, tab) => search(words, { browsers: desk.browsers, mind: desk.model(), env: desk.env, tab, signal: this.stop.signal }),
      quick: words => { const mind = desk.model(); return mind.searches ? within(mind.search(words, this.stop.signal), QUICK, this.stop.signal).then(hits => hits ?? []) : null },
      help: (name, question) => help({ chat: job.threadId, job: job.id, name, question, seconds: Math.max(Math.min(this.left() / 1000, desk.env.lookSeconds * 0.7 * local(desk.modelAddress)), 5), time: spokenTime(desk.env.now(), desk.env.timezone),
        model: desk.env.helperModel || job.bot.model || undefined, signal: this.stop.signal }, desk.browsers, desk.model(), desk.env),
      handOff: async body => {
        const from = performance.now(), { runId } = await desk.settle(desk.api.child(job.id, body))
        // The teammate has a clock of its own.
        return desk.idle(job.id, desk.expectResult(job.id, runId)).finally(() => { this.since += performance.now() - from })
      } }
    this.tools = toolsFor(this.context)
    this.news = new News(desk.api, job.id, () => this.stop.abort())
    for (const deal of this.context.deals) if (deal.said === 'waiting') this.listen(deal, desk.expectAnswer(job.id, deal.ask))
  }

  /** The owner's answer about money may come at any moment. It is written down like anything else they say. */
  private listen(deal: Deal, reply: Decision | Promise<Decision>): void {
    const over = Promise.resolve(reply).then(answer => {
      deal.said = answer.status === 'denied' || answer.status === 'closed' ? 'no' : 'yes'
      this.context.saveDeals()
      this.journal.write({ t: 'note', seq: 0, text: `${deal.said === 'yes' ? 'Yes' : 'No'} to "${deal.question}"${answer.answer ? `. ${answer.answer}` : ''}` })
      const [turn, index] = deal.id.split('.').map(Number) as [number, number]
      const last = this.news.last(turn * 100 + index)
      if (last) this.news.step({ ...last, state: deal.said === 'yes' ? 'done' : 'refused' })
    })
    over.catch(() => {}) // A stopped job may never come back to read it.
    this.open.set(deal.id, over)
  }

  /** How many milliseconds this job may still work before it has to come back to the owner. */
  private left(): number {
    const { lookSeconds, workSeconds } = this.desk.env
    return (this.looking && !this.context.deals.length ? lookSeconds : workSeconds) * 1000 * local(this.desk.modelAddress) - (performance.now() - this.since)
  }

  get seenSeq(): number { return this.journal.seen(this.job.seenSeq) }

  add(note: Note): void {
    if (note.seq <= this.seenSeq) return
    this.journal.write({ t: 'note', seq: note.seq, text: note.text })
    this.since = performance.now()
  }

  async work(): Promise<void> {
    let end: { status: 'done' | 'failed' | 'cancelled'; text: string }
    try {
      end = this.journal.find('final')[0] ?? await this.think()
    } catch (error) {
      if (this.stop.signal.aborted || (error instanceof ApiError && error.status === 410)) end = { status: 'cancelled', text: '' }
      else if (error instanceof ApiError) throw error
      else end = { status: 'failed', text: error instanceof Friendly ? error.message : `Something went wrong on your computer: ${plain(error)}` }
    }
    if (end.status !== 'cancelled' && !this.journal.find('final').length) this.journal.write({ t: 'final', status: end.status, text: end.text })
    await this.desk.settle(this.desk.api.finish(this.job.id, { status: end.status, text: end.text.slice(0, 40_000), seenSeq: this.seenSeq, steps: this.news.rest() }))
    this.journal.remove()
    this.context.shops.letGo(this.job.id)
    await this.desk.browsers.release(this.context.tab)
  }

  private async think(): Promise<{ status: 'done'; text: string }> {
    const { journal } = this
    if (!journal.find('start').length) journal.write({ t: 'start', seq: this.job.seenSeq, messages: opening(this.job, this.context.env.timezone, this.context.env.now(), this.context.shops.orders()) })
    const replayed = this.replay()
    const { messages } = replayed
    let { turn, read } = replayed
    let muddled = 0, pointed = false, sourced = false
    // Pick up a turn that was cut short.
    const last = messages.at(-1)
    if (last?.role === 'assistant') {
      if (!last.tool_calls?.length) return { status: 'done', text: last.content ?? '' }
      messages.push(...await this.act(turn, last.tool_calls))
    }
    for (;;) {
      this.stop.signal.throwIfAborted()
      for (const note of journal.find('note').slice(read)) { messages.push(added(note.text)); read++ }
      const late = this.left() <= 0, over = late || turn >= MAX_TURNS
      if (over) messages.push({ role: 'user', content: this.looking && late ? 'The time for looking is up. Answer the owner now with what you have found, with prices and links, and say what you could not check.'
        : 'You have used all your time for this job. Stop now and tell the owner what is done and what is left. They can say "carry on".' })
      const pace = this.desk.env.lookSeconds * 1000 * local(this.desk.modelAddress), most = over ? LAST * pace : this.left() + GRACE * pace
      const from = performance.now(), speak = this.news.speaker()
      let reply: Message, words = ''
      try {
        reply = await within(this.desk.model().next(fit(messages), over ? [] : [...this.tools.values()].map(tool => tool.spec),
          AbortSignal.any([this.stop.signal, after(most)]), this.job.bot.model || undefined, said => { words = said; speak(said) }, over || this.clear(messages)), most, this.stop.signal)
      } catch (error) {
        await this.steady()
        // The model itself was too slow. Then it is told to answer, and after that we say what we have without it.
        if (this.stop.signal.aborted || (this.left() > 0 && !(error instanceof Late))) throw error
        // Half an answer that the owner has been reading along with beats none.
        if (over) return { status: 'done', text: words.length > 80 ? `${words.trimEnd()}...\n\n(I ran out of time here. Say "carry on" and I will finish it.)` : this.withoutModel() }
        continue
      } finally { this.thinking += performance.now() - from; this.thoughts++ }
      await this.steady()
      // Nothing is over while the owner still has a question about it.
      if (!reply.tool_calls?.length && !over) for (const deal of this.context.deals) if (deal.said === 'waiting') await this.context.settled(deal)
      // Something the owner said while the model was thinking comes first.
      if (!reply.tool_calls?.length && !over && journal.find('note').length > read) continue
      // Now and then a model writes its tool calls out as words. Nobody should get that for an answer.
      if (!reply.tool_calls?.length && !over && muddled < 2 && this.writtenOut(reply.content ?? '')) {
        muddled++
        messages.push({ role: 'user', content: 'That came out as text, so no tool was called. Call the tools themselves, or answer the owner in plain words.' })
        continue
      }
      // The owner pointed at a site, a search quoted it, and the site itself was never asked: that is worth one more step.
      const past = !reply.tool_calls?.length && !over && !pointed && this.looking ? skipped(this.job.goal, messages, this.context.browsers.triedIn(this.context.tab.chat)) : null
      if (past) {
        pointed = true
        this.sentBack.push(`${past} not opened itself`)
        messages.push({ role: 'user', content: `You have not opened ${past} itself: what a search quotes from it is second hand. Read the page there now, with web_read, then answer. If it cannot be read, begin your answer by saying so.` })
        continue
      }
      // A price or a date that only a search result or another site showed is not the named site's word: read it there, or say so first.
      // Only for a job that looked things up: what a job did in a shop is on that shop's pages, and the cards guard which shop.
      const loose = !reply.tool_calls?.length && !over && !sourced && this.looking ? secondHand(this.job.goal, reply.content ?? '', messages, host => this.context.browsers.shownBy(this.context.tab.chat, host)) : null
      if (loose) {
        sourced = true
        this.sentBack.push(`${loose.figures.join(', ')} not on ${loose.named}`)
        messages.push({ role: 'user', content: `Your answer gives ${loose.figures.slice(0, 3).join(', ')}, but no page of ${loose.named} that you read shows ${loose.figures.length > 1 ? 'them' : 'it'}: ${loose.figures.length > 1 ? 'they are' : 'it is'} from ${loose.from}. If ${loose.named} has a page that shows ${loose.figures.length > 1 ? 'them' : 'it'}, read that page now, once. If it has none, or the page will not open, answer again and begin by saying that ${loose.named} itself did not show ${loose.figures.length > 1 ? 'them' : 'it'}, and where ${loose.figures.length > 1 ? 'they are' : 'it is'} from.` })
        continue
      }
      turn++
      journal.write({ t: 'assistant', message: reply, read })
      messages.push(reply)
      if (!reply.tool_calls?.length || over) return { status: 'done', text: this.writtenOut(reply.content ?? '') ? this.withoutModel() : ownUp(reply.content ?? 'I ran out of steps for this job.', this.job.goal, messages) }
      const results = await this.act(turn, reply.tool_calls), waited = Math.round((performance.now() - this.since) / 1000)
      // Left alone, a model goes on checking what it already knows.
      if (this.looking && waited > NUDGE) results.at(-1)!.content += `\n[The owner has waited ${waited} seconds. If this is enough to be useful, answer now and say what is missing.]`
      messages.push(...results)
    }
  }

  /** Whether everything the last turn brought back speaks for itself. */
  private clear(messages: Message[]): boolean {
    const at = messages.findLastIndex(message => message.role !== 'tool'), calls = messages[at]?.tool_calls
    return !!calls?.every((call, index) => this.tools.get(call.function.name)?.clear?.(messages[at + 1 + index]?.content ?? ''))
  }

  /** What was found, in our own words, for when the model does not manage to say it. */
  /** Whether this is a tool call written out as words, which a model does when it loses the thread. */
  private writtenOut(text: string): boolean {
    return new RegExp(`^\\s*(<[|｜]?\\/?(tool|function)[_ ▁]?calls?\\b|<(invoke|${[...this.tools.keys()].join('|')})\\b)`, 'i').test(text)
  }

  private withoutModel(): string {
    const shelf = [...this.context.shelf.values()].filter(item => !item.soldOut).slice(0, 8).map(item => `- [${item.name}](${item.address}), ${item.price}`)
    const pages = [...new Map(this.context.found.map(hit => [hit.address, `- [${hit.title}](${hit.address})`])).values()].slice(0, 6), found = shelf.length ? shelf : pages
    return found.length ? `I ran out of time before I could write this up. I have not compared these for you yet, but this is what I found:\n${found.join('\n')}\nSay "carry on" and I will finish it.`
      : `I ran out of time before I found anything useful. ${this.spent()} Say "carry on" and I will try again.`
  }

  /** Where the time went, for the owner and for the log. */
  spent(): string {
    const all = (performance.now() - this.begun) / 1000, model = this.thinking / 1000
    return `It took ${all.toFixed(1)} seconds: ${model.toFixed(1)} waiting for the model, asked ${this.thoughts === 1 ? 'once' : `${this.thoughts} times`}, and ${Math.max(all - model, 0).toFixed(1)} for everything else.`
  }

  /** Which tools the time went to, slowest first. They can run side by side, so this can add up to more than the job took. */
  where(): string {
    return [...this.took].filter(([, spent]) => spent.ms >= 50).sort((a, b) => b[1].ms - a[1].ms).slice(0, 8)
      .map(([name, spent]) => `${name} ${(spent.ms / 1000).toFixed(1)} s${spent.times > 1 ? ` in ${spent.times}` : ''}`).join(', ')
  }

  /** Rebuilds the conversation with the model exactly as it was. */
  private replay(): { messages: Message[]; turn: number; read: number } {
    const messages: Message[] = []
    const results = new Map(this.journal.find('result').map(entry => [entry.id, entry.content]))
    const notes = this.journal.find('note')
    let turn = 0, read = 0
    for (const entry of this.journal.entries) {
      if (entry.t === 'start') messages.push(...entry.messages)
      if (entry.t !== 'assistant') continue
      const before = messages.at(-1)
      if (before?.role === 'assistant') before.tool_calls?.forEach((call, index) => messages.push({ role: 'tool', tool_call_id: call.id, content: results.get(`${turn}.${index}`) ?? '' }))
      messages.push(...notes.slice(read, entry.read).map(note => added(note.text)), entry.message)
      read = entry.read
      turn++
    }
    return { messages, turn, read }
  }

  /** While the program closes, things fail because of the closing. None of that is news for the diary. */
  private async steady(): Promise<void> { if (this.desk.leaving.aborted) await new Promise(() => {}) }

  // ---- one turn: ask for everything first, then do things in order ---------------

  private async act(turn: number, calls: ToolCall[]): Promise<Message[]> {
    const items = calls.map((call, index) => this.item(turn, index, call))
    const done = new Map(this.journal.find('result').map(entry => [entry.id, entry.content]))
    const left = items.filter(item => !done.has(item.id))
    // Somebody has to be in People before anything in the same breath can be sent to them.
    const begun = new Map(left.filter(item => item.tool?.first && !this.context.tainted).map(item => [item.id, this.perform(item, turn)]))
    await Promise.allSettled(begun.values())
    await this.clock('the owner', this.ask(left.filter(item => item.tool?.together && !this.interrupted(item)), turn))
    // Things that have nothing to do with each other happen side by side. The rest keeps its order.
    const lanes = new Map<string, Promise<unknown>>()
    const changes: Promise<unknown>[] = []
    const work = items.map(item => {
      const known = done.get(item.id) ?? begun.get(item.id)
      if (known !== undefined) return Promise.resolve(known)
      const { lane = 'main', repeatable } = item.tool ?? {}
      // Looking something up waits for the changes asked for before it.
      const before = lane !== 'own' ? lanes.get(lane) : repeatable ? Promise.all(changes) : undefined
      const result = Promise.resolve(before).then(() => this.perform(item, turn))
      const over = result.catch(() => {})
      if (lane !== 'own') lanes.set(lane, over)
      if (!repeatable) changes.push(over)
      return result
    })
    // Whatever is half way is allowed to end before a problem in one of them stops the job.
    await Promise.allSettled(work)
    this.stop.signal.throwIfAborted()
    return (await Promise.all(work)).map((content, index) => ({ role: 'tool', tool_call_id: calls[index]!.id, content }))
  }

  private item(turn: number, index: number, call: ToolCall): Item {
    const { name } = call.function
    const item: Item = { id: `${turn}.${index}`, seq: turn * 100 + index, name, args: {} }
    const tool = this.tools.get(name)
    if (!tool) return { ...item, error: new Refused(`There is no tool called ${name}.`) }
    try {
      const args = JSON.parse(call.function.arguments || '{}') as Args
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('not an object')
      return { ...item, tool, args }
    } catch {
      return { ...item, error: new Refused('The arguments were not valid JSON. Try again.') }
    }
  }

  private interrupted(item: Item): boolean {
    return !item.tool?.repeatable && this.journal.find('begin').some(entry => entry.id === item.id)
  }

  /** Works out every question first, then puts them to the owner in one go. */
  private async ask(items: Item[], turn: number): Promise<void> {
    const questions = await Promise.all(items.map(async item => {
      if (item.asked || item.error) return []
      item.asked = []
      try {
        const wanted: Question[] = await item.tool!.questions?.(item.args, this.context, item.id) ?? []
        // The last question carries the call's own id; a standing one, like using a site, is asked once per job.
        return wanted.map(({ key, ...body }, index) => ({ item, body: { ...body, batchId: `turn-${turn}`, callId: (key ?? (index === wanted.length - 1 ? item.id : `${item.id}:${index}`)).slice(0, 120) } }))
      } catch (error) {
        if (error instanceof ApiError || this.stop.signal.aborted) throw error
        item.error = error as Error
        return []
      }
    })).then(all => all.flat())
    if (!questions.length) return
    const replies = await this.desk.settle(this.desk.api.ask(this.job.id, questions.map(question => question.body)))
    for (const [index, { item, body }] of questions.entries()) {
      const reply = replies[index]!
      item.asked!.push({ id: body.callId, ask: reply.askId, reply: reply.status === 'pending' ? this.desk.expectAnswer(this.job.id, reply.askId) : reply })
    }
  }

  /** Waits for the owner. Meanwhile other chats may need what this one holds. */
  private async owner<T>(reply: Promise<T>): Promise<T> {
    this.desk.shops.rest(this.job.id, true)
    try { return await this.desk.idle(this.job.id, reply) } finally { this.desk.shops.rest(this.job.id, false) }
  }

  private async perform(item: Item, turn: number): Promise<string> {
    await this.steady()
    const { tool, args } = item
    const label = safeLabel(tool, args, item.name)
    const step = (state: string) => this.news.step({ seq: item.seq, tool: item.name.slice(0, 80), label, state })
    const end = (state: string, content: string, outside = false) => {
      this.journal.write({ t: 'result', id: item.id, content, ...(outside ? { outside } : {}) })
      if (outside) this.context.tainted = true
      step(state)
      return content
    }
    if (tool && this.interrupted(item)) {
      return end('failed', 'The computer stopped while doing this, so it may or may not have happened. Check before doing it again, and tell the owner if you cannot be sure.')
    }
    if (!item.asked && !item.error) {
      step('running')
      await this.clock('the owner', this.ask([item], turn))
    }
    if (item.error) return end(item.error instanceof Refused ? 'refused' : 'failed', `Not done. ${plain(item.error)}`)

    let deal = this.context.deals.find(each => each.id === item.id)
    for (const asked of item.asked ?? []) {
      if (tool!.deal) {
        if (deal) continue
        deal = { ...tool!.deal(args, this.context), id: item.id, ask: asked.ask, used: false, said: 'waiting' }
        this.context.deals.push(deal)
        this.context.saveDeals()
        this.listen(deal, asked.reply)
        continue
      }
      let answer: Decision
      if (asked.reply instanceof Promise) {
        step('waiting')
        answer = await this.owner(asked.reply)
        this.since = performance.now()
      } else answer = asked.reply
      this.stop.signal.throwIfAborted()
      this.context.answers.set(asked.id, answer)
      if (answer.status === 'denied' || answer.status === 'closed') {
        return end('refused', `Not done. The owner said no.${answer.answer ? ` They said: ${answer.answer}` : ''}`)
      }
    }
    try {
      this.stop.signal.throwIfAborted()
      if (!tool!.repeatable) this.journal.write({ t: 'begin', id: item.id })
      step('running')
      if (!tool!.repeatable && !tool!.looks) this.looking = false
      const running = this.clock(item.name.slice(0, 40), tool!.run(args, this.context, item.id))
      // Looking around is dropped when the time is up or the owner stops the job. Anything else is allowed to end, so we know how it ended.
      const result = await (tool!.looks ? within(running, Math.max(this.left(), 1_000), this.stop.signal) : running)
      // The picture is for the owner to look at. A page that is slow to draw is not waited for, and a picture that fails is no problem of the job's.
      if (tool!.shows) {
        const taken = await within((async () => this.context.browsers.picture(this.context.tab, item.seq, 80))(), 4_000).catch(() => false)
        if (!taken) return end('failed', 'No picture was taken: no page is open, or something private is typed in it. Go on without it.')
      } else if (PICTURED.test(item.name)) await within((async () => this.context.browsers.picture(this.context.tab, item.seq))(), 1_500).catch(() => {})
      return end(deal?.said === 'waiting' ? 'waiting' : 'done', result || 'Done.', tool!.outside)
    } catch (error) {
      await this.steady()
      if (this.stop.signal.aborted) throw error
      if (error instanceof ApiError && (error.status >= 500 || error.status === 410 || error.status === 401)) throw error
      return end(error instanceof Refused ? 'refused' : 'failed', `${error instanceof Refused ? 'Not done' : 'That did not work'}. ${plain(error)}`)
    }
  }
}

/**
 * Keeps the owner's page up to date: how far each step is, and the words as they
 * are written. None of it ever holds up the work. Steps are repeated until they
 * arrive; words are not, because newer ones are on their way.
 */
class News {
  private readonly api: Pick<Api, 'steps' | 'words'>
  private readonly run: string
  private readonly gone: () => void
  private readonly steps = new Map<number, Step>()
  private readonly all = new Map<number, Step>()
  private sent: Step[] = []
  private sending = false
  private over = false
  private part = 0

  constructor(api: Pick<Api, 'steps' | 'words'>, run: string, gone: () => void) { this.api = api; this.run = run; this.gone = gone }

  last(seq: number): Step | undefined { return this.all.get(seq) }

  step(step: Step): void {
    this.all.set(step.seq, step)
    this.steps.set(step.seq, step)
    if (!this.sending) void this.send()
  }

  private async send(): Promise<void> {
    this.sending = true
    // Steps that change in the same moment travel together.
    await new Promise(resolve => setImmediate(resolve))
    while (this.steps.size && !this.over) {
      this.sent = [...this.steps.values()]
      this.steps.clear()
      try {
        await this.api.steps(this.run, this.sent)
        this.sent = []
      } catch (error) {
        for (const step of this.sent) if (!this.steps.has(step.seq)) this.steps.set(step.seq, step)
        // The owner stopped this job, or it is not ours any more.
        if (error instanceof ApiError && error.status === 410) this.gone()
        if (error instanceof ApiError && error.status < 500 && error.status !== 429) break
      }
    }
    this.sending = false
  }

  /** The steps nobody has confirmed yet. They go along with the final answer. */
  rest(): Step[] {
    this.over = true
    return [...new Map([...this.sent, ...this.steps.values()].map(step => [step.seq, step])).values()]
  }

  /** Passes on one answer while it is written: the first words at once, then in small sips. */
  speaker(): (words: string) => void {
    const part = ++this.part
    let words = '', told = '', busy = 0, timer: NodeJS.Timeout | undefined
    const tell = () => {
      timer = undefined
      if (this.over || words === told || busy >= 4) return
      told = words
      busy++
      void this.api.words(this.run, part, words.slice(0, 40_000)).catch(() => {}).finally(() => { busy--; if (words !== told) timer ??= setTimeout(tell, 20) })
      timer = setTimeout(tell, Math.min(50 + words.length / 40, 400))
    }
    return more => { words = more; if (!timer) tell() }
  }
}

function added(text: string): Message { return { role: 'user', content: `The owner adds this while you work. Do it too, and answer it as well when you finish:\n${text}` } }

function safeLabel(tool: Tool | undefined, args: Args, name: string): string {
  try { return (tool?.label(args) || name).slice(0, 300) } catch { return name.slice(0, 300) }
}

/** The first line of an error, without colour codes or a long log. */
export function plain(error: unknown): string {
  const text = String((error as Error)?.message ?? error).replace(/\u001b\[\d+m/g, '')
  if (/Timeout \d+ms exceeded/.test(text)) return 'The page took too long, or something was covering that element. Read the page again.'
  return (text.split('\n')[0] ?? '').slice(0, 400)
}
