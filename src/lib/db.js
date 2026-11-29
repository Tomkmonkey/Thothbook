/**
 * IndexedDB 轻封装
 * 三个在用 store：
 *  library —— 书架元信息（含封面 dataURL）
 *  books   —— 正文（章节 / 段落 / 切片）
 *  kv      —— 设置、进度等零散键值
 *
 * 注意：音频缓存已经迁到 Cache Storage（src/lib/audiocache.js），
 * 这里的 audio store 只为兼容旧库保留，启动后会被 purgeLegacyAudio() 清空回收空间。
 */
const DB_NAME = 'tingshu-guai'
const DB_VERSION = 1
const STORES = ['library', 'books', 'audio', 'kv']
const TX_TIMEOUT = 15000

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
    req.onsuccess = () => {
      const db = req.result
      // 手机内存压力下 WebKit 会静默关闭连接，之后所有 transaction() 都会抛
      // InvalidStateError。这里自愈，别让它变成整个会话性的故障。
      db.onclose = () => {
        dbPromise = null
      }
      db.onversionchange = () => {
        try {
          db.close()
        } catch {
          /* ignore */
        }
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    // 绝不能 reject：一旦 reject，dbPromise 就永久变砖。blocked 只是等别的标签页释放。
    req.onblocked = () => {
      console.warn('[db] 打开被其它标签页阻塞，继续等待')
    }
  })
  dbPromise.catch(() => {
    dbPromise = null
  })
  return dbPromise
}

function run(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        let settled = false
        let timer = null
        const finish = (next, value) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          next(value)
        }
        // 事务卡死（后台挂起 / 磁盘异常）时兜底，避免调用方永久 await
        timer = setTimeout(() => finish(reject, new Error(`[db] ${storeName} 事务超时`)), TX_TIMEOUT)

        let tx
        try {
          tx = db.transaction(storeName, mode)
        } catch (err) {
          dbPromise = null
          finish(reject, err)
          return
        }

        let req
        try {
          req = fn(tx.objectStore(storeName))
        } catch (err) {
          finish(reject, err)
          return
        }
        tx.oncomplete = () => finish(resolve, req ? req.result : undefined)
        tx.onerror = () => finish(reject, tx.error)
        tx.onabort = () => finish(reject, tx.error || new Error('事务中止'))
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

/* ---------------- kv ---------------- */
export async function kvGet(k, fallback = null) {
  const rec = await run('kv', 'readonly', (s) => s.get(k)).catch(() => null)
  return rec ? rec.v : fallback
}
export const kvSet = (k, v) => run('kv', 'readwrite', (s) => s.put({ k, v }))

/* ---------------- audio（仅作 Cache Storage 不可用时的降级后端） ----------------
 * Cache API 只在安全上下文（HTTPS / localhost）存在。用 http://IP 部署时
 * caches 直接是 undefined，这时退回这个 store 存 blob，保证缓存功能不丢。
 */
export const getAudioRecord = (key) => run('audio', 'readonly', (s) => s.get(key))
export const putAudioRecord = (rec) => run('audio', 'readwrite', (s) => s.put(rec))
export const allAudioRecords = () => run('audio', 'readonly', (s) => s.getAll())
export const countAudioRecords = () => run('audio', 'readonly', (s) => s.count())

export function deleteAudioRecords(keys = []) {
  if (!keys.length) return Promise.resolve()
  return run('audio', 'readwrite', (s) => {
    for (const k of keys) s.delete(k)
  })
}

export const clearAudioStore = () => run('audio', 'readwrite', (s) => s.clear())

/* ---------------- 旧音频缓存回收 ---------------- */
let purged = null

/**
 * 一次性清空 IndexedDB 里的旧音频缓存（已迁到 Cache Storage）。
 * 只清一次，之后靠 kv 标记短路。
 */
export function purgeLegacyAudio() {
  if (purged) return purged
  purged = (async () => {
    const done = await kvGet('audio:legacy-purged', 0).catch(() => 1)
    if (done) return 0
    let removed = 0
    try {
      removed = await run('audio', 'readonly', (s) => s.count())
      if (removed) await run('audio', 'readwrite', (s) => s.clear())
    } catch {
      /* 旧库可能没有这个 store，忽略 */
    }
    await kvSet('audio:legacy-purged', 1).catch(() => {})
    return removed
  })()
  return purged
}

export async function clearAll() {
  await Promise.all(['library', 'books', 'audio', 'kv'].map((name) => run(name, 'readwrite', (s) => s.clear())))
}
