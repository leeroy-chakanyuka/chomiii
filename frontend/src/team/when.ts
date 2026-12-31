// Times in a record are clock times: they line up in the margin and do not change while you read.

const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
const A_DAY = 24 * 60 * 60_000

/** 11:08. Always two digits and 24 hours, so every time is as wide as the next. */
export const clock = (at: string): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** For the index: the time for today and yesterday (the group above already says which), the date before that. */
export function indexTime(at: string, now = new Date()): string {
  const then = new Date(at)
  if (day(now) - day(then) <= A_DAY) return clock(at)
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: then.getFullYear() === now.getFullYear() ? undefined : '2-digit' })
}
