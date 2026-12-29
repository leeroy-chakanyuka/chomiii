import path from 'node:path'

/** Where chomiii keeps your chats, logins and its own tools: outside this folder, so a newer chomiii finds them again. */
export const dataFolder = process.env.CHOMIII_DATA_DIR ?? path.join(process.env.LOCALAPPDATA ?? process.env.HOME, 'chomiii')
