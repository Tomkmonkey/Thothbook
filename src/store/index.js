/**
 * 全局状态（不引入 pinia，保持轻量）
 */
import { reactive } from 'vue'
import {
  listLibrary,
  putLibraryItem,
  getBookBody,
  putBookBody,
  deleteLibraryItem,
  deleteBookBody,
  kvGet,
  kvSet,
  purgeLegacyAudio,
} from '../lib/db'
import { parseEpub } from '../lib/epub'
import { detectLang } from '../lib/segment'
import { storageMode } from '../lib/audiocache'

export const DEFAULT_SETTINGS = {
  engine: 'free', // free | cloud
  apiKey: '',
  lang: 'zh-CN',
  voice: 'cmn-CN-Wavenet-A',
  rate: 1,
  lookahead: 6,
  cacheLimitMB: 150,
  proxy: '',
  autoLang: true,
  autoScroll: true,
  fontSize: 19.5,
}

export const store = reactive({
  ready: false,
  books: [],
  activeId: null,
  book: null,
  loading: false,
  loadingLabel: '',
  loadingPercent: 0,
  settingsOpen: false,
  settingsTab: 'engine',
  tocOpen: false,
  settings: { ...DEFAULT_SETTINGS },
  toasts: [],
})

/* ---------------- toast ---------------- */
let toastSeq = 0
export function toast(message, type = 'info', ttl = 3800) {
  const id = ++toastSeq
  store.toasts.push({ id, message, type })
  setTimeout(() => {
    const i = store.toasts.findIndex((t) => t.id === id)
    if (i > -1) store.toasts.splice(i, 1)
  }, ttl)
}
export function dismissToast(id) {
  const i = store.toasts.findIndex((t) => t.id === id)
  if (i > -1) store.toasts.splice(i, 1)
}

/* ---------------- 初始化 ---------------- */
export async function initStore() {
  const saved = await kvGet('settings', null)
  if (saved && typeof saved === 'object') {
    store.settings = { ...DEFAULT_SETTINGS, ...saved }
  }
  await refreshShelf()
  store.ready = true
  // 只有真正用上 Cache Storage 时才清旧 IndexedDB 音频；
  // http://IP 部署走的是 IDB 降级后端，那些记录还要继续用
  if (storageMode() === 'cache') purgeLegacyAudio().catch(() => {})
}

export async function refreshShelf() {
  const items = await listLibrary()
  items.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0))
  store.books = items
}

/* ---------------- 设置 ---------------- */
let settingsTimer = null
export function patchSettings(patch) {
  Object.assign(store.settings, patch)
  clearTimeout(settingsTimer)
  settingsTimer = setTimeout(() => {
    kvSet('settings', { ...store.settings }).catch(() => {})
  }, 200)
}

/* ---------------- 导入 ---------------- */
function uid() {
  return 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

export async function importEpub(file, { open = true, autoplay = true } = {}) {
  if (!file) return null
  if (!/\.epub$/i.test(file.name)) {
    toast('只支持 .epub 格式的文件', 'error')
    return null
  }
  store.loading = true
  store.loadingPercent = 2
  store.loadingLabel = '读取文件'
  try {
    const { meta, chapters } = await parseEpub(file, (p) => {
      store.loadingPercent = p.percent
      store.loadingLabel = p.label
    })

    const id = uid()
    const duration = Math.round(meta.chars / 4.4)
    const item = {
      id,
      title: meta.title,
      author: meta.author,
      cover: meta.cover,
      chars: meta.chars,
      chapterCount: meta.chapterCount,
      segmentCount: meta.segmentCount,
      duration,
      addedAt: Date.now(),
      lastReadAt: Date.now(),
      progress: 0,
    }
    await putLibraryItem(item)
    await putBookBody({ id, chapters })
    store.books.unshift(item)

    // 自动识别语言
    if (store.settings.autoLang) {
      const sample = chapters.slice(0, 3).map((c) => c.blocks.map((b) => b.text).join('')).join('')
      const lang = detectLang(sample)
      if (lang !== store.settings.lang) patchSettings({ lang })
    }

    if (open) {
      await openBook(id, { autoplay })
      toast(`《${meta.title}》已切分为 ${meta.segmentCount} 段`, 'success')
    } else {
      toast(`《${meta.title}》已加入书架`, 'success')
    }
    return item
  } catch (err) {
    console.error(err)
    toast(err?.message || '解析失败，请换一本 EPUB 试试', 'error', 6000)
    return null
  } finally {
    store.loading = false
    store.loadingPercent = 100
  }
}

/* ---------------- 打开 / 关闭 ---------------- */
export async function openBook(id, { autoplay = false } = {}) {
  const item = store.books.find((b) => b.id === id)
  if (!item) return
  store.loading = true
  store.loadingPercent = 60
  store.loadingLabel = '载入正文'
  try {
    const body = await getBookBody(id)
    if (!body) {
      toast('正文数据丢失，请重新导入', 'error')
      return
    }
    const pos = await kvGet('pos:' + id, null)
    store.book = { ...item, chapters: body.chapters, pos }
    store.activeId = id
    store.tocOpen = false
    if (autoplay) store.book._autoplay = true
  } finally {
    store.loading = false
  }
}

export function closeBook() {
  store.book = null
  store.activeId = null
  store.tocOpen = false
  refreshShelf()
}

export async function removeBook(id) {
  await deleteLibraryItem(id)
  await deleteBookBody(id)
  await kvSet('pos:' + id, null)
  store.books = store.books.filter((b) => b.id !== id)
  if (store.activeId === id) closeBook()
  toast('已从书架移除', 'info')
}

/* ---------------- 进度 ---------------- */
export async function persistProgress({ cursor, chapterIndex, percent }) {
  const id = store.activeId
  if (!id) return
  kvSet('pos:' + id, { cursor, chapterIndex, percent, at: Date.now() }).catch(() => {})
  const item = store.books.find((b) => b.id === id)
  if (item) {
    item.progress = percent
    item.lastReadAt = Date.now()
  }
}

export async function flushLibraryMeta() {
  const item = store.books.find((b) => b.id === store.activeId)
  if (!item) return
  await putLibraryItem({ ...item }).catch(() => {})
}
