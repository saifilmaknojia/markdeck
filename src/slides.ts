import type { Definition, Nodes, PhrasingContent, RootContent } from 'mdast'
import remarkParse from 'remark-parse'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal'
import { gfmTable } from 'micromark-extension-gfm-table'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { unified, type Plugin } from 'unified'

// Enable only the syntax our preview and exporter support. Full GFM also
// consumes task markers and footnotes that should retain their literal syntax.
const supportedSyntax: Plugin = function () {
  const data = this.data()
  const syntax = data.micromarkExtensions ??= []
  const tree = data.fromMarkdownExtensions ??= []
  syntax.push(gfmTable(), gfmAutolinkLiteral())
  tree.push(gfmTableFromMarkdown(), gfmAutolinkLiteralFromMarkdown())
}
const parser = unified().use(remarkParse).use(supportedSyntax)

export interface SlideData {
  /** Editor offset immediately after the preceding separator, or zero at the start. */
  start: number
  blocks: RootContent[]
  leadingHeading?: { depth: number, blockIndices: number[], standalone: boolean }
}

function trimImageBoundary(row: PhrasingContent[], leading: boolean): PhrasingContent[] {
  const trimmed = [...row]
  while (trimmed.length) {
    const index = leading ? 0 : trimmed.length - 1
    const node = trimmed[index]
    if (node.type === 'text') {
      const value = leading ? node.value.trimStart() : node.value.trimEnd()
      if (value) {
        trimmed[index] = { ...node, value }
        break
      }
    } else if (node.type === 'strong' || node.type === 'emphasis' || node.type === 'link' || node.type === 'linkReference') {
      const children = trimImageBoundary(node.children, leading)
      if (children.length) {
        trimmed[index] = { ...node, children }
        break
      }
    } else if (node.type !== 'break') break
    trimmed.splice(index, 1)
  }
  return trimmed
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

  // Resolve references across the whole document, including links inside cells.
  function references(node: Nodes, inTable = false): Nodes {
    // Cells are editable text in both outputs. Exclude their images from loading
    // controls and the height budget for actual image rows elsewhere on the slide.
    if (inTable && (node.type === 'image' || node.type === 'imageReference')) {
      return { type: 'text', value: node.alt || 'Image unavailable', position: node.position }
    }
    if (node.type === 'linkReference') {
      const definition = definitions.get(node.identifier)
      if (definition) return {
        type: 'link', url: definition.url, title: definition.title,
        children: node.children.map(child => references(child, inTable)) as PhrasingContent[], position: node.position,
      }
    }
    if ('children' in node) return {
      ...node, children: node.children.map(child => references(child, inTable || node.type === 'table')),
    } as Nodes
    return node
  }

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
      const leading = index > 0 ? trimImageBoundary(row, true) : row
      const trimmed = index < rows.length - 1 ? trimImageBoundary(leading, false) : leading
      return trimmed.length ? [trimmed] : []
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
      if (node.type === 'table') {
        // Keep uneven rows rectangular without losing extra authored cells.
        const columns = Math.max(...node.children.map(row => row.children.length))
        return [{ ...node, children: node.children.map(row => ({
          ...row, children: Array.from({ length: columns }, (_, i) => row.children[i] ?? { type: 'tableCell', children: [] }),
        })) }]
      }
      if (node.type !== 'paragraph' && node.type !== 'heading') return [node]
      if (!node.children.length) return [node]
      return split(node.children).map(children => children[0].type === 'image'
        ? { type: 'paragraph', children, position: node.position }
        : { ...node, children })
    })
  }
  return (nodes: RootContent[]) => blocks(nodes.map(node => references(node) as RootContent))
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
    const first = blocks[0]
    const content = normalize(blocks)
    if (!content.length) return
    const slide: SlideData = { start, blocks: content }
    if (first.type === 'heading') {
      slide.leadingHeading = {
        depth: first.depth,
        blockIndices: content.flatMap((block, index) =>
          block.type === 'heading' && block.position === first.position ? [index] : []),
        standalone: blocks.length === 1,
      }
    }
    slides.push(slide)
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
        // SlideDash keeps the text as a paragraph and uses the underline as a break.
        if (block.type === 'heading') {
          const position = block.position!
          blocks.push({ type: 'paragraph', children: block.children, position: {
            ...position, end: { line: position.end.line, column: 1, offset: lineStart },
          } })
        }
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

export function imageInsertionOffset(source: string, slide: SlideData | undefined, caret: number) {
  const blocks = slide?.blocks ?? []
  const block = blocks.find(({ position }) =>
    position && caret >= position.start.offset! && caret <= position.end.offset!) ?? blocks.at(-1)
  const end = block?.position?.end.offset ?? source.length
  if (block?.type !== 'code' || !block.position) return end

  const start = block.position.start.offset!
  const lines = source.slice(start, end).split(/\r\n?|\n/)
  const opening = lines[0].match(/^(`{3,}|~{3,})/)?.[1]
  if (!opening) return end
  const closing = lines.at(-1)?.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/)?.[1]
  if (lines.length > 1 && closing?.startsWith(opening)) return end

  // Preserve the opening line's indentation when inserting before an unfinished fence.
  return Math.max(source.startsWith('\uFEFF') ? 1 : 0,
    source.lastIndexOf('\n', start - 1) + 1, source.lastIndexOf('\r', start - 1) + 1)
}
