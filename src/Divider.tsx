interface DividerProps {
  percent: number
  resize: (percent: number) => void
}

export const initialSplit = 37

export function Divider({ percent, resize }: DividerProps) {
  function change(next: number) {
    resize(Math.max(25, Math.min(65, Math.round(next))))
  }

  return <div className="divider" role="separator" tabIndex={0}
    aria-label="Resize Markdown editor" aria-controls="editor"
    aria-orientation="vertical" aria-valuemin={25} aria-valuemax={65}
    aria-valuenow={percent} aria-valuetext={percent + '% editor width'}
    title="Drag to resize · Double-click to reset"
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      const bounds = event.currentTarget.parentElement!.getBoundingClientRect()
      change(100 * (event.clientX - bounds.left) / bounds.width)
    }}
    onDoubleClick={() => resize(initialSplit)}
    onKeyDown={event => {
      switch (event.key) {
        case 'ArrowLeft': change(percent - 1); break
        case 'ArrowRight': change(percent + 1); break
        case 'Home': change(25); break
        case 'End': change(65); break
        case 'Enter': resize(initialSplit); break
        default: return
      }
      event.preventDefault()
    }}/>
}
