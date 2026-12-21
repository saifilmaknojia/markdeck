import type { Nodes } from 'mdast'
import type { SlideData } from './slides'

export interface SlideImage {
  data: string
  width: number
  height: number
}

export type SlideImages = ReadonlyMap<string, SlideImage>

const maxBytes = 10 * 1024 * 1024
const maxPixels = 16_000_000
const maxSide = 1920

export function remoteImageUrl(source: string) {
  if (!/^https:\/\//i.test(source)) return
  const url = URL.parse(source)
  if (url && !url.username && !url.password) return url.href
}

function localImagePath(source: string) {
  if (!source || /^(?:[\w+.-]+:|[\\/])/.test(source)) return
  try {
    return decodeURIComponent(source).replace(/^(\.\/)+/, '')
  } catch {
    return
  }
}

export function localImageName(source: string) {
  return localImagePath(source)?.split('/').pop() || undefined
}

export function imageKey(source: string) {
  const remote = remoteImageUrl(source)
  if (remote) return remote
  const path = localImagePath(source)
  if (path) return 'local:' + path
}

export function matchLocalImages(files: File[], sources: string[]): [string, File][] {
  return files.flatMap(file => {
    if (files.some(other => other !== file && other.name === file.name)) return []
    const keys = new Set(sources.filter(source => localImageName(source) === file.name).map(imageKey))
    const [key] = keys
    return keys.size === 1 && key ? [[key, file]] : []
  })
}

export function slideImageSources(slide: SlideData) {
  const sources: string[] = []
  function visit(node: Nodes) {
    if (node.type === 'image') sources.push(node.url)
    if ('children' in node) node.children.forEach(visit)
  }
  slide.blocks.forEach(visit)
  return sources
}

export async function decodeSlideImage(blob: Blob): Promise<SlideImage> {
  if (blob.size > maxBytes) throw new Error('Image exceeds 10 MB')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const signature = String.fromCharCode(...bytes.subarray(0, 12))
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (!jpeg && !signature.startsWith('\x89PNG\r\n\x1a\n')
    && !/^GIF8[79]a/.test(signature) && !/^RIFF....WEBP/s.test(signature)) {
    throw new Error('Unsupported image format')
  }
  const { imageSize } = await import('image-size')
  const { width, height } = imageSize(bytes)
  if (width <= 0 || height <= 0 || width * height > maxPixels) {
    throw new Error('Invalid or oversized image dimensions')
  }

  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return {
      data: canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', .92),
      width: bitmap.width,
      height: bitmap.height,
    }
  } finally {
    bitmap.close()
  }
}

export async function fetchSlideImage(url: string) {
  const response = await fetch(url, {
    mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok || !response.body) throw new Error('Image unavailable')
  const reader = response.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) throw new Error('Image exceeds 10 MB')
      chunks.push(new Uint8Array(value))
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return decodeSlideImage(new Blob(chunks))
}
