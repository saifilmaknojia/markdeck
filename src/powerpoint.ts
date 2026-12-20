import { presets, type Theme } from './themes.ts'
import { needsMarker } from './listMarker.ts'
import JSZip from 'jszip'
import PptxGenJS from 'pptxgenjs'
import type { Nodes } from 'mdast'
import type { SlideData } from './slides'

// Measure the same 16:9 layout at 1280×720 CSS pixels, independent of pane size.
// PowerPoint positions are inches and font sizes are points.
const pixelsPerInch = 96
const points = 72 / pixelsPerInch
const mono = 'Consolas'
const width = 1280 / pixelsPerInch
const height = 720 / pixelsPerInch

function runs(node: Nodes, options: PptxGenJS.TextPropsOptions = {}): PptxGenJS.TextProps[] {
  switch (node.type) {
    case 'strong': return node.children.flatMap(child => runs(child, { ...options, bold: true }))
    case 'emphasis': return node.children.flatMap(child => runs(child, { ...options, italic: true }))
    case 'inlineCode': return [{ text: node.value, options: { ...options, fontFace: mono } }]
    case 'break': return [{ text: '\n', options }]
    case 'image':
    case 'imageReference': return [{ text: node.alt ?? '', options }]
    case 'text':
    case 'html':
    case 'code': return [{ text: node.value, options }]
    default: return 'children' in node ? node.children.flatMap(child => runs(child, options)) : []
  }
}

// Match rendered blocks in document order. A nested list owns its own numbering.
export function textBlocks(slide: SlideData) {
  const blocks: { text: PptxGenJS.TextProps[], rule?: boolean, bullet?: { type?: 'number', numberStartAt?: number } }[] = []
  function visit(node: Nodes) {
    if (node.type === 'list') {
      node.children.forEach((item, i) => {
        const first = blocks.length
        // Keep the marker outside separately styled blocks.
        if (needsMarker(item)) blocks.push({ text: [{ text: '\u00a0' }] })
        item.children.forEach(visit)
        if (blocks[first] && !blocks[first].bullet) {
          blocks[first].bullet = node.ordered
            ? { type: 'number', numberStartAt: (node.start ?? 1) + i }
            : {}
        }
      })
    } else if (node.type === 'blockquote') {
      node.children.forEach(visit)
    } else if (node.type === 'thematicBreak') {
      blocks.push({ text: [], rule: true })
    } else if (node.type !== 'definition') {
      blocks.push({ text: runs(node) })
    }
  }
  slide.blocks.forEach(visit)
  return blocks
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
  fontSize: number
  lineSpacing: number
  fontFace: string
  charSpacing: number
  heading: boolean
  code: boolean
}

export interface Page {
  kind: 'title' | 'section' | 'content' | 'cover'
  boxes: Box[]
}

export function presentation(slides: SlideData[], pages: Page[], desert: string, theme: Theme = presets.Minimal) {
  const deck = new PptxGenJS()
  deck.layout = 'LAYOUT_WIDE'
  deck.author = 'MarkDeck'
  const ink = theme.text.slice(1)
  const paper = theme.background.slice(1)
  const accent = theme.accent.slice(1)
  slides.forEach((slide, i) => {
    const out = deck.addSlide()
    const { kind, boxes } = pages[i]
    const section = kind === 'section'
    const rect = (x: number, y: number, w: number, h: number, color: string) =>
      out.addShape(deck.ShapeType.rect, { x, y, w, h, fill: { color }, line: { transparency: 100 } })
    out.background = { color: kind === 'cover' ? 'FFF3DB' : section ? ink : paper }
    if (kind === 'cover') {
      out.addShape(deck.ShapeType.ellipse, {
        x: width * .672, y: width * .112, w: width * .216, h: width * .216,
        fill: { color: 'FF8955' }, line: { transparency: 100 },
      })
      const subtitle = boxes.at(-1)!
      const y = subtitle.y + subtitle.h
      out.addImage({ data: desert, x: 0, y, w: width, h: height - y })
    } else if (kind === 'content') rect(0, 0, width / 100, height, accent)
    else if (kind === 'title') rect(boxes[0].x, boxes[0].y - width * .048, width * .09, width * .008, accent)

    const blocks = textBlocks(slide)
    if (blocks.length !== boxes.length) throw new Error('Unexpected slide structure')
    blocks.forEach(({ text, bullet, rule }, j) => {
      const { x, y, w, h, fontSize, lineSpacing, fontFace, charSpacing, heading, code } = boxes[j]
      if (rule) {
        rect(x, y, w, Math.max(h, 1 / 72), ink)
        return
      }
      // PowerPoint automatic numbering only supports start values 1 through 32767.
      const start = bullet?.numberStartAt
      const literal = start !== undefined && (start < 1 || start > 32767)
      const indent = bullet ? fontSize * 1.5 : 0
      // A wrapped line within a list item is a continuation, not a new bullet.
      const content = bullet ? text.flatMap(run => (run.text ?? '').split('\n').map((part, index) => ({
        text: part, options: { ...run.options, softBreakBefore: index > 0 },
      }))) : text
      if (literal) content.unshift({ text: start + '. ', options: {} })
      out.addText(content, {
        x: x - indent / 72, y, w: w + indent / 72, h,
        objectName: heading ? 'Heading' : code ? 'Code' : 'Text',
        align: section ? 'center' : 'left', valign: 'top',
        fontFace: code ? mono : fontFace, charSpacing,
        bold: heading, fontSize, lineSpacing, paraSpaceAfter: 0, paraSpaceBefore: 0,
        color: code || section ? paper : ink,
        // PptxGenJS 4.0.1 uses left, right, bottom, top for text boxes.
        margin: code ? [19.2, 19.2, 15.36, 15.36] : 0,
        fill: code ? { color: ink } : undefined,
        bullet: bullet && !literal ? { ...bullet, indent } : undefined,
        fit: 'shrink',
      })
    })
  })
  return deck
}

// PptxGenJS 4.0.1 repeats paragraph properties for every styled run.
// Keep the first set (including numbering) so later runs cannot cancel a bullet.
export async function pptxFile(deck: PptxGenJS) {
  const zip = await JSZip.loadAsync(await deck.write({ outputType: 'arraybuffer' }) as ArrayBuffer)
  for (const slide of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) {
    const xml = await slide.async('string')
    zip.file(slide.name, xml.replace(/(<\/a:r>(?:<a:br\/>)?)<a:pPr\b[^>]*>.*?<\/a:pPr>/g, '$1'))
  }
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
}

export function overflowingSlides(pages: Page[]) {
  return pages.flatMap(({ boxes }, i) =>
    boxes.some(box => box.y + box.h > height + .001) ? [i + 1] : [])
}

export function measure(strip: HTMLElement): Page[] {
  const paper = document.createElement('div')
  paper.className = 'paper'
  Object.assign(paper.style, { position: 'fixed', visibility: 'hidden', left: '0', top: '0', width: '1280px' })
  document.body.append(paper)
  try {
    return Array.from(strip.querySelectorAll('.slide'), thumbnail => {
      const copy = thumbnail.cloneNode(true) as HTMLElement
      paper.replaceChildren(copy)
      const origin = copy.getBoundingClientRect()
      const boxes = Array.from(copy.querySelectorAll('h1,h2,h3,h4,h5,h6,p,pre,hr,.literal,li.outer-marker'), el => {
        const bounds = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          x: (bounds.x - origin.x) / pixelsPerInch, y: (bounds.y - origin.y) / pixelsPerInch,
          w: bounds.width / pixelsPerInch,
          h: (el.matches('li') ? parseFloat(style.lineHeight) : bounds.height) / pixelsPerInch,
          fontSize: parseFloat(style.fontSize) * points, lineSpacing: parseFloat(style.lineHeight) * points,
          fontFace: style.fontFamily.split(',')[0].trim().replace(/["']/g, ''),
          charSpacing: (parseFloat(style.letterSpacing) || 0) * points,
          heading: el.matches('h1,h2,h3,h4,h5,h6'), code: el.matches('pre'),
        }
      })
      const kind = copy.classList.contains('cover') ? 'cover' : copy.classList.contains('title') ? 'title'
        : copy.classList.contains('section') ? 'section' : 'content'
      return { kind, boxes }
    })
  } finally {
    paper.remove()
  }
}
