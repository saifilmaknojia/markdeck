import type { Definition, Nodes, PhrasingContent, RootContent } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

const parser = unified().use(remarkParse)

export interface SlideData {
  /** Editor offset immediately after the preceding separator, or zero at the start. */
  start: number
  blocks: RootContent[]
}

function imageRows(root: ReturnType<typeof parser.parse>) {
  const definitions = new Map<string, Definition>()
  function collect(node: Nodes) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node)
    }
    if ('children' in node) node.children.forEach(collect)
  }
  collect(root)

  function split(children: PhrasingContent[]) {
    const rows: PhrasingContent[][] = []
    let text: PhrasingContent[] = []
    function flush() {
      if (text.length) rows.push(text)
      text = []
    }
    for (let child of children) {
      if (child.type === 'imageReference') {
        const definition = definitions.get(child.identifier)
        if (definition) child = { type: 'image', url: definition.url, alt: child.alt }
      }
      const parts = child.type === 'strong' || child.type === 'emphasis' || child.type === 'link' || child.type === 'linkReference'
        ? split(child.children).map(row => row[0].type === 'image' ? row[0] : { ...child, children: row })
        : [child]
      for (const part of parts) {
        if (part.type === 'image') {
          flush()
          rows.push([part])
        } else {
          text.push(part)
        }
      }
    }
    flush()
    if (rows.length < 2) return rows
    return rows.flatMap((row, index) => {
      const trimmed = row.map((node, part) => {
        if (node.type !== 'text') return node
        let value = node.value
        if (index > 0 && part === 0) value = value.trimStart()
        if (index < rows.length - 1 && part === row.length - 1) value = value.trimEnd()
        return { ...node, value }
      }).filter(node => node.type !== 'text' || node.value)
      return trimmed.some(node => node.type !== 'break') ? [trimmed] : []
    })
  }

  function blocks(nodes: RootContent[]): RootContent[] {
    return nodes.flatMap((node): RootContent[] => {
      if (node.type === 'definition') return []
      if (node.type === 'blockquote' || node.type === 'listItem') {
        return [{ ...node, children: blocks(node.children) as typeof node.children }]
      }
      if (node.type === 'list') {
        return [{ ...node, children: blocks(node.children) as typeof node.children }]
      }
      if (node.type !== 'paragraph' && node.type !== 'heading') return [node]
      if (!node.children.length) return [node]
      return split(node.children).map(children => children[0].type === 'image'
        ? { type: 'paragraph', children, position: node.position }
        : { ...node, children })
    })
  }
  return blocks
}

// Inspect only top-level blocks. Nested lists, quotes and code own their contents.
export function parseSlides(source: string): SlideData[] {
  // Remark strips a leading byte order mark, but the textarea still counts it.
  const bom = source.startsWith('\uFEFF') ? 1 : 0
  const slides: SlideData[] = []
  let blocks: RootContent[] = []
  let start = 0
  const root = parser.parse(source)
  const normalize = imageRows(root)
  function appendSlide() {
    const content = normalize(blocks)
    if (content.length) slides.push({ start, blocks: content })
  }

  for (const block of root.children) {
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
        appendSlide()
        blocks = []
        start = lineStart + line.indexOf('---') + 3
        continue
      }
    }
    blocks.push(block)
  }
  appendSlide()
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
