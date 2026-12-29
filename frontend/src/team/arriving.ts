/** Where typing starts after opening a chat. A phone keyboard would cover half of it, so there the title gets the focus. */
export function arriveAt(title: HTMLElement | null, area: HTMLElement | null): void {
  const roomy = typeof matchMedia !== 'undefined' && matchMedia('(min-width: 761px) and (pointer: fine)').matches
  ;(roomy ? area : title)?.focus({ preventScroll: true })
}
