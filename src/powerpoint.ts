import { defaultPreset, presets, type Theme } from './themes.ts'
import { needsMarker } from './listMarker.ts'
import { measurementHeight, measurementWidth, withSlideCopies } from './slideFit.ts'
import JSZip from 'jszip'
import PptxGenJS from 'pptxgenjs'
import type { Nodes, Table } from 'mdast'
import type { SlideData } from './slides'
import { safeLink } from './links.ts'
import { highlightedCode } from './highlight.ts'

// Measure the same 16:9 layout at 1280×720 CSS pixels, independent of pane size.
// PowerPoint positions are inches and font sizes are points.
const pixelsPerInch = 96
const points = 72 / pixelsPerInch
const mono = 'Consolas'
const width = measurementWidth / pixelsPerInch
const height = measurementHeight / pixelsPerInch

function runs(node: Nodes, options: PptxGenJS.TextPropsOptions = {}, theme: Theme = presets[defaultPreset]): PptxGenJS.TextProps[] {
  switch (node.type) {
    case 'strong': return node.children.flatMap(child => runs(child, { ...options, bold: true }))
    case 'emphasis': return node.children.flatMap(child => runs(child, { ...options, italic: true }))
    case 'link': {
      const url = safeLink(node.url)
      return node.children.flatMap(child => runs(child, url
        ? { ...options, hyperlink: { url, tooltip: node.title ?? undefined }, underline: { style: 'sng' } }
        : options))
    }
    case 'inlineCode': return [{ text: node.value, options: { ...options, fontFace: mono } }]
    case 'break': return [{ text: '\n', options }]
    case 'image':
    case 'imageReference': return [{ text: node.alt || 'Image unavailable', options }]
    case 'text':
    case 'html':
      return [{ text: node.value, options }]
    case 'code': return highlightedCode(node.value, node.lang, theme).map(run => ({
      text: run.text, options: { ...options, ...(run.color ? { color: run.color.slice(1) } : {}) },
    }))
    default: return 'children' in node ? node.children.flatMap(child => runs(child, options)) : []
  }
}

// Match rendered blocks in document order. A nested list owns its own numbering.
export function textBlocks(slide: SlideData, theme: Theme = presets[defaultPreset]) {
  const blocks: { text: PptxGenJS.TextProps[], table?: Table, rule?: boolean, bullet?: { type?: 'number', numberStartAt?: number } }[] = []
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
    } else if (node.type === 'table') {
      blocks.push({ text: [], table: node })
    } else if (node.type === 'thematicBreak') {
      blocks.push({ text: [], rule: true })
    } else if (node.type !== 'definition') {
      blocks.push({ text: runs(node, {}, theme) })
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
  image?: { data: string, alt: string }
  table?: { rowHeights: number[], columnWidths: number[], margin: [number, number, number, number], border: number }
}

export interface Page {
  kind: 'title' | 'section' | 'content' | 'cover'
  boxes: Box[]
}

export function presentation(slides: SlideData[], pages: Page[], cover: string, theme: Theme = presets[defaultPreset]) {
  const deck = new PptxGenJS()
  deck.layout = 'LAYOUT_WIDE'
  deck.author = 'SlideDash'
  const ink = theme.text.slice(1)
  const paper = theme.background.slice(1)
  const accent = theme.accent.slice(1)
  slides.forEach((slide, i) => {
    const out = deck.addSlide()
    const { kind, boxes } = pages[i]
    const section = kind === 'section'
    const rect = (x: number, y: number, w: number, h: number, color: string) =>
      out.addShape(deck.ShapeType.rect, { x, y, w, h, fill: { color }, line: { transparency: 100 } })
    out.background = { color: section ? ink : paper }
    if (kind === 'cover') {
      out.addImage({ data: cover, x: 0, y: 0, w: width, h: height })
    } else if (kind === 'content') rect(0, 0, width / 100, height, accent)
    else if (kind === 'title') rect(boxes[0].x, boxes[0].y - width * .048, width * .09, width * .008, accent)

    const blocks = textBlocks(slide, theme)
    if (blocks.length !== boxes.length) throw new Error('Unexpected slide structure')
    blocks.forEach(({ text, bullet, rule, table }, j) => {
      const { x, y, w, h, fontSize, lineSpacing, fontFace, charSpacing, heading, code, image } = boxes[j]
      if (image) {
        out.addImage({ ...image, altText: image.alt, x, y, w, h })
        return
      }
      if (rule) {
        rect(x, y, w, Math.max(h, 1 / 72), ink)
        return
      }
      if (table) {
        const measured = boxes[j].table
        if (!measured) throw new Error('Missing table measurements')
        const border = (color: string): PptxGenJS.BorderProps => ({ type: 'solid', color, pt: measured.border })
        out.addTable(table.children.map((row, rowIndex) => row.children.map((cell, columnIndex) => ({
          text: cell.children.flatMap(child => runs(child, { color: rowIndex === 0 ? paper : ink })),
          options: {
            bold: rowIndex === 0, color: rowIndex === 0 ? paper : ink,
            fill: { color: rowIndex === 0 ? ink : paper },
            align: table.align?.[columnIndex] ?? 'left',
            border: rowIndex === 0 ? [
              border(ink), border(columnIndex < row.children.length - 1 ? paper : ink),
              border(ink), border(columnIndex > 0 ? paper : ink),
            ] as PptxGenJS.TableCellProps['border'] : undefined,
            lineSpacing, paraSpaceAfter: 0, paraSpaceBefore: 0,
          },
        }))), {
          x, y, w, h, fontFace, fontSize, valign: 'top',
          objectName: 'Markdown table', autoPage: false,
          colW: measured.columnWidths, rowH: measured.rowHeights,
          margin: measured.margin, border: { type: 'solid', color: ink, pt: measured.border },
        })
        return
      }
      // PowerPoint automatic numbering only supports start values 1 through 32767.
      const start = bullet?.numberStartAt
      const literal = start !== undefined && (start < 1 || start > 32767)
      const indent = bullet ? fontSize * 1.5 : 0
      // A wrapped line within a list item is a continuation, not a new bullet.
      const coloredText = text.map(run => ({ ...run, options: { color: code || section ? paper : ink, ...run.options } }))
      const content: PptxGenJS.TextProps[] = bullet || code ? coloredText.flatMap(run => (run.text ?? '').split('\n').map((part, index) => ({
        text: part, options: { ...run.options, softBreakBefore: index > 0 },
      }))) : coloredText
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
        fit: 'none',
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
    // PptxGenJS counts tables separately from shapes, causing duplicate drawing
    // IDs. Our slides have no references between drawings, so number them once.
    let drawingId = 0
    const uniqueDrawings = xml.replace(/<p:cNvPr\b[^>]*>/g, tag =>
      tag.replace(/\bid="\d+"/, () => `id="${++drawingId}"`))
    zip.file(slide.name, uniqueDrawings.replace(/<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g, paragraph => {
      let first = true
      return paragraph.replace(/<a:pPr\b[^>]*(?:\/>|>[\s\S]*?<\/a:pPr>)/g, properties => {
        if (!first) return ''
        first = false
        return properties
      })
    }))
  }
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
}

export function overflowingSlides(pages: Page[]) {
  return pages.flatMap(({ boxes }, i) =>
    boxes.some(box => box.y + box.h > height + .001) ? [i + 1] : [])
}

export function measure(strip: HTMLElement): Page[] {
  return withSlideCopies(strip.querySelectorAll('.slide'), copy => {
      const origin = copy.getBoundingClientRect()
      const boxes = Array.from(copy.querySelectorAll('h1,h2,h3,h4,h5,h6,p,pre,hr,table,.literal,li.outer-marker'), el => {
        const img = el.querySelector<HTMLImageElement>(':scope > .markdown-image')
        const bounds = (img ?? el).getBoundingClientRect()
        const table = el instanceof HTMLTableElement ? el : undefined
        const style = getComputedStyle(table?.rows[0].cells[0] ?? el)
        return {
          x: (bounds.x - origin.x) / pixelsPerInch, y: (bounds.y - origin.y) / pixelsPerInch,
          w: bounds.width / pixelsPerInch,
          h: (el.matches('li') ? parseFloat(style.lineHeight) : bounds.height) / pixelsPerInch,
          fontSize: parseFloat(style.fontSize) * points, lineSpacing: parseFloat(style.lineHeight) * points,
          fontFace: style.fontFamily.split(',')[0].trim().replace(/["']/g, ''),
          charSpacing: (parseFloat(style.letterSpacing) || 0) * points,
          heading: el.matches('h1,h2,h3,h4,h5,h6'), code: el.matches('pre'),
          image: img ? { data: img.src, alt: img.alt } : undefined,
          table: table ? {
            rowHeights: Array.from(table.rows, row => row.getBoundingClientRect().height / pixelsPerInch),
            columnWidths: Array.from(table.rows[0].cells, cell => cell.getBoundingClientRect().width / pixelsPerInch),
            margin: [parseFloat(style.paddingTop), parseFloat(style.paddingRight),
              parseFloat(style.paddingBottom), parseFloat(style.paddingLeft)].map(value => value / pixelsPerInch) as [number, number, number, number],
            border: parseFloat(style.borderTopWidth) * points,
          } : undefined,
        }
      })
      const kind = copy.classList.contains('cover') ? 'cover' : copy.classList.contains('title') ? 'title'
        : copy.classList.contains('section') ? 'section' : 'content'
      return { kind, boxes }
  })
}
