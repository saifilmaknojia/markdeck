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
export function withSlideCopies<T>(strip: HTMLElement, read: (slide: HTMLElement) => T): T[] {
  const paper = document.createElement('div')
  paper.className = 'paper'
  Object.assign(paper.style, {
    position: 'fixed', visibility: 'hidden', left: '0', top: '0', width: measurementWidth + 'px',
  })
  document.body.append(paper)
  try {
    return Array.from(strip.querySelectorAll('.slide'), thumbnail => {
      const copy = thumbnail.cloneNode(true) as HTMLElement
      paper.replaceChildren(copy)
      return read(copy)
    })
  } finally {
    paper.remove()
  }
}

export function measureSlideFit(strip: HTMLElement): SlideFit[] {
  return withSlideCopies(strip, slide => fitSlide(scale => {
    slide.style.setProperty('--slide-scale', String(scale))
    return [slide, ...slide.querySelectorAll('pre')].some(element =>
      element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1)
  }))
}
