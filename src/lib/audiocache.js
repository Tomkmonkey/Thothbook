/**
 * 音频缓存层
 *
 * 双后端，靠一个开关切换：
 *
 *  A. Cache Storage（首选，需要安全上下文 HTTPS / localhost）
 *     音频以 Response 存在 Cache Storage 里，页面拿到的只是一个稳定 URL
 *     /__tts/<key>，由 public/sw.js 供给。<audio> 直接指过去，预加载、缓冲、
 *     Range 全交给原生媒体管线，JS 不在「取音频」的路径上。
 *
 *  B. IndexedDB（降级，http://IP 部署时）
 *     CacheStorage 接口本身是 [SecureContext] 的，非安全源上 `caches` 直接是
 *     undefined。这时退回 IndexedDB 存 blob，播放地址只能是 blob URL——
 *     链路变长，但「缓存」这个功能不会丢。
 *
 * 两个后端共用一套 LRU 索引：{key: {size, usedAt}}，常驻内存 + 防抖落 kv，
 * 淘汰是 O(条数) 的纯算术，永远不会为了算总量把音频拉进内存。
 */
import {
  kvGet,
  kvSet,
  getAudioRecord,
  putAudioRecord,
  allAudioRecords,
  countAudioRecords,
  deleteAudioRecords,
  clearAudioStore,
} from './db'

const CACHE_NAME = 'tts-audio-v1'
const PREFIX = '/__tts/'
const IDX_KV = 'audio:index'
const IDX_VERSION = 4

/** Cache Storage 只在安全上下文里存在；这条判定决定整个缓存走哪条路 */
const HAS_CACHE_API = typeof caches !== 'undefined' && typeof caches.open === 'function'

export const storageMode = () => (HAS_CACHE_API ? 'cache' : 'idb')

export const audioUrl = (key) => `${PREFIX}${encodeURIComponent(key)}`

/* ---------------- 后端原语 ---------------- */

function openCache() {
  if (!HAS_CACHE_API) return Promise.reject(new Error('当前环境不支持 Cache API'))
  return caches.open(CACHE_NAME)
}

async function backendPut(key, blob) {
  if (HAS_CACHE_API) {
    const cache = await openCache()
    await cache.put(
      audioUrl(key),
      new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': blob.type || 'audio/mpeg',
          'X-TTS-Size': String(blob.size),
        },
      })
    )
    return
  }
  await putAudioRecord({ key, blob, size: blob.size, usedAt: Date.now(), createdAt: Date.now() })
}

async function backendRead(key) {
  if (HAS_CACHE_API) {
    const cache = await openCache()
    const res = await cache.match(audioUrl(key))
    return res ? await res.blob() : null
  }
  const rec = await getAudioRecord(key)
  return rec?.blob || null
}

async function backendRemove(keys) {
  if (!keys.length) return
  if (HAS_CACHE_API) {
    const cache = await openCache()
    await Promise.all(keys.map((k) => cache.delete(audioUrl(k))))
    return
  }
  await deleteAudioRecords(keys)
}

async function backendClear() {
  if (HAS_CACHE_API) {
    await caches.delete(CACHE_NAME)
    return
  }
  await clearAudioStore()
}

async function backendCount() {
  if (HAS_CACHE_API) {
    const cache = await openCache()
    return (await cache.keys()).length
  }
  return countAudioRecords()
}

/** 从后端反推索引。Cache API 读 Response 头；IDB 只能整条读（降级路径，仅一次） */
async function backendScan() {
  const map = new Map()
  try {
    if (HAS_CACHE_API) {
      const cache = await openCache()
      const reqs = await cache.keys()
      await Promise.all(
        reqs.map(async (req) => {
          const res = await cache.match(req).catch(() => null)
          if (!res) return
          const size =
            Number(res.headers.get('x-tts-size')) || Number(res.headers.get('content-length')) || 0
          map.set(decodeKey(req.url), { size, usedAt: 0 })
        })
      )
      return map
    }
    const all = await allAudioRecords()
    for (const rec of all) {
      if (!rec?.key) continue
      map.set(rec.key, { size: rec.size || rec.blob?.size || 0, usedAt: rec.usedAt || 0 })
    }
  } catch {
    /* 忽略：最坏情况就是索引空，重新缓存 */
  }
  return map
}

function decodeKey(url) {
  const path = new URL(url).pathname
  try {
    return decodeURIComponent(path.slice(PREFIX.length))
  } catch {
    return path.slice(PREFIX.length)
  }
}

/* ---------------- 索引 ---------------- */

/** 索引：Map<key, {size, usedAt}> */
let index = null
let loading = null
let saveTimer = null
let dirty = false

export function ensureIndex() {
  if (index) return Promise.resolve(index)
  if (loading) return loading
  loading = (async () => {
    const saved = await kvGet(IDX_KV, null).catch(() => null)
    if (saved && saved.v === IDX_VERSION && saved.items && typeof saved.items === 'object') {
      index = new Map(Object.entries(saved.items))
      // 自检：浏览器存储压力下会静默清缓存，条数对不上就重建
      const real = await backendCount().catch(() => -1)
      if (real >= 0 && real !== index.size) index = await backendScan()
      return index
    }
    index = await backendScan()
    scheduleSave(0)
    return index
  })().finally(() => {
    loading = null
  })
  return loading
}

function scheduleSave(delay = 3000) {
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flushIndex, delay)
}

/** 把索引刷进 kv。页面隐藏 / 卸载前主动调一次 */
export function flushIndex() {
  clearTimeout(saveTimer)
  if (!dirty || !index) return Promise.resolve()
  dirty = false
  const items = {}
  for (const [k, v] of index) items[k] = { size: v.size | 0, usedAt: v.usedAt | 0 }
  return kvSet(IDX_KV, { v: IDX_VERSION, items }).catch(() => {})
}

/* ---------------- 读 ---------------- */

export async function hasAudio(key) {
  const idx = await ensureIndex()
  return idx.has(key)
}

/** 命中后刷新 LRU 时间戳：只动内存 + 防抖落指标，不碰音频本体 */
export async function touchAudio(key) {
  const idx = await ensureIndex()
  const e = idx.get(key)
  if (e) {
    e.usedAt = Date.now()
    scheduleSave()
  }
  return !!e
}

/** 批量判断命中数 */
export async function countKeys(keys) {
  if (!keys || !keys.length) return 0
  const idx = await ensureIndex()
  let hit = 0
  for (const k of keys) if (idx.has(k)) hit++
  return hit
}

/** 取回音频本体。Cache API 模式下只在 SW 未接管时用，IDB 模式下是主路径 */
export async function readBlob(key) {
  try {
    return await backendRead(key)
  } catch {
    return null
  }
}

/**
 * 播放地址：
 *  - 有 Cache Storage 且 SW 已接管 → 稳定 URL，原生管线直连（最快路径）
 *  - 否则 → blob URL（降级：http 部署 / 首屏 SW 还没 claim）
 * 返回 '' 表示这条音频既没缓存也读不出来，调用方应当报错而不是拿空 src 去播。
 */
export async function playbackUrl(key, blob) {
  if (HAS_CACHE_API && swControlled()) return audioUrl(key)
  const data = blob || (await readBlob(key))
  return data ? URL.createObjectURL(data) : ''
}

/* ---------------- 写 ---------------- */

export async function putBlob(key, blob) {
  if (!blob) return false
  const idx = await ensureIndex()
  try {
    await backendPut(key, blob)
    idx.set(key, { size: blob.size, usedAt: Date.now() })
    scheduleSave()
    return true
  } catch (err) {
    // 配额满 / 私密模式等情况：当作没缓存，播放照常
    console.warn('[audio] 写入缓存失败', err)
    return false
  }
}

/**
 * 把某个 key 从索引 + 后端一起丢掉。
 * 用于「索引说命中、实际取不到」的自愈。
 */
export async function invalidate(key) {
  const idx = await ensureIndex()
  idx.delete(key)
  scheduleSave(0)
  try {
    await backendRemove([key])
  } catch {
    /* 忽略 */
  }
}

export async function removeKeys(keys = []) {
  if (!keys.length) return
  const idx = await ensureIndex()
  try {
    await backendRemove(keys)
  } catch {
    /* 忽略 */
  }
  for (const k of keys) idx.delete(k)
  scheduleSave()
}

/* ---------------- 统计 / 淘汰 ---------------- */

export async function stats() {
  const idx = await ensureIndex()
  let bytes = 0
  for (const v of idx.values()) bytes += v.size || 0
  return { count: idx.size, bytes }
}

/** 超过额度时按最久未使用淘汰。纯索引运算，不读任何音频数据 */
export async function evict(limitBytes) {
  const idx = await ensureIndex()
  let total = 0
  for (const v of idx.values()) total += v.size || 0
  if (total <= limitBytes) return { removed: 0, total }

  const sorted = [...idx.entries()].sort((a, b) => (a[1].usedAt || 0) - (b[1].usedAt || 0))
  const doomed = []
  for (const [k, v] of sorted) {
    if (total <= limitBytes) break
    doomed.push(k)
    total -= v.size || 0
  }
  await removeKeys(doomed)
  return { removed: doomed.length, total }
}

export async function clearAll() {
  try {
    await backendClear()
  } catch {
    /* 忽略 */
  }
  if (index) index.clear()
  dirty = true
  return flushIndex()
}

/* ---------------- Service Worker 接管状态 ---------------- */

let controlled = null

/**
 * 当前页面是否由 Service Worker 接管。
 * 不接管时 /__tts/<key> 会直连服务器（拿到的是 index.html），所以必须降级成 blob 播放。
 * 首次访问时 SW 会在 activate 里 clients.claim()，随后 controllerchange 把标记翻过来。
 */
export function swControlled() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return false
  if (controlled !== null) return controlled
  controlled = !!navigator.serviceWorker.controller
  if (!controlled) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      controlled = true
    })
  }
  return controlled
}

export function swSupported() {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}
