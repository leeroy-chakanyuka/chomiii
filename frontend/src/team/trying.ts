import { useSyncExternalStore } from 'react'
import { keep, recall } from './keep'

/**
 * What is being tried out, each thing behind a switch that is off until its owner turns it on.
 * The switch is kept in this browser. This file is the one place that knows where: when the account on the
 * server keeps it, only what is in here changes.
 */
const TEAMMATES = 'trying.teammates'
const heard = new Set<() => void>()
const listen = (tell: () => void) => {
  heard.add(tell)
  // Another tab of this browser may turn the switch.
  addEventListener('storage', tell)
  return () => { heard.delete(tell); removeEventListener('storage', tell) }
}
const teammatesOn = () => recall<boolean>(TEAMMATES, false) === true

/** Whether teammates are in use. While they are not, nothing about them shows outside their section of the settings. */
export function useTeammates(): boolean {
  return useSyncExternalStore(listen, teammatesOn, () => false)
}
export function setTeammates(on: boolean): void {
  keep(TEAMMATES, on || undefined)
  heard.forEach(tell => tell())
}
