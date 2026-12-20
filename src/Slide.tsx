import type { Nodes } from 'mdast'
import { Fragment, type ReactNode } from 'react'
import type { SlideData } from './slides'

// Render children recursively so a list item can contain a paragraph with bold text.
function renderBlock(node: Nodes): ReactNode {
  const content = 'children' in node
    ? node.children.map((child, i) => <Fragment key={i}>{renderBlock(child)}</Fragment>)
    : null

  switch (node.type) {
    case 'heading': {
      const Heading = `h${node.depth}` as const
      return <Heading>{content}</Heading>
    }
    case 'paragraph': return <p>{content}</p>
    case 'strong': return <strong>{content}</strong>
    case 'emphasis': return <em>{content}</em>
    case 'list': return node.ordered
      ? <ol start={node.start ?? 1}>{content}</ol>
      : <ul>{content}</ul>
    case 'listItem': return <li>{content}</li>
    case 'code': return <pre><code>{node.value}</code></pre>
    case 'inlineCode': return <code>{node.value}</code>
    case 'break': return <br/>
    // Keep user-supplied HTML inert and never fetch remote media.
    case 'html':
    case 'text': return node.value
    case 'image':
    case 'imageReference': return node.alt
    case 'thematicBreak': return <hr/>
    default: return content
  }
}

export function Slide({ slide }: { slide: SlideData }) {
  const first = slide.blocks[0]
  const cover = first.type === 'heading' && first.depth === 1
  return <div className={cover ? 'slide cover' : 'slide'}>
    {slide.blocks.map((block, i) => <Fragment key={i}>{renderBlock(block)}</Fragment>)}
  </div>
}
