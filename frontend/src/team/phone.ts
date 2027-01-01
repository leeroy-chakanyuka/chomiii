// What the page needs to know to sit well in a hand. A phone is told by the width of the window and by
// what the finger can do (`pointer: coarse`, `hover: none`), never by the name of the device.

/** One column: the list or a chat, never both. The same width the style sheet turns at. */
export const PHONE = '(max-width: 760px)'

export const matches = (query: string): boolean => typeof matchMedia !== 'undefined' && matchMedia(query).matches
