import type { RootContent } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

const parser = unified().use(remarkParse)

export interface SlideData {
  /** Editor offset immediately after the preceding separator, or zero at the start. */
  start: number
  blocks: RootContent[]
}

// Inspect only top-level blocks. Nested lists, quotes and code own their contents.
export function parseSlides(source: string): SlideData[] {
  // Remark strips a leading byte order mark, but the textarea still counts it.
  const bom = source.startsWith('\uFEFF') ? 1 : 0
  const slides: SlideData[] = []
  let blocks: RootContent[] = []
  let start = 0

  for (const block of parser.parse(source).children) {
    if (block.type === 'definition') continue
    if (bom && block.position) {
      block.position.start.offset! += bom
      block.position.end.offset! += bom
    }
    if (block.type === 'thematicBreak' || (block.type === 'heading' && block.depth === 2)) {
      const end = block.position!.end.offset!
      let lineStart = end
      while (lineStart > bom && source[lineStart - 1] !== '\n' && source[lineStart - 1] !== '\r') {
        lineStart--
      }
      const line = source.slice(lineStart, end)
      if (/^ {0,3}---[ \t]*$/.test(line)) {
        // Markdown treats "text" immediately above --- as a Setext heading.
        // MarkDeck keeps the text as a paragraph and uses the underline as a break.
        if (block.type === 'heading') blocks.push({ type: 'paragraph', children: block.children, position: block.position })
        if (blocks.length) slides.push({ start, blocks })
        blocks = []
        start = lineStart + line.indexOf('---') + 3
        continue
      }
    }
    blocks.push(block)
  }
  if (blocks.length) slides.push({ start, blocks })
  return slides
}

/** Return the last slide starting at or before the cursor, clamped to index zero. */
export function slideAtCaret(slides: SlideData[], caret: number) {
  const next = slides.findIndex(slide => slide.start > caret)
  return Math.max(0, (next === -1 ? slides.length : next) - 1)
}

/** A backward selection moves the cursor to the lower of the two offsets. */
export function selectionCaret(field: Pick<HTMLTextAreaElement,
  'selectionStart' | 'selectionEnd' | 'selectionDirection'>) {
  return field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd
}

// The separator offset is useful for navigation. Editing starts at the first visible block.
export function contentStart(slide: SlideData) {
  return slide.blocks[0].position?.start.offset ?? slide.start
}
