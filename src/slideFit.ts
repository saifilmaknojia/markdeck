import type { SlideData } from './slides'

export const measurementWidth = 1280
export const measurementHeight = 720

export interface SlideFit {
  scale: number
  overflows: boolean
}

export function fitSlide(overflowsAt: (scale: number) => boolean): SlideFit {
  for (const scale of [1, .95, .9, .85, .8]) {
    if (!overflowsAt(scale)) return { scale, overflows: false }
  }
  return { scale: .8, overflows: true }
}

// A fixed canvas keeps the result independent of the editor divider and window size.
export function withSlideCopies<T>(slides: Iterable<Element>, read: (slide: HTMLElement) => T): T[] {
  const paper = document.createElement('div')
  paper.className = 'paper'
  Object.assign(paper.style, {
    position: 'fixed', visibility: 'hidden', left: '0', top: '0', width: measurementWidth + 'px',
  })
  document.body.append(paper)
  try {
    return Array.from(slides, thumbnail => {
      const copy = thumbnail.cloneNode(true) as HTMLElement
      paper.replaceChildren(copy)
      return read(copy)
    })
  } finally {
    paper.remove()
  }
}

export function slideFitKey(slide: SlideData, index: number, font: string, cover: boolean) {
  // Source offsets change when earlier slides are edited, but don't affect layout.
  return JSON.stringify([index === 0, cover && index === 0, font, slide.leadingHeading, slide.blocks],
    (key, value) => key === 'position' ? undefined : value)
}

export function measureSlideFits(strip: HTMLElement, keys: string[], previous: ReadonlyMap<string, SlideFit>) {
  const thumbnails = strip.querySelectorAll('.slide')
  const missing = keys.flatMap((key, index) => previous.has(key) ? [] : [index])
  const measured = missing.length ? withSlideCopies(missing.map(index => thumbnails[index]), slide => fitSlide(scale => {
    slide.style.setProperty('--slide-scale', String(scale))
    return [slide, ...slide.querySelectorAll('pre')].some(element =>
      element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1)
  })) : []
  let nextMeasurement = 0
  return new Map(keys.map(key => [key, previous.get(key) ?? measured[nextMeasurement++]]))
}
