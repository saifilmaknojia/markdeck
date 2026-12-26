import type { SlideImage, SlideImages } from './images'
import { presets, type Preset, type Theme } from './themes'

const databaseName = 'slidedash-drafts'
const pointerKey = 'slidedash:current-draft'
const journalPrefix = 'slidedash:draft:'

export interface DraftContent {
  source: string
  filename: string
  theme: Theme
  preset: Preset
  dark: boolean
  slide: number
}
export interface DraftRecord extends DraftContent {
  id: string
  version: 1
  updatedAt: number
  imageVersion: string
}
export interface RecoveredDraft extends DraftRecord { images: SlideImages }

function record(value: unknown): value is DraftRecord {
  if (!value || typeof value !== 'object') return false
  const d = value as DraftRecord
  return d.version === 1 && typeof d.id === 'string' && typeof d.source === 'string'
    && typeof d.filename === 'string' && typeof d.dark === 'boolean'
    && Number.isSafeInteger(d.slide) && d.slide >= 0 && Number.isFinite(d.updatedAt)
    && typeof d.imageVersion === 'string' && !!d.theme
    && Object.hasOwn(presets, d.preset)
    && [d.theme.background, d.theme.text, d.theme.accent].every(color => /^#[\da-f]{6}$/i.test(color))
    && typeof d.theme.font === 'string' && /^[\w ,\-]{1,80}$/.test(d.theme.font)
}
function journal(id: string): DraftRecord | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(journalPrefix + id) ?? 'null')
    if (record(value) && value.id === id) return value
  } catch { /* IndexedDB can still work if localStorage is disabled. */ }
}
function clearJournal(id: string) {
  try { localStorage.removeItem(journalPrefix + id) } catch { /* Best effort. */ }
}
function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Draft storage failed'))
  })
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false
    const open = indexedDB.open(databaseName, 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('drafts', { keyPath: 'id' })
      open.result.createObjectStore('images', { keyPath: 'id' })
    }
    open.onsuccess = () => {
      if (blocked) { open.result.close(); return }
      open.result.onversionchange = () => open.result.close()
      resolve(open.result)
    }
    open.onerror = () => reject(open.error)
    open.onblocked = () => { blocked = true; reject(new Error('Draft storage is busy')) }
  })
}

async function read(db: IDBDatabase, id: string): Promise<RecoveredDraft | undefined> {
  const tx = db.transaction(['drafts', 'images'])
  const done = complete(tx)
  const [[stored, pictures]] = await Promise.all([Promise.all([
    request(tx.objectStore('drafts').get(id)), request(tx.objectStore('images').get(id)),
  ]), done])
  const recent = journal(id)
  const saved = record(stored) ? stored : undefined
  const latest = recent && (!saved || recent.updatedAt > saved.updatedAt) ? recent : saved
  if (!latest) return
  const images = new Map<string, SlideImage>()
  if (pictures?.version === latest.imageVersion && Array.isArray(pictures.entries)) {
    for (const entry of pictures.entries) {
      if (!Array.isArray(entry) || entry.length !== 2) continue
      const [key, image] = entry
      if (typeof key === 'string' && image && typeof image.data === 'string'
        && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z\d+/]*={0,2}$/.test(image.data)
        && Number.isFinite(image.width) && Number.isFinite(image.height)
        && image.width > 0 && image.height > 0 && image.width * image.height <= 16_000_000) images.set(key, image)
    }
  }
  return { ...latest, images }
}

// A lock lasts for the lifetime of this document. Cloned sessionStorage cannot
// make a duplicated tab the second writer of an existing draft.
async function lock(id: string): Promise<(() => void) | undefined> {
  if (!navigator.locks) return
  return new Promise(resolve => {
    void navigator.locks.request('slidedash:draft:' + id, { ifAvailable: true }, held => {
      if (!held) { resolve(undefined); return }
      return new Promise<void>(release => resolve(release))
    }).catch(() => resolve(undefined))
  })
}

export class DraftSession {
  readonly id: string
  readonly recovered?: RecoveredDraft
  readonly available: boolean
  private pending = Promise.resolve()
  private active = true
  private savedImages?: SlideImages
  private imageVersions = new WeakMap<object, string>()
  private timestamp: number

  constructor(private db: IDBDatabase | undefined, id: string,
    private unlock?: () => void, recovered?: RecoveredDraft) {
    this.id = id
    this.available = !!db
    this.recovered = recovered
    this.timestamp = recovered?.updatedAt ?? 0
  }

  save(content: DraftContent, images: SlideImages) {
    if (!this.db || !this.active) return Promise.reject(new Error('Draft recovery unavailable'))
    let imageVersion = this.imageVersions.get(images)
    if (!imageVersion) { imageVersion = crypto.randomUUID(); this.imageVersions.set(images, imageVersion) }
    const snapshot: DraftRecord = {
      source: content.source, filename: content.filename, theme: content.theme,
      preset: content.preset, dark: content.dark, slide: content.slide, id: this.id, version: 1, imageVersion,
      updatedAt: this.timestamp = Math.max(Date.now(), this.timestamp + 1),
    }
    // A small synchronous checkpoint protects the latest text on immediate reload.
    // Image bytes stay in IndexedDB and are rewritten only when attachments change.
    try { localStorage.setItem(journalPrefix + this.id, JSON.stringify(snapshot)) } catch { /* IndexedDB remains the main store. */ }
    this.pending = this.pending.catch(() => {}).then(async () => {
      if (!this.active) return
      const tx = this.db!.transaction(['drafts', 'images'], 'readwrite')
      const done = complete(tx)
      try {
        tx.objectStore('drafts').put(snapshot)
        if (this.savedImages !== images) tx.objectStore('images').put({ id: this.id, version: imageVersion, entries: [...images] })
      } catch (error) {
        tx.abort()
        await done.catch(() => {})
        throw error
      }
      await done
      this.savedImages = images
      if (journal(this.id)?.updatedAt === snapshot.updatedAt) clearJournal(this.id)
    })
    return this.pending
  }

  flush() { return this.pending }
  release() {
    this.active = false
    this.unlock?.()
    this.db?.close()
  }
  async list(): Promise<DraftRecord[]> {
    if (!this.db) throw new Error('Draft recovery unavailable')
    const tx = this.db.transaction('drafts')
    const done = complete(tx)
    const [entries]: [unknown[], void] = await Promise.all([request(tx.objectStore('drafts').getAll()), done])
    const drafts = new Map(entries.filter(record).map(draft => [draft.id, draft]))
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!key?.startsWith(journalPrefix)) continue
        const draft = journal(key.slice(journalPrefix.length))
        if (draft && (!drafts.has(draft.id) || drafts.get(draft.id)!.updatedAt < draft.updatedAt)) drafts.set(draft.id, draft)
      }
    } catch { /* Saved IndexedDB drafts are still listed. */ }
    return [...drafts.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }
  async discard(id: string) {
    if (!this.db) throw new Error('Draft recovery unavailable')
    let release: (() => void) | undefined
    if (id === this.id) await this.flush().catch(() => {})
    else {
      release = await lock(id)
      if (!release) throw new Error('This draft is open in another tab. Close that tab before discarding it.')
    }
    try {
      const tx = this.db.transaction(['drafts', 'images'], 'readwrite')
      const done = complete(tx)
      tx.objectStore('drafts').delete(id)
      tx.objectStore('images').delete(id)
      await done
      clearJournal(id)
    } finally { release?.() }
  }
}

/** Passing null starts a fresh deck; passing an ID opens that saved draft. */
export async function startDraft(id?: string | null): Promise<DraftSession> {
  const explicit = typeof id === 'string'
  if (id === undefined) {
    try { id = sessionStorage.getItem(pointerKey) } catch { id = null }
  }
  let db: IDBDatabase | undefined
  let release: (() => void) | undefined
  let recovered: RecoveredDraft | undefined
  try {
    db = await database()
    release = id ? await lock(id) : undefined
    recovered = id ? await read(db, id) : undefined
    if (explicit && !recovered) throw new Error('Draft no longer exists')
    const copy = !!recovered && !release
    if (!release || !id) {
      id = crypto.randomUUID()
      release = await lock(id)
    }
    const session = new DraftSession(db, id!, release, recovered)
    if (copy && recovered) await session.save(recovered, recovered.images)
    try { sessionStorage.setItem(pointerKey, session.id) } catch { /* Recent drafts still work. */ }
    return session
  } catch {
    release?.(); db?.close()
    return new DraftSession(undefined, crypto.randomUUID(), undefined, recovered)
  }
}
