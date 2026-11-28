/**
 * IndexedDB 轻封装
 * 四个 store：
 *  library —— 书架元信息（含封面 dataURL）
 *  books   —— 正文（章节 / 段落 / 切片）
 *  audio   —— TTS 音频缓存（LRU 淘汰）
 *  kv      —— 设置、进度等零散键值
 */
const DB_NAME = 'tingshu-guai'
const DB_VERSION = 1
const STORES = ['library', 'books', 'audio', 'kv']

let dbPromise = null

function openDB() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: name === 'kv' ? 'k' : name === 'audio' ? 'key' : 'id' })
        }
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('数据库被其他标签页占用'))
  })
  return dbPromise
}

function run(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        let req
        try {
          req = fn(store)
        } catch (err) {
          reject(err)
          return
        }
        tx.oncomplete = () => resolve(req ? req.result : undefined)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error || new Error('事务中止'))
      })
  )
}

/* ---------------- library ---------------- */
export const listLibrary = () => run('library', 'readonly', (s) => s.getAll())
export const getLibraryItem = (id) => run('library', 'readonly', (s) => s.get(id))
export const putLibraryItem = (item) => run('library', 'readwrite', (s) => s.put(item))
export const deleteLibraryItem = (id) => run('library', 'readwrite', (s) => s.delete(id))

/* ---------------- books ---------------- */
export const getBookBody = (id) => run('books', 'readonly', (s) => s.get(id))
export const putBookBody = (body) => run('books', 'readwrite', (s) => s.put(body))
export const deleteBookBody = (id) => run('books', 'readwrite', (s) => s.delete(id))

/* ---------------- audio cache ---------------- */
export const getAudio = (key) => run('audio', 'readonly', (s) => s.get(key))
export const putAudio = (record) => run('audio', 'readwrite', (s) => s.put(record))

export async function countAudio() {
  const all = await run('audio', 'readonly', (s) => s.getAll())
  let bytes = 0
  for (const a of all) bytes += a.size || a.blob?.size || 0
  return { count: all.length, bytes }
}

/** 单事务批量判断缓存命中数（避免逐条事务） */
export function countExisting(keys) {
  if (!keys || !keys.length) return Promise.resolve(0)
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction('audio', 'readonly')
        const store = tx.objectStore('audio')
        let hit = 0
        for (const k of keys) {
          const req = store.getKey(k)
          req.onsuccess = () => {
            if (req.result !== undefined) hit++
          }
        }
        tx.oncomplete = () => resolve(hit)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => resolve(hit)
      })
  )
}

export async function hitAudio(key) {
  const rec = await getAudio(key)
  if (rec) {
    rec.usedAt = Date.now()
    // 异步刷新 LRU，不阻塞播放
    putAudio(rec).catch(() => {})
  }
  return rec
}

export async function clearAudio() {
  return run('audio', 'readwrite', (s) => s.clear())
}

export async function deleteAudioKeys(keys = []) {
  if (!keys.length) return
  return run('audio', 'readwrite', (s) => {
    for (const k of keys) s.delete(k)
  })
}

/** 超过额度时按最久未使用淘汰 */
export async function evictAudio(limitBytes) {
  const all = await run('audio', 'readonly', (s) => s.getAll())
  let total = all.reduce((n, a) => n + (a.size || a.blob?.size || 0), 0)
  if (total <= limitBytes) return { removed: 0, total }
  all.sort((a, b) => (a.usedAt || 0) - (b.usedAt || 0))
  const doomed = []
  let removed = 0
  for (const a of all) {
    if (total <= limitBytes) break
    doomed.push(a.key)
    total -= a.size || a.blob?.size || 0
    removed++
  }
  await deleteAudioKeys(doomed)
  return { removed, total }
}

/* ---------------- kv ---------------- */
export async function kvGet(k, fallback = null) {
  const rec = await run('kv', 'readonly', (s) => s.get(k)).catch(() => null)
  return rec ? rec.v : fallback
}
export const kvSet = (k, v) => run('kv', 'readwrite', (s) => s.put({ k, v }))

export async function clearAll() {
  await Promise.all(STORES.map((name) => run(name, 'readwrite', (s) => s.clear())))
}
