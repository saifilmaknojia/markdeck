import type { SlideData } from './slides'

// Coordinates are fractions of a 100-unit-wide slide, independent of the renderer.
export const page = { width: 100, height: 56.25 }
export const rowGap = 1.4

export function layoutFor(slide: SlideData, index: number, sample: boolean) {
  const first = slide.blocks[0]
  const h1 = (slide.leadingHeading?.depth ?? (first.type === 'heading' ? first.depth : undefined)) === 1
  const kind = h1 && index === 0 ? 'title'
    : h1 && (slide.leadingHeading?.standalone ?? slide.blocks.length === 1) ? 'section' : 'content'
  const illustrated = kind === 'title' && sample
  const inset = 7
  const top = illustrated ? 9 : 8
  const centered = kind === 'section' || (kind === 'title' && !illustrated)

  return {
    kind, illustrated,
    x: inset, y: top,
    width: page.width - 2 * inset,
    height: page.height - top - (illustrated ? 0 : 8),
    vertical: centered ? 'center' : 'start',
    align: kind === 'section' ? 'center' : 'left',
    headingSize: kind === 'content' ? 6.5 : 8.8,
    bodySize: 3.1,
    headingGap: kind === 'title' ? 2 : kind === 'section' ? 0 : 4,
  } as const
}
