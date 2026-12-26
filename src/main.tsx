import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { measureSlideFits, slideFitKey, type SlideFit } from './slideFit'
import './style.css'
import { Divider, initialSplit } from './Divider'
import { ThemeMenu } from './ThemeMenu'
import { defaultPreset, matchesPreset, presets, type Preset } from './themes'
import { Slide } from './Slide'
import { decodeSlideImage, fetchSlideImage, imageKey, localImageName, matchLocalImages, remoteImageUrl, slideImageSources, type SlideImages } from './images'
import { contentStart, imageInsertionOffset, parseSlides, selectionCaret, slideAtCaret } from './slides'
import desert from './desert.svg?raw'
import dunes from './dunes.svg?raw'
import night from './night.svg?raw'
import sample from './sample.md?raw'
import sampleLandscape from './sample-landscape.png?inline'
import { startDraft, type DraftRecord, type DraftSession } from './drafts'

const artwork: Record<Preset, string> = { Minimal: dunes, Executive: desert, Midnight: night }
const presetNames = Object.keys(artwork) as Preset[]

const icons = {
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  folder: 'M3 18V5h7l2 2h8v3M3 19l3-9h16l-3 9z',
  image: 'M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M9.5 8.5a1 1 0 1 0-2 0 1 1 0 0 0 2 0z',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  fullscreen: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  file: 'M5 3h10l4 4v14H5zM14 3v6h5M9 13h6m-6 4h5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
}

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[name]} />
  </svg>
}

function App({ session, replaceSession }: { session: DraftSession, replaceSession: (session: DraftSession) => void }) {
  const restored = session.recovered
  const [theme, setTheme] = useState(restored?.theme ?? presets[defaultPreset])
  const [themePreset, setThemePreset] = useState(restored?.preset ?? defaultPreset)
  const [fits, setFits] = useState<SlideFit[]>([])
  const fitCache = useRef(new Map<string, SlideFit>())
  const [dark, setDark] = useState(restored?.dark ?? false)
  const [source, setSource] = useState(restored?.source ?? sample)
  const [filename, setFilename] = useState(restored?.filename ?? 'field-notes.md')
  const [selection, setSelection] = useState<{ slide: number } | { caret: number }>({ slide: restored?.slide ?? 0 })
  const [error, setError] = useState('')
  const [downloadUrl, setDownloadUrl] = useState('')
  const fileLink = useRef<HTMLAnchorElement>(null)
  const [exporting, setExporting] = useState(false)
  const [loading, setLoading] = useState(false)
  const [split, setSplit] = useState(initialSplit)
  const editor = useRef<HTMLTextAreaElement>(null)
  const strip = useRef<HTMLElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const playback = useRef<HTMLDialogElement>(null)
  const playbackScreen = useRef<HTMLDivElement>(null)
  const exitPlayback = useRef<HTMLButtonElement>(null)
  const previewButton = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const insertImageInput = useRef<HTMLInputElement>(null)
  const imageDialog = useRef<HTMLDialogElement>(null)
  const [imageUrlError, setImageUrlError] = useState('')
  const [images, setImages] = useState<SlideImages>(() => restored?.images ?? new Map([
    ['local:sample-landscape.png', { data: sampleLandscape, width: 960, height: 540 }],
  ]))
  const [loadingImages, setLoadingImages] = useState(false)
  const [imageMessage, setImageMessage] = useState('')
  const [dirty, setDirty] = useState(Boolean(restored))
  const [saveStatus, setSaveStatus] = useState(!session.available ? 'Draft recovery is unavailable in this browser.'
    : restored ? 'Draft recovered in this tab.' : 'Edits are saved in this browser.')
  const firstSave = useRef(true)
  const draftsDialog = useRef<HTMLDialogElement>(null)
  const draftsButton = useRef<HTMLButtonElement>(null)
  const [drafts, setDrafts] = useState<DraftRecord[]>([])
  const [draftError, setDraftError] = useState('')
  const [draftBusy, setDraftBusy] = useState(false)
  const [saveGeneration, setSaveGeneration] = useState(0)

  useEffect(() => {
    session.onOwnershipLost = () => setSaveGeneration(value => value + 1)
    return () => { session.onOwnershipLost = undefined }
  }, [session])

  // Reuse the parsed deck when only the cursor, selected slide or theme changes.
  const slides = useMemo(() => parseSlides(source), [source])
  const imageSources = useMemo(() => slides.map(slideImageSources), [slides])
  const sources = imageSources.flat()
  const missingLocalImages = sources.some(source => localImageName(source) && !images.has(imageKey(source) ?? ''))
  const remoteImages = [...new Set(sources.flatMap(source => remoteImageUrl(source) ?? []))]
    .filter(url => !images.has(url))
  const selected = 'caret' in selection ? slideAtCaret(slides, selection.caret) : selection.slide
  const current = Math.min(selected, Math.max(0, slides.length - 1))

  useLayoutEffect(() => {
    if (firstSave.current) { firstSave.current = false; return }
    if (!dirty || !session.available) return
    let cancelled = false
    setSaveStatus(loadingImages ? 'Loading images… Draft not saved yet.' : 'Saving draft…')
    void session.save({ source, filename, theme, preset: themePreset, dark, slide: current }, images).then(() => {
      if (!cancelled && !loadingImages) setSaveStatus('Draft saved in this browser.')
    }).catch(() => {
      if (!cancelled) setSaveStatus('Draft not saved. Browser storage may be full or unavailable. Keep a copy of your Markdown.')
    })
    return () => { cancelled = true }
  }, [session, source, filename, theme, themePreset, dark, current, images, dirty, loadingImages, saveGeneration])

  async function showDrafts() {
    draftsDialog.current?.showModal()
    setDraftError('')
    setDraftBusy(true)
    try {
      await session.flush().catch(() => {})
      setDrafts(await session.list())
    } catch { setDraftError('Could not read saved drafts in this browser.') }
    finally { setDraftBusy(false) }
  }

  async function recoverDraft(id: string) {
    setDraftBusy(true)
    setLoading(true)
    try {
      await session.flush()
      const next = await startDraft(id)
      if (!next.available || !next.recovered) {
        next.release()
        throw new Error('This draft could not be recovered. Your current deck is unchanged.')
      }
      draftsDialog.current?.close()
      session.release()
      replaceSession(next)
    } catch { setDraftError('This draft could not be recovered. Your current deck is unchanged.') }
    finally { setDraftBusy(false); setLoading(false) }
  }

  async function discardDraft(id: string) {
    const resetCurrent = id === session.id
    if (!window.confirm(resetCurrent ? 'Discard this draft and return to the sample deck?' : 'Permanently discard this saved draft?')) return
    setDraftBusy(true)
    setLoading(true)
    setDraftError('')
    try {
      await session.discard(resetCurrent ? session.id : id)
      if (resetCurrent) {
        const next = await startDraft(null)
        draftsDialog.current?.close()
        session.release()
        replaceSession(next)
      } else setDrafts(await session.list())
    } catch (error) { setDraftError(error instanceof Error ? error.message : 'Could not discard this draft.') }
    finally { setDraftBusy(false); setLoading(false) }
  }

  // Artwork belongs only to the bundled example with unmodified preset colors.
  const preset = source === sample && presetNames.find(name => matchesPreset(theme, name))
  const cover = preset ? 'data:image/svg+xml;base64,' + btoa(artwork[preset]) : ''

  useLayoutEffect(() => {
    if (!strip.current) return
    const keys = slides.map((slide, index) => {
      const dimensions = imageSources[index].map(source => {
        const image = images.get(imageKey(source) ?? '')
        return image && [image.width, image.height]
      })
      return slideFitKey(slide, index, theme.font, Boolean(cover)) + JSON.stringify(dimensions)
    })
    fitCache.current = measureSlideFits(strip.current, keys, fitCache.current)
    setFits(keys.map(key => fitCache.current.get(key)!))
  }, [slides, theme, cover, imageSources, images])

  // Scroll only the filmstrip, without moving the page or stealing editor focus.
  useEffect(() => {
    const nav = strip.current
    const thumb = nav?.children[current]
    if (!nav || !thumb) return
    const reveal = () => {
      const bounds = nav.getBoundingClientRect()
      const rect = thumb.getBoundingClientRect()
      if (rect.left < bounds.left + 6) nav.scrollLeft += rect.left - bounds.left - 6
      else if (rect.right > bounds.right - 6) nav.scrollLeft += rect.right - bounds.right + 6
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [current, slides.length])

  function editSlide(index: number) {
    const field = editor.current!
    const offset = contentStart(slides[index])
    field.setSelectionRange(offset, offset)
    field.focus()
    setSelection({ caret: offset })
  }

  function navigate(index: number) {
    if (index < 0 || index >= slides.length) return
    setSelection({ slide: index })
    // Keep keyboard focus off a navigation button that might become disabled.
    if (strip.current?.contains(document.activeElement)) {
      const target = strip.current.children[index] as HTMLButtonElement
      target.focus({ preventScroll: true })
    } else {
      preview.current?.focus({ preventScroll: true })
    }
  }

  useEffect(() => {
    const dialog = playback.current!
    function syncFullscreen() {
      if (!document.fullscreenElement && dialog.open) dialog.close()
    }
    dialog.addEventListener('fullscreenchange', syncFullscreen)
    return () => dialog.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  function startPlayback() {
    const dialog = playback.current!
    dialog.showModal()
    // The modal already fills the viewport if native fullscreen is unavailable.
    if (document.fullscreenEnabled) void playbackScreen.current!.requestFullscreen().catch(() => {})
  }

  function stopPlayback() {
    const dialog = playback.current!
    if (document.fullscreenElement === playbackScreen.current) {
      void document.exitFullscreen().catch(() => dialog.close())
    } else {
      dialog.close()
    }
  }

  function slideArrow(event: KeyboardEvent, changeSlide: (index: number) => void) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const index = current + (event.key === 'ArrowLeft' ? -1 : 1)
    if (index >= 0 && index < slides.length) changeSlide(index)
  }

  function selectPlaybackSlide(index: number) {
    setSelection({ slide: index })
    if (index === 0 || index === slides.length - 1) exitPlayback.current?.focus()
  }

  // Keep a real link available if the browser blocks an automatic download.
  useEffect(() => {
    if (!downloadUrl) return
    fileLink.current?.click()
    return () => URL.revokeObjectURL(downloadUrl)
  }, [downloadUrl])

  async function download() {
    setDownloadUrl('')
    setExporting(true)
    setError('')
    try {
      // Load the PowerPoint library only when the user requests a download.
      const { measure, overflowingSlides, presentation, pptxFile } = await import('./powerpoint')
      const pages = measure(strip.current!)
      const overflow = overflowingSlides(pages)
      fits.forEach((fit, index) => {
        if (fit.overflows && !overflow.includes(index + 1)) overflow.push(index + 1)
      })
      overflow.sort((a, b) => a - b)
      if (overflow.length && !window.confirm(
        'Content may extend beyond the slide edge on slides ' + overflow.join(', ') + '. Export anyway?'
      )) return
      const deck = presentation(slides, pages, cover, theme)
      setDownloadUrl(URL.createObjectURL(await pptxFile(deck)))
    } catch {
      setError('Could not export this presentation. Your Markdown is unchanged.')
    } finally {
      setExporting(false)
    }
  }

  async function loadImages<T>(entries: [string, T][], decode: (value: T) => ReturnType<typeof decodeSlideImage>, unmatched = 0) {
    setDirty(true)
    setLoadingImages(true)
    setImageMessage('')
    setDownloadUrl('')
    const loaded = new Map(images)
    let failed = 0
    const queue = entries.values()
    async function loadNextImages() {
      for (const [key, value] of queue) {
        try {
          loaded.set(key, await decode(value))
        } catch {
          loaded.delete(key)
          failed++
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(entries.length, 4) }, loadNextImages))
    setImages(loaded)
    const failures = failed ? `Couldn’t load ${failed} ${failed === 1 ? 'image' : 'images'}.` : ''
    const matches = unmatched ? 'Local image filenames must match a single Markdown path.' : ''
    setImageMessage([failures, matches].filter(Boolean).join(' '))
    setLoadingImages(false)
  }

  function insertImage(alt: string, destination: string) {
    setDirty(true)
    const field = editor.current!
    const offset = imageInsertionOffset(source, slides[current], field.selectionEnd)
    const label = alt.replace(/[\r\n]/g, ' ').replace(/[\\\[\]]/g, '\\$&')
    const url = destination.replace(/[<>\\]/g, character => '%' + character.charCodeAt(0).toString(16))
    const before = offset > 0 ? '\n\n' : ''
    const after = offset < source.length ? '\n\n' : ''
    field.setRangeText(`${before}![${label}](<${url}>)${after}`, offset, offset, 'end')
    imageDialog.current?.close()
    field.focus()
    field.setSelectionRange(offset + before.length, offset + before.length)
    setSource(field.value)
    setSelection({ caret: offset + before.length })
    setDownloadUrl('')
    setImageMessage('')
  }

  async function open(file: File) {
    if (!/\.md$/i.test(file.name)) {
      setError('Choose a Markdown (.md) file.')
      return
    }
    if (source !== sample && source && !window.confirm('Replace the current text with this file?')) return
    setLoading(true)
    try {
      const text = await file.text()
      setDirty(true)
      setSource(text.replace(/\r\n?/g, '\n'))
      setImages(new Map())
      setImageMessage('')
      setDownloadUrl('')
      setFilename(file.name)
      setSelection({ slide: 0 })
      setError('')
    } catch {
      setError('Unable to read this file. Try another Markdown file.')
    } finally {
      setLoading(false)
    }
  }

  return <div className="workspace" data-dark={dark}>
    <header>
      <h1><svg viewBox="0 0 28 24" width="29" aria-hidden="true">
        <rect width="28" height="24" rx="6" fill="#5955dc"/>
        <path d="M12 7H8.5a2.5 2.5 0 0 0 0 5H10a2.5 2.5 0 0 1 0 5H6m9-10h2a5 5 0 0 1 0 10h-2V7Z" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>SlideDash</h1>
      <span className="filename" title={filename}>{filename}</span>
      <ThemeMenu theme={theme} initialPreset={themePreset} onPresetChange={setThemePreset} disabled={exporting} onChange={next => {
        setDirty(true)
        setDownloadUrl('')
        setTheme(next)
      }}/>
      <button className="mode" aria-label={dark ? 'Use light mode' : 'Use dark mode'}
        onClick={() => { setDirty(true); setDark(!dark) }}><Icon name={dark ? 'sun' : 'moon'}/></button>
      <button className="export" disabled={!slides.length || loading || exporting || loadingImages} onClick={download}>
        <Icon name="download"/>{exporting ? 'Exporting…' : 'Export'}
      </button>
    </header>
    <div className="draft-bar">
      <span aria-live="polite">{saveStatus}</span>
      <button ref={draftsButton} disabled={!session.available || loading || exporting || loadingImages}
        aria-haspopup="dialog" onClick={() => void showDrafts()}>Drafts</button>
    </div>
    <main>
      <section id="editor" className="editor" style={{ flexBasis: split + '%' }} aria-label="Editor">
        <div className="bar">
          <label htmlFor="source"><Icon name="file"/>Markdown</label>
          <input ref={input} hidden type="file" accept=".md" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void open(file)
          }}/>
          <button disabled={loading || exporting || loadingImages} onClick={() => input.current?.click()}><Icon name="folder"/>Open</button>
          <button disabled={loading || exporting || loadingImages} aria-haspopup="dialog" onClick={() => {
            setImageUrlError('')
            imageDialog.current?.showModal()
          }}><Icon name="image"/>Add image</button>
        </div>
        <input ref={imageInput} hidden type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={event => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            if (!files.length) return
            const matched = matchLocalImages(files, sources)
            void loadImages(matched, decodeSlideImage, files.length - matched.length)
          }}/>
        {(missingLocalImages || remoteImages.length > 0 || loadingImages || imageMessage) && <div className="bar image-actions">
          {missingLocalImages && <button disabled={loading || exporting || loadingImages}
            onClick={() => imageInput.current?.click()}>Choose files for local image links</button>}
          {remoteImages.length > 0 && <button disabled={loading || exporting || loadingImages}
            onClick={() => void loadImages(remoteImages.map(url => [url, url]), fetchSlideImage)}>
            Load {remoteImages.length === 1 ? 'linked image' : `${remoteImages.length} linked images`}
          </button>}
          {(loadingImages || imageMessage) && <p role="status">{loadingImages ? 'Loading images…' : imageMessage}</p>}
        </div>}
        {downloadUrl && <div role="status">PowerPoint ready.{' '}
          <a ref={fileLink} href={downloadUrl} download={filename.replace(/\.md$/i, '') + '.pptx'}>
            Download .pptx
          </a>
        </div>}
        {error && <div role="alert">{error}</div>}
        <textarea ref={editor} id="source" spellCheck={false} readOnly={loading || exporting} value={source}
          placeholder="Write or paste Markdown…"
          onChange={({ currentTarget: field }) => {
            setDirty(true)
            setDownloadUrl('')
            setSource(field.value)
            // Forward Delete can change slide boundaries without moving the caret.
            setSelection({ caret: selectionCaret(field) })
          }}
          onSelect={({ currentTarget: field }) => {
            setSelection({ caret: selectionCaret(field) })
          }}/>
        <footer>{slides.length} {slides.length === 1 ? 'slide' : 'slides'}</footer>
      </section>
      <Divider percent={split} resize={setSplit}/>
      <section className="stage" aria-label="Slide preview" onKeyDown={event => slideArrow(event, navigate)}>
        <div className="bar">
          <button ref={previewButton} disabled={!slides.length || loading}
            aria-haspopup="dialog" onClick={startPlayback}><Icon name="fullscreen"/>Preview</button>
          <button aria-label="Previous slide" disabled={!current} onClick={() => navigate(current - 1)}><Icon name="prev"/></button>
          <span aria-live="polite">{slides.length ? current+1 : 0} / {slides.length}</span>
          <button aria-label="Next slide" disabled={current+1 >= slides.length} onClick={() => navigate(current + 1)}><Icon name="next"/></button>
        </div>
        <div className="overflow-warning" aria-live="polite">
          {fits[current]?.overflows && 'Content doesn’t fit. Scroll to see the rest or shorten this slide.'}
        </div>
        <div className="canvas" ref={preview} tabIndex={0} role="group"
          aria-label="Preview, use left and right arrows to change slides"
          onClick={event => event.currentTarget.focus({ preventScroll: true })}>
          {slides.length ? <div className="paper"><Slide key={current} index={current} cover={cover} theme={theme} slide={slides[current]} scale={fits[current]?.scale} images={images}/></div> : 'Start typing to preview your first slide.'}
        </div>
        <nav ref={strip} aria-label="Slides">
          {slides.map((slide,i) => <button key={i} aria-label={`Slide ${i+1}${fits[i]?.overflows ? ', content overflow' : ''}`} aria-pressed={i===current}
            title="Double-click or press Shift+Enter to edit this slide"
            aria-keyshortcuts="Shift+Enter"
            onKeyDown={event => {
              if (event.shiftKey && event.key === 'Enter') {
                event.preventDefault()
                editSlide(i)
              }
            }}
            onClick={event => {
              event.currentTarget.focus({ preventScroll: true })
              setSelection({ slide: i })
            }}
            onDoubleClick={() => editSlide(i)}>
            <Slide slide={slide} index={i} cover={cover} theme={theme} scale={fits[i]?.scale} images={images} interactive={false}/>
            <span>{i + 1}{fits[i]?.overflows && <strong className="overflow-badge" aria-hidden="true">!</strong>}</span>
          </button>)}
        </nav>
      </section>
    </main>
    <dialog ref={draftsDialog} className="drafts-dialog" aria-labelledby="drafts-title"
      onClose={() => draftsButton.current?.focus({ preventScroll: true })}>
      <h2 id="drafts-title">Drafts in this browser</h2>
      <p>Each tab saves a separate deck. A draft already open elsewhere opens as an independent copy.</p>
      {draftError && <p role="alert">{draftError}</p>}
      {draftBusy && <p role="status">Loading drafts…</p>}
      {!drafts.length && !draftBusy && <p>No saved drafts yet. Edit a deck to save it here.</p>}
      <ul>{drafts.map(draft => <li key={draft.id}>
        <div><strong>{draft.source.match(/^#{1,6}\s+(.+)/m)?.[1] || draft.filename}</strong>
          <small>{draft.filename} · {new Date(draft.updatedAt).toLocaleString()}{draft.id === session.id && ' · Current tab'}</small></div>
        <button disabled={draftBusy || draft.id === session.id} onClick={() => void recoverDraft(draft.id)}>Recover</button>
        <button disabled={draftBusy} onClick={() => void discardDraft(draft.id)}>Discard</button>
      </li>)}</ul>
      <div className="draft-dialog-actions">
        <button disabled={draftBusy} onClick={() => void discardDraft(session.id)}>Discard current draft</button>
        <button autoFocus disabled={draftBusy} onClick={() => draftsDialog.current?.close()}>Close</button>
      </div>
    </dialog>
    <dialog ref={imageDialog} className="image-dialog" aria-labelledby="add-image-title"
      onClose={event => event.currentTarget.querySelector('form')?.reset()}>
      <h2 id="add-image-title">Add image</h2>
      <input ref={insertImageInput} hidden type="file" accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          const destination = encodeURIComponent(file.name)
          insertImage(file.name.replace(/\.[^.]+$/, ''), destination)
          void loadImages([['local:' + file.name, file]], decodeSlideImage)
        }}/>
      <button onClick={() => insertImageInput.current?.click()}>Choose image file</button>
      <form onSubmit={event => {
        event.preventDefault()
        const value = new FormData(event.currentTarget).get('url')
        const url = typeof value === 'string' ? remoteImageUrl(value.trim()) : undefined
        if (!url) {
          setImageUrlError('Enter a direct HTTPS image URL.')
          return
        }
        insertImage('Image', url)
        if (!images.has(url)) void loadImages([[url, url]], fetchSlideImage)
      }}>
        <label htmlFor="image-url">Image URL</label>
        <input id="image-url" name="url" type="url" placeholder="https://" required
          onChange={() => setImageUrlError('')}/>
        {imageUrlError && <p role="alert">{imageUrlError}</p>}
        <div className="image-dialog-actions">
          <button type="button" onClick={() => imageDialog.current?.close()}>Cancel</button>
          <button className="export" type="submit">Load and insert</button>
        </div>
      </form>
    </dialog>
    <dialog ref={playback} className="playback" aria-label="Fullscreen slide preview"
      onKeyDown={event => slideArrow(event, selectPlaybackSlide)}
      onCancel={event => {
        event.preventDefault()
        stopPlayback()
      }}
      onClose={() => previewButton.current?.focus({ preventScroll: true })}>
      <div ref={playbackScreen} className="playback-screen">
        <div className="canvas">
          {slides.length > 0 && <div className="paper"><Slide key={current} index={current}
            cover={cover} theme={theme} slide={slides[current]} scale={fits[current]?.scale} images={images}/></div>}
        </div>
        <div className="bar">
          <button ref={exitPlayback} autoFocus onClick={stopPlayback}>Exit fullscreen</button>
          <button aria-label="Previous slide" disabled={!current}
            onClick={() => selectPlaybackSlide(current - 1)}><Icon name="prev"/></button>
          <span aria-live="polite">{slides.length ? current + 1 : 0} / {slides.length}</span>
          <button aria-label="Next slide" disabled={current + 1 >= slides.length}
            onClick={() => selectPlaybackSlide(current + 1)}><Icon name="next"/></button>
        </div>
      </div>
    </dialog>
  </div>
}

const root = createRoot(document.getElementById('root')!)
let activeSession: DraftSession | undefined
function mount(session: DraftSession) {
  activeSession = session
  root.render(<App key={session.id} session={session} replaceSession={mount}/>)
}
window.addEventListener('pagehide', () => activeSession?.release())
window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
void startDraft().then(mount)
