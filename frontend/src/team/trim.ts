import { useEffect, useState } from 'react'

/** Where a picture of a page keeps what it shows, in the picture's own pixels. `W` and `H` are the whole picture. */
export interface Box { x: number; y: number; w: number; h: number; W: number; H: number }

/** How far two colours may be apart and still count as the same plain background. Pictures are JPEGs, so never exactly equal. */
const SAME = 30
/** The margin left around what was found, so nothing sits against the edge. */
const AIR = 16

/**
 * A picture of a web page is mostly empty at the sides, and often below. This finds the box that is left when the
 * empty margins are cut away. Only rows and columns that are one plain colour from the edge inwards count as empty,
 * so nothing that is drawn is ever cut. A page that fills its picture gives the whole picture back.
 */
export function contentBox(image: HTMLImageElement): Box {
  const W = image.naturalWidth, H = image.naturalHeight
  const whole: Box = { x: 0, y: 0, w: W, h: H, W, H }
  try {
    const w = Math.min(320, W), h = Math.max(1, Math.round(w * H / W))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    if (!pen || !W || !H) return whole
    pen.drawImage(image, 0, 0, w, h)
    const { data } = pen.getImageData(0, 0, w, h)
    const differs = (a: number, b: number) => Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]) > SAME
    const at = (x: number, y: number) => (y * w + x) * 4
    let left = w, right = -1, top = h, bottom = -1
    // Each row against its own two ends: a band of colour from side to side is still an empty row.
    for (let y = 0; y < h; y++) {
      let x = 1
      while (x < w && !differs(at(x, y), at(0, y))) x++
      if (x === w) continue
      let z = w - 2
      while (z > x && !differs(at(z, y), at(w - 1, y))) z--
      left = Math.min(left, x)
      right = Math.max(right, z)
    }
    for (let x = 0; x < w; x++) {
      let y = 1
      while (y < h && !differs(at(x, y), at(x, 0))) y++
      if (y === h) continue
      let z = h - 2
      while (z > y && !differs(at(x, z), at(x, h - 1))) z--
      top = Math.min(top, y)
      bottom = Math.max(bottom, z)
    }
    if (right < left || bottom < top) return whole
    const x0 = Math.max(0, left * W / w - AIR), x1 = Math.min(W, (right + 1) * W / w + AIR)
    const y0 = Math.max(0, top * H / h - AIR), y1 = Math.min(H, (bottom + 1) * H / h + AIR)
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, W, H }
  } catch { return whole }
}

/** Looked at once, however often the picture is shown. Only the newest are held on to. */
const HELD = 80
const found = new Map<string, Box>()
/** A picture is a long string. Its length and its end tell two apart without reading all of it each time. */
const named = (src: string) => `${src.length}:${src.slice(-48)}`

/** The box of what a picture shows. Null until the picture has been looked at. */
export function useContentBox(src: string | null): Box | null {
  const name = src ? named(src) : ''
  const [, draw] = useState(0)
  useEffect(() => {
    if (!src || found.has(name) || typeof Image === 'undefined') return
    let over = false
    const image = new Image()
    // A picture that cannot be read is laid out as a page of the usual shape, so its place is not left waiting.
    image.onerror = () => { found.set(name, { x: 0, y: 0, w: 1280, h: 800, W: 1280, H: 800 }); if (!over) draw(count => count + 1) }
    image.onload = () => {
      found.set(name, contentBox(image))
      for (const oldest of found.keys()) { if (found.size <= HELD) break; found.delete(oldest) }
      if (!over) draw(count => count + 1)
    }
    image.src = src
    return () => { over = true }
  }, [src, name])
  return name ? found.get(name) ?? null : null
}

/** How a picture stands in a frame: its size there, and how far its left and top edges lie outside the frame. */
export interface Placed { width: number; height: number; left: number; top: number; /** More is left out than a sliver of margin. */ close: boolean }

/**
 * A page in a frame smaller than itself: shown as large as it can be while everything it holds still fits, and never
 * larger than it was made. What it holds sits in the middle. Nothing slides: what does not fit is the empty margin.
 */
export function placeIn(box: Box, w: number, h: number): Placed {
  const scale = Math.min(w / box.w, h / box.h, 1)
  const width = box.W * scale, height = box.H * scale
  const edge = (middle: number, size: number, room: number) => size <= room ? (size - room) / 2 : Math.max(0, Math.min(size - room, middle - room / 2))
  return { width, height, left: edge((box.x + box.w / 2) * scale, width, w), top: edge((box.y + box.h / 2) * scale, height, h), close: scale > Math.min(w / box.W, h / box.H) * 1.05 }
}
