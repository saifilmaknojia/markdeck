import type { SlideImage, SlideImages } from './images'
import { presets, type Preset, type Theme } from './themes'

const draftKey = 'slidedash:tab-draft'

// Local cache IDs also work on HTTP origins without randomUUID.
function newId(): string {
  try {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  } catch { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) }
}

export interface DraftContent {
  source: string
  filename: string
  theme: Theme
  preset: Preset
  dark: boolean
  slide: number
}
interface DraftRecord extends DraftContent { version: 1, imageVersion: string, hasImages: boolean }
interface RecoveredDraft extends DraftRecord { images: SlideImages, imagesStored: boolean }

function record(value: unknown): value is DraftRecord {
  if (!value || typeof value !== 'object') return false
  const d = value as DraftRecord
  return d.version === 1 && typeof d.source === 'string' && typeof d.filename === 'string'
    && typeof d.dark === 'boolean' && Number.isSafeInteger(d.slide) && d.slide >= 0
    && typeof d.imageVersion === 'string' && typeof d.hasImages === 'boolean' && !!d.theme
    && typeof d.preset === 'string' && Object.hasOwn(presets, d.preset)
    && [d.theme.background, d.theme.text, d.theme.accent].every(color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color))
    && typeof d.theme.font === 'string' && /^[\w ,\-]{1,80}$/.test(d.theme.font)
}
function image(value: unknown): value is SlideImage {
  if (!value || typeof value !== 'object') return false
  const picture = value as SlideImage
  return typeof picture.data === 'string'
    && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z\d+/]*={0,2}$/.test(picture.data)
    && Number.isFinite(picture.width) && Number.isFinite(picture.height)
    && picture.width > 0 && picture.height > 0 && picture.width * picture.height <= 16_000_000
}
function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Image storage failed'))
  })
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('slidedash-tab-images', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('images', { keyPath: 'id' })
    open.onsuccess = () => {
      open.result.onversionchange = () => open.result.close()
      resolve(open.result)
    }
    open.onerror = () => reject(open.error)
  })
}

export class DraftSession {
  readonly id = newId() // React remount key, never shared as a writable draft ID.
  private pending = Promise.resolve()
  private active = true
  private savedImages?: SlideImages
  private imageVersions = new WeakMap<object, string>()

  constructor(readonly available: boolean, private db?: IDBDatabase, readonly recovered?: RecoveredDraft) {
    if (recovered?.imagesStored) {
      this.imageVersions.set(recovered.images, recovered.imageVersion)
      this.savedImages = recovered.images
    }
  }

  save(content: DraftContent, images: SlideImages): Promise<void> {
    if (!this.available || !this.active) return Promise.reject(new Error('Draft recovery unavailable'))
    const recovered = this.recovered
    const incomplete = !!recovered && !recovered.imagesStored && images === recovered.images
    let imageVersion = incomplete ? recovered.imageVersion : this.imageVersions.get(images)
    if (!imageVersion) { imageVersion = newId(); this.imageVersions.set(images, imageVersion) }
    // sessionStorage is synchronous and tab-local, including after duplication.
    // A refresh cannot expose this tab to another tab's text or attachment set.
    try { sessionStorage.setItem(draftKey, JSON.stringify({ ...content, version: 1, imageVersion, hasImages: incomplete || images.size > 0 })) }
    catch (error) { return Promise.reject(error) }
    this.pending = this.pending.catch(() => {}).then(async () => {
      if (!this.active) return
      // Keep the original cache reference until attachments are explicitly
      // changed. A transient read failure must not turn into permanent loss.
      if (incomplete) throw new Error('Image recovery incomplete')
      if (this.savedImages === images) return
      if (!images.size) { this.savedImages = images; return }
      if (!this.db) throw new Error('Image storage unavailable')
      const tx = this.db.transaction('images', 'readwrite')
      const done = complete(tx)
      try {
        // Immutable versions let duplicated tabs reuse bytes safely. Never
        // delete a version here: another tab can still reference it.
        tx.objectStore('images').put({ id: imageVersion, entries: [...images] })
      } catch (error) {
        try { tx.abort() } catch { /* The transaction may already have aborted. */ }
        await done.catch(() => {})
        throw error
      }
      await done
      this.savedImages = images
    })
    return this.pending
  }

  clear() { sessionStorage.removeItem(draftKey) }
  release() { this.active = false; this.db?.close() }
}

export async function startDraft(): Promise<DraftSession> {
  let saved: DraftRecord | undefined
  let available = true
  let raw: string | null = null
  try {
    raw = sessionStorage.getItem(draftKey)
    // Verify writes as well as reads before advertising autosave.
    sessionStorage.setItem(draftKey + ':probe', '')
    sessionStorage.removeItem(draftKey + ':probe')
  } catch { available = false }
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (record(value)) saved = value
  } catch { /* Invalid saved JSON must not disable otherwise writable storage. */ }
  if (!available && !saved) return new DraftSession(false)
  let db: IDBDatabase | undefined
  try { db = await database() } catch { /* Text recovery still works. Image saves report failure. */ }
  if (!saved) return new DraftSession(available, db)
  const images = new Map<string, SlideImage>()
  let imagesStored = !saved.hasImages
  if (db && saved.hasImages) {
    try {
      const tx = db.transaction('images')
      const done = complete(tx)
      void done.catch(() => {})
      const get = tx.objectStore('images').get(saved.imageVersion)
      const pictures = await new Promise<{ entries?: unknown[] } | undefined>((resolve, reject) => {
        get.onsuccess = () => resolve(get.result)
        get.onerror = () => reject(get.error)
      })
      await done
      if (Array.isArray(pictures?.entries)) {
        for (const entry of pictures.entries) {
          if (Array.isArray(entry) && typeof entry[0] === 'string' && image(entry[1])) images.set(entry[0], entry[1])
        }
        imagesStored = images.size > 0 && images.size === pictures.entries.length
      }
    } catch { /* Restore text even if its image cache is unavailable. */ }
  }
  return new DraftSession(available, db, { ...saved, images, imagesStored })
}
