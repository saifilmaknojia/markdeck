import { defaultPreset, presets, type Theme } from './themes'
import { needsMarker } from './listMarker'
import type { Nodes } from 'mdast'
import { Fragment, memo, type ReactNode } from 'react'
import type { SlideData } from './slides'
import { layoutFor, page, rowGap } from './layout'
import { imageKey, slideImageSources, type SlideImages } from './images'

// Render children recursively so a list item can contain a paragraph with bold text.
function renderBlock(node: Nodes, images: SlideImages | undefined, imageHeight: number,
  parent: Nodes['type'] = 'root', leadingHeading = false): ReactNode {
  const content = 'children' in node
    ? node.children.map((child, i) => <Fragment key={i}>{renderBlock(child, images, imageHeight, node.type)}</Fragment>)
    : null

  switch (node.type) {
    case 'heading': {
      const Heading = `h${node.depth}` as const
      return <Heading className={leadingHeading ? 'leading-heading' : undefined}>{content}</Heading>
    }
    case 'paragraph': return <p>{content}</p>
    case 'strong': return <strong>{content}</strong>
    case 'emphasis': return <em>{content}</em>
    case 'list': return node.ordered
      ? <ol start={node.start ?? 1}>{content}</ol>
      : <ul>{content}</ul>
    case 'listItem': return <li className={needsMarker(node) ? 'outer-marker' : undefined}>{content}</li>
    case 'code': return <pre><code>{node.value}</code></pre>
    case 'inlineCode': return <code>{node.value}</code>
    case 'break': return <br/>
    // Keep user-supplied HTML inert and never fetch remote media.
    case 'html': return parent === 'root' || parent === 'blockquote' || parent === 'listItem'
      ? <div className="literal">{node.value}</div>
      : node.value
    case 'text': return node.value
    case 'image': {
      const image = images?.get(imageKey(node.url) ?? '')
      if (!image) return node.alt || 'Image unavailable'
      const width = imageHeight * image.width / image.height
      return <img className="markdown-image" src={image.data} alt={node.alt ?? ''}
        width={image.width} height={image.height}
        style={{
          width: `min(100%, calc(${width}cqw * var(--slide-scale)))`,
          aspectRatio: `${image.width} / ${image.height}`,
        }}/>
    }
    case 'imageReference': return node.alt || 'Image unavailable'
    case 'thematicBreak': return <hr/>
    default: return content
  }
}

interface SlideProps {
  slide: SlideData
  index: number
  cover?: string
  theme?: Theme
  scale?: number
  images?: SlideImages
}

export const Slide = memo(function Slide({ slide, index, cover, theme = presets[defaultPreset], scale = 1, images }: SlideProps) {
  const layout = layoutFor(slide, index, Boolean(cover))
  const imageCount = slideImageSources(slide).length
  const onlyImages = slide.blocks.every(block => block.type === 'paragraph' && block.children[0]?.type === 'image')
  const imageBudget = onlyImages ? layout.height - rowGap * (imageCount - 1) : layout.height * .72
  const imageHeight = Math.max(1, imageBudget / Math.max(1, imageCount))
  const style = {
    backgroundImage: layout.illustrated ? 'url(' + cover + ')' : undefined,
    aspectRatio: page.width + ' / ' + page.height,
    padding: layout.y + 'cqw ' + layout.x + 'cqw ' + (page.height - layout.height - layout.y) + 'cqw',
    fontSize: 'calc(' + layout.bodySize + 'cqw * var(--slide-scale))',
    textAlign: layout.align,
    justifyContent: 'safe ' + layout.vertical,
    '--slide-bg': theme.background,
    '--slide-text': theme.text,
    '--slide-accent': theme.accent,
    '--slide-font': theme.font,
    '--slide-scale': scale,
    '--heading-size': 'calc(' + layout.headingSize + 'cqw * var(--slide-scale))',
    '--heading-gap': layout.headingGap + 'cqw',
    '--row-gap': rowGap + 'cqw',
  }

  return <div className={'slide ' + (layout.illustrated ? 'cover' : layout.kind)} style={style}>
    {slide.blocks.map((block, i) => <Fragment key={i}>
      {renderBlock(block, images, imageHeight, 'root', slide.leadingHeading?.blockIndices.includes(i))}
    </Fragment>)}
  </div>
})
