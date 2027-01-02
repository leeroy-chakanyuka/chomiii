// Times in a record are clock times: they line up in the margin and do not change while you read.

const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
const A_DAY = 24 * 60 * 60_000

/** 11:08. Always two digits and 24 hours, so every time is as wide as the next. */
export const clock = (at: string): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const sameDay = (a: string, b: string): boolean => day(new Date(a)) === day(new Date(b))

/** The line that starts a day in a record: "Today, Thursday 31 December". */
export function dayLine(at: string, now = new Date()): string {
  const then = new Date(at), gap = Math.round((day(now) - day(then)) / A_DAY)
  const date = then.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: then.getFullYear() === now.getFullYear() ? undefined : 'numeric' }).replace(',', '')
  return gap === 0 ? `Today, ${date}` : gap === 1 ? `Yesterday, ${date}` : date
}

/** Today's date for the top of the list: "Thursday 31 December". */
export const today = (now = new Date()): string => now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')

/** For the index: the time for today and yesterday (the group above already says which), the date before that. */
export function indexTime(at: string, now = new Date()): string {
  const then = new Date(at)
  if (day(now) - day(then) <= A_DAY) return clock(at)
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: then.getFullYear() === now.getFullYear() ? undefined : '2-digit' })
}

/** Straight quotes in a line from the computer, set as real ones. */
export const quoted = (text: string): string => text.replace(/"([^"\n]*)"/g, '“$1”').replace(/(\w)'(\w)/g, '$1’$2').replace(/\.\.\./g, '…')
