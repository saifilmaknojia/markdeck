import type { SlideImage, SlideImages } from './images'
import { presets, type Preset, type Theme } from './themes'

const databaseName = 'slidedash-drafts'
const pointerKey = 'slidedash:current-draft'
const journalPrefix = 'slidedash:draft:'
const discardedCheckpoint = '{"deleted":true}'
const ownerKey = (id: string) => 'ownership:' + id
const releasedKey = (id: string) => 'slidedash:released-owner:' + id
const leaseDuration = 60_000

// These are local record IDs, not authentication secrets. HTTP origins must
// remain usable when the secure-context randomUUID API is absent.
function newId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return crypto.randomUUID()
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  } catch { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2) }
}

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
export interface RecoveredDraft extends DraftRecord { images: SlideImages, imagesStored: boolean }

function record(value: unknown): value is DraftRecord {
  if (!value || typeof value !== 'object') return false
  const d = value as DraftRecord
  return d.version === 1 && typeof d.id === 'string' && typeof d.source === 'string'
    && typeof d.filename === 'string' && typeof d.dark === 'boolean'
    && Number.isSafeInteger(d.slide) && d.slide >= 0 && Number.isFinite(d.updatedAt)
    && typeof d.imageVersion === 'string' && !!d.theme
    && typeof d.preset === 'string' && Object.hasOwn(presets, d.preset)
    && [d.theme.background, d.theme.text, d.theme.accent].every(color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color))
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
function checkpointDiscarded(id: string) {
  try { return localStorage.getItem(journalPrefix + id) === discardedCheckpoint } catch { return false }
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
  const [[stored, pictures, owner]] = await Promise.all([Promise.all([
    request(tx.objectStore('drafts').get(id)), request(tx.objectStore('images').get(id)),
    request(tx.objectStore('drafts').get(ownerKey(id))),
  ]), done])
  if (owner?.deleted) { if (!checkpointDiscarded(id)) clearJournal(id); return }
  const recent = journal(id)
  const saved = record(stored) ? stored : undefined
  const latest = recent && (!saved || recent.updatedAt > saved.updatedAt) ? recent : saved
  if (!latest) return
  const images = new Map<string, SlideImage>()
  const imagesStored = pictures?.version === latest.imageVersion && Array.isArray(pictures.entries)
  if (imagesStored) {
    for (const entry of pictures.entries) {
      if (!Array.isArray(entry) || entry.length !== 2) continue
      const [key, image] = entry
      if (typeof key === 'string' && image && typeof image.data === 'string'
        && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z\d+/]*={0,2}$/.test(image.data)
        && Number.isFinite(image.width) && Number.isFinite(image.height)
        && image.width > 0 && image.height > 0 && image.width * image.height <= 16_000_000) images.set(key, image)
    }
  }
  return { ...latest, images, imagesStored }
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
  id: string
  readonly recovered?: RecoveredDraft
  readonly available: boolean
  private pending = Promise.resolve()
  private active = true
  private savedImages?: SlideImages
  private imageVersions = new WeakMap<object, string>()
  private timestamp: number
  private owner = newId()
  private timer?: number
  private deleting = false
  onOwnershipLost?: () => void
  private probe = () => { void this.renew().catch(() => {}) }

  constructor(private db: IDBDatabase | undefined, id: string,
    private unlock?: () => void, recovered?: RecoveredDraft) {
    this.id = id
    this.available = !!db
    this.recovered = recovered
    this.timestamp = recovered?.updatedAt ?? 0
    if (recovered) {
      this.imageVersions.set(recovered.images, recovered.imageVersion)
      if (id === recovered.id && recovered.imagesStored) this.savedImages = recovered.images
    }
  }

  async prepare() {
    if (!this.db || !this.active || this.unlock) return
    const tx = this.db.transaction('drafts', 'readwrite')
    const done = complete(tx)
    tx.objectStore('drafts').put({ id: ownerKey(this.id), token: this.owner, until: Date.now() + leaseDuration })
    await done
    window.clearInterval(this.timer)
    this.timer = window.setInterval(this.probe, 15_000)
    window.addEventListener('focus', this.probe)
    document.addEventListener('visibilitychange', this.probe)
  }

  private async renew() {
    if (!this.db || !this.active || this.deleting || this.unlock) return
    const id = this.id
    const tx = this.db.transaction('drafts', 'readwrite')
    const done = complete(tx)
    void done.catch(() => {})
    const owner = await request(tx.objectStore('drafts').get(ownerKey(id)))
    if (!this.active || this.deleting) { await done; return }
    const lost = owner?.token !== this.owner
    if (!lost) tx.objectStore('drafts').put({ id: ownerKey(id), token: this.owner, until: Date.now() + leaseDuration })
    await done
    if (lost && this.active && !this.deleting && id === this.id) this.onOwnershipLost?.()
  }

  private fork() {
    const oldId = this.id
    const checkpoint = journal(oldId)
    this.id = newId()
    this.savedImages = undefined
    try {
      sessionStorage.setItem(pointerKey, this.id)
      if (checkpoint) {
        localStorage.setItem(journalPrefix + this.id, JSON.stringify({ ...checkpoint, id: this.id }))
        clearJournal(oldId)
      }
    } catch { /* The pending IndexedDB save still protects this copy. */ }
  }

  save(content: DraftContent, images: SlideImages) {
    if (!this.db || !this.active || this.deleting) return Promise.reject(new Error('Draft recovery unavailable'))
    // A discarded ID must not receive even a temporary text checkpoint: refresh
    // can interrupt the asynchronous ownership check before it forks the draft.
    const forked = !this.unlock && checkpointDiscarded(this.id)
    if (forked) this.fork()
    let imageVersion = this.imageVersions.get(images)
    if (!imageVersion) { imageVersion = newId(); this.imageVersions.set(images, imageVersion) }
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
      if (forked) await this.prepare()
      while (this.active && !this.deleting) {
        const tx = this.db!.transaction(['drafts', 'images'], 'readwrite')
        const done = complete(tx)
        void done.catch(() => {})
        try {
          if (!this.unlock) {
            const owner = await request(tx.objectStore('drafts').get(ownerKey(this.id)))
            if (!this.active || this.deleting) { await done; return }
            if (owner?.token !== this.owner) {
              await done
              // A suspended/expired owner must never recreate a deleted draft.
              // Keep its work as a new independent copy instead.
              this.fork()
              await this.prepare()
              continue
            }
            tx.objectStore('drafts').put({ id: ownerKey(this.id), token: this.owner, until: Date.now() + leaseDuration })
          }
          tx.objectStore('drafts').put({ ...snapshot, id: this.id })
          if (this.savedImages !== images) tx.objectStore('images').put({ id: this.id, version: imageVersion, entries: [...images] })
        } catch (error) {
          try { tx.abort() } catch { /* The transaction may already have aborted. */ }
          await done.catch(() => {})
          throw error
        }
        await done
        this.savedImages = images
        if (journal(this.id)?.updatedAt === snapshot.updatedAt) clearJournal(this.id)
        break
      }
    })
    return this.pending
  }

  flush() { return this.pending }
  release() {
    if (!this.active) return
    this.active = false
    window.clearInterval(this.timer)
    window.removeEventListener('focus', this.probe)
    document.removeEventListener('visibilitychange', this.probe)
    if (this.db && !this.unlock) {
      // pagehide cannot wait for an IndexedDB callback. Keep a synchronous,
      // token-scoped release notice if teardown interrupts the cleanup below.
      // A notice from an older owner cannot release a replacement owner's lease.
      if (!this.deleting) {
        try { localStorage.setItem(releasedKey(this.id), this.owner) } catch { /* Lease expiry remains the fallback. */ }
      }
      try {
        const tx = this.db.transaction('drafts', 'readwrite')
        const store = tx.objectStore('drafts')
        const req = store.get(ownerKey(this.id))
        req.onsuccess = () => { if (req.result?.token === this.owner) store.delete(ownerKey(this.id)) }
      } catch { /* A crashed/closed owner also expires after its lease. */ }
    }
    this.unlock?.()
    this.db?.close()
  }
  async list(): Promise<DraftRecord[]> {
    if (!this.db) throw new Error('Draft recovery unavailable')
    const tx = this.db.transaction('drafts')
    const done = complete(tx)
    const [entries]: [unknown[], void] = await Promise.all([request(tx.objectStore('drafts').getAll()), done])
    const deleted = new Set(entries.flatMap(entry => {
      const value = entry as { id?: unknown, deleted?: unknown }
      return value?.deleted && typeof value.id === 'string' && value.id.startsWith('ownership:') ? [value.id.slice('ownership:'.length)] : []
    }))
    const drafts = new Map(entries.filter(record).map(draft => [draft.id, draft]))
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!key?.startsWith(journalPrefix)) continue
        const draft = journal(key.slice(journalPrefix.length))
        if (draft && deleted.has(draft.id)) continue
        if (draft && (!drafts.has(draft.id) || drafts.get(draft.id)!.updatedAt < draft.updatedAt)) drafts.set(draft.id, draft)
      }
    } catch { /* Saved IndexedDB drafts are still listed. */ }
    return [...drafts.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }
  async discard(id: string) {
    if (!this.db) throw new Error('Draft recovery unavailable')
    const current = id === this.id
    let release: (() => void) | undefined
    let previousCheckpoint: string | null | undefined
    let marked = false
    let transaction: IDBTransaction | undefined
    if (current) {
      await this.flush().catch(() => {})
      // The queued save may have forked after losing ownership. Discard the
      // resulting current draft, not the ID captured before the flush.
      id = this.id
      this.deleting = true
    }
    else {
      release = await lock(id)
      if (!release && navigator.locks) throw new Error('This draft is open in another tab. Close that tab before discarding it.')
    }
    try {
      const tx = this.db.transaction(['drafts', 'images'], 'readwrite')
      transaction = tx
      const done = complete(tx)
      void done.catch(() => {})
      if (!release && !current) {
        const owner = await request(tx.objectStore('drafts').get(ownerKey(id)))
        let released = false
        try { released = !!owner?.token && localStorage.getItem(releasedKey(id)) === owner.token } catch { /* Fail closed until lease expiry. */ }
        if (owner?.token && owner.until > Date.now() && !released) {
          await done
          throw new Error('This draft is open in another tab. Close that tab before discarding it.')
        }
      }
      // Publish deletion intent before the async commit, so resumed owners
      // checkpoint new edits under a fresh ID immediately. Roll back on failure.
      try {
        previousCheckpoint = localStorage.getItem(journalPrefix + id)
        localStorage.setItem(journalPrefix + id, discardedCheckpoint)
        marked = true
      } catch { /* IndexedDB remains authoritative when checkpoints are unavailable. */ }
      tx.objectStore('drafts').put({ id: ownerKey(id), deleted: true })
      tx.objectStore('drafts').delete(id)
      tx.objectStore('images').delete(id)
      await done
      try { localStorage.removeItem(releasedKey(id)) } catch { /* Best effort. */ }
    } catch (error) {
      try { transaction?.abort() } catch { /* The transaction may already have finished. */ }
      if (marked && checkpointDiscarded(id)) {
        try {
          if (previousCheckpoint === null) clearJournal(id)
          else if (previousCheckpoint !== undefined) localStorage.setItem(journalPrefix + id, previousCheckpoint)
        } catch { /* Storage failures are reported to the caller. */ }
      }
      this.deleting = false
      throw error
    }
    finally { release?.() }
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
  let session: DraftSession | undefined
  try {
    db = await database()
    release = id ? await lock(id) : undefined
    recovered = id ? await read(db, id) : undefined
    if (explicit && !recovered) throw new Error('Draft no longer exists')
    const copy = !!recovered && !release
    if (!recovered || !release || !id) {
      release?.()
      id = newId()
      release = await lock(id)
    }
    session = new DraftSession(db, id!, release, recovered)
    await session.prepare()
    if (copy && recovered) await session.save(recovered, recovered.images)
    try { sessionStorage.setItem(pointerKey, session.id) } catch { /* Recent drafts still work. */ }
    return session
  } catch {
    if (session) session.release()
    else { release?.(); db?.close() }
    return new DraftSession(undefined, newId(), undefined, recovered)
  }
}
