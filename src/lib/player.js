/**
 * 播放引擎
 * - 双 audio 元素轮换，切片之间几乎无缝
 * - 当前段优先合成，其后 N 段静默预缓存（提前缓存）
 * - 跨章节连续播放、断点续听、句子级点击跳转
 */
import { reactive, computed, watch } from 'vue'
import { store, persistProgress, flushLibraryMeta } from '../store'
import { synthesize, prefetch, cacheKey, countCached, bindSettings, warm, cancelPending, invalidateAudio } from '../lib/tts'
import { flushIndex } from '../lib/audiocache'

export const player = reactive({
  chapters: [],
  playlist: [],
  cursor: 0,
  playing: false,
  buffering: false,
  rate: 1,
  error: '',
  errorKind: '',
  cacheInfo: { cached: 0, total: 0 },
  directMode: false,
  ready: false,
})

const els = [null, null]
/** 每一路元素当前持有的地址，用来精确回收（只回收 blob: 前缀） */
const slotUrls = ['', '']
/** 该路音频是否已经烘焙了语速（Cloud 引擎），是则 playbackRate 固定 1.0 */
const slotBaked = [false, false]
let activeIdx = 0
let token = 0
/** 已经预挂好的下一段：{ idx, slot } */
let armed = { idx: -1, slot: -1 }
let lastLibWrite = 0
let cacheTimer = null
let saveTimer = null
let inited = false
let mediaBound = false

const PLAY_TIMEOUT = 9000

function el(i) {
  if (!els[i]) {
    const a = new Audio()
    a.preload = 'auto'
    // 注意：不要设置 crossOrigin，否则免费接口直连（无 CORS 头）会被拒播
    els[i] = a
  }
  return els[i]
}

export const currentChapterIndex = computed(() => player.playlist[player.cursor]?.ci ?? 0)
export const currentSegment = computed(() => player.playlist[player.cursor] || null)
export const progressPercent = computed(() =>
  player.playlist.length ? (player.cursor / player.playlist.length) * 100 : 0
)
export const currentChapter = computed(() => player.chapters[currentChapterIndex.value] || null)

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max)
}

function buildPlaylist(chapters) {
  const list = []
  chapters.forEach((ch, ci) => {
    ch.startPidx = list.length
    ch.blocks.forEach((b, bi) => {
      b.segments.forEach((s, si) => {
        s.pidx = list.length
        list.push({ ci, bi, si, text: s.text })
      })
    })
  })
  return list
}

export function initPlayer() {
  if (inited) return
  inited = true
  bindSettings(() => store.settings)
  player.rate = store.settings.rate
  watch(
    () => store.settings.rate,
    (v) => {
      player.rate = v
      els.forEach((a, i) => {
        // Cloud 引擎把语速烘焙进音频了，这类片段必须保持 1.0
        if (a && !slotBaked[i]) a.playbackRate = v
      })
    }
  )
  watch(
    () => store.settings.lookahead,
    () => {
      if (player.playing) prefetchAhead(player.cursor)
    }
  )
  const flush = () => {
    const ci = currentChapterIndex.value
    persistProgress({
      cursor: player.cursor,
      chapterIndex: ci,
      percent: player.playlist.length ? (player.cursor / player.playlist.length) * 100 : 0,
    })
    // 缓存索引是防抖落盘的，页面要走时补一刀，避免首屏重建
    flushIndex()
  }
  window.addEventListener('beforeunload', flush)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  updateMediaSession()
}

export function loadBook(book, { autoplay = false } = {}) {
  stopAudio()
  player.chapters = book?.chapters || []
  player.playlist = buildPlaylist(player.chapters)
  const pos = book?.pos
  player.cursor = clamp(pos?.cursor ?? 0, 0, Math.max(0, player.playlist.length - 1))
  player.playing = false
  player.buffering = false
  player.error = ''
  player.ready = true
  refreshCacheInfo()
  if (autoplay) playAt(player.cursor)
}

export function unloadBook() {
  pause()
  stopAudio()
  player.chapters = []
  player.playlist = []
  player.cursor = 0
  player.ready = false
  player.cacheInfo = { cached: 0, total: 0 }
}

function releaseSlot(i) {
  const url = slotUrls[i]
  slotUrls[i] = ''
  if (url && url.startsWith('blob:')) URL.revokeObjectURL(url)
}

function stopAudio() {
  for (const a of els) {
    if (!a) continue
    try {
      a.onended = null
      a.onerror = null
      a.pause()
      a.removeAttribute('src')
      a.load()
    } catch {
      /* ignore */
    }
  }
  releaseSlot(0)
  releaseSlot(1)
  slotBaked[0] = false
  slotBaked[1] = false
  armed = { idx: -1, slot: -1 }
}

/** 把某一路元素指向新音频。只释放这一路自己持有的 blob 地址，互不牵连 */
function assignSrc(slot, url, baked = false) {
  const a = el(slot)
  a.onended = null
  a.onerror = null
  try {
    a.pause()
  } catch {
    /* ignore */
  }
  releaseSlot(slot)
  a.src = url
  slotUrls[slot] = url
  slotBaked[slot] = !!baked
  a.playbackRate = baked ? 1 : player.rate
  return a
}

/**
 * audio.play() 在手机上可能既不 resolve 也不 reject（资源静默失败、audio session
 * 被别的 App 抢占、缓冲迟迟不到）。没有这道超时，播放器会静默停在原地。
 */
function playGuarded(audio, ms = PLAY_TIMEOUT) {
  let timer = null
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('播放超时')
      err.code = 'PLAY_TIMEOUT'
      reject(err)
    }, ms)
  })
  const playing = audio.play()
  // 超时先返回时，play() 迟到的 rejection 不该变成 unhandled
  playing.catch(() => {})
  return Promise.race([playing, guard]).finally(() => clearTimeout(timer))
}

/**
 * 把下一段预挂到空闲的那一路元素上。
 * 命中缓存时 synthesize 只是一次索引查询，配合 load() 让浏览器提前开始缓冲，
 * 段尾衔接就完全不需要等待——这是手机上「播几句就卡」的正面解法。
 */
async function armNext(idx) {
  const nidx = idx + 1
  if (nidx >= player.playlist.length) return
  if (armed.idx === nidx) return
  const item = player.playlist[nidx]
  if (!item) return
  const myToken = token
  try {
    const res = await synthesize(item.text, { priority: 1 })
    if (!res.url) return
    if (myToken !== token) {
      if (res.url.startsWith('blob:')) URL.revokeObjectURL(res.url)
      return
    }
    const slot = 1 - activeIdx
    const a = assignSrc(slot, res.url, res.baked)
    try {
      a.load()
    } catch {
      /* ignore */
    }
    armed = { idx: nidx, slot }
  } catch {
    /* 预挂失败不致命：段尾会退回 playAt() 现场合成 */
  }
}

/** 锁屏 / 蓝牙 / CarPlay 的控制入口。不做这一步，锁屏后连暂停键都没有 */
function updateMediaSession() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  const book = store.book || {}
  const ch = currentChapter.value
  try {
    // 部分浏览器拒绝 dataURL 作为 artwork，且大图会被丢弃，这里做个尺寸闸门
    const artwork =
      book.cover && book.cover.length < 96 * 1024
        ? [{ src: book.cover, sizes: '512x512', type: 'image/jpeg' }]
        : []
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ch?.title || book.title || '听书怪',
      artist: book.author || book.title || '',
      album: book.title || '',
      artwork,
    })
  } catch {
    /* ignore */
  }

  if (!mediaBound) {
    mediaBound = true
    const bind = (name, fn) => {
      try {
        navigator.mediaSession.setActionHandler(name, fn)
      } catch {
        /* 该动作不支持 */
      }
    }
    bind('play', () => {
      if (!player.playing) playAt(player.cursor)
    })
    bind('pause', () => pause())
    bind('previoustrack', () => prev())
    bind('nexttrack', () => next())
    bind('seekbackward', () => playAt(player.cursor - 1))
    bind('seekforward', () => playAt(player.cursor + 1))
  }
  try {
    navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused'
  } catch {
    /* ignore */
  }
}

/* ---------------- 播放 ---------------- */
export async function playAt(index, { autoplay = true } = {}) {
  if (!player.playlist.length) return
  const idx = clamp(index, 0, player.playlist.length - 1)
  const myToken = ++token
  player.cursor = idx
  player.error = ''
  player.errorKind = ''
  armed = { idx: -1, slot: -1 }
  // 跳段时把排队的预取清掉，否则它们会继续占着并发槽位
  cancelPending('跳段')

  if (!autoplay) {
    player.playing = false
    saveProgress()
    updateMediaSession()
    return
  }
  player.playing = true
  player.buffering = true

  const item = player.playlist[idx]
  let res
  try {
    res = await synthesize(item.text, { priority: 0 })
  } catch (err) {
    if (myToken !== token) return
    player.buffering = false
    player.playing = false
    player.error = err?.message || '语音合成失败'
    player.errorKind = 'synth'
    return
  }
  if (myToken !== token) {
    if (res.url?.startsWith('blob:')) URL.revokeObjectURL(res.url)
    return
  }

  player.buffering = false

  const next = 1 - activeIdx
  // 先停掉另一只在放的，避免跳句时两段叠音
  const prevEl = els[activeIdx]
  if (prevEl) {
    prevEl.onended = null
    prevEl.onerror = null
    try {
      prevEl.pause()
    } catch {
      /* ignore */
    }
  }

  const audio = assignSrc(next, res.url, res.baked)
  audio.onended = () => {
    if (myToken === token) handleEnded()
  }
  audio.onerror = () => {
    if (myToken !== token) return
    // 索引说有、实际取不到（浏览器存储压力下会静默清 Cache Storage）
    // → 作废这一条再重试一次，否则会无限 404
    if (res.cached && res.key) {
      invalidateAudio(res.key)
      playAt(idx).catch(() => {})
      return
    }
    player.buffering = false
    player.playing = false
    player.error = '音频加载失败，请检查网络或代理'
    player.errorKind = 'media'
  }
  activeIdx = next

  try {
    await playGuarded(audio)
  } catch {
    if (myToken === token) {
      player.buffering = false
      player.playing = false
      player.error = audio.error
        ? '音频加载失败，请检查网络或代理设置'
        : '播放卡住了，点一下播放键重试'
      player.errorKind = audio.error ? 'media' : 'autoplay'
    }
    return
  }

  if (myToken !== token) return
  armNext(idx)
  prefetchAhead(idx)
  scheduleCacheInfo()
  saveProgress()
  updateMediaSession()
}

function handleEnded() {
  const nidx = player.cursor + 1
  if (nidx >= player.playlist.length) {
    player.playing = false
    stopAudio()
    updateMediaSession()
    return
  }

  // 下一段已经预挂好了：同步换源，零 await 直出。
  // 这里不经过 synthesize / 缓存读取，所以锁屏、切后台、JS 被节流都不影响衔接。
  if (armed.idx === nidx && armed.slot === 1 - activeIdx) {
    const myToken = token
    const slot = armed.slot
    const a = els[slot]
    activeIdx = slot
    player.cursor = nidx
    player.playing = true
    player.buffering = false
    player.error = ''
    player.errorKind = ''
    armed = { idx: -1, slot: -1 }
    a.onended = () => {
      if (myToken === token) handleEnded()
    }
    a.onerror = () => {
      if (myToken === token) playAt(nidx)
    }
    playGuarded(a)
      .then(() => {
        if (myToken !== token) return
        armNext(nidx)
        prefetchAhead(nidx)
        scheduleCacheInfo()
        saveProgress()
      })
      .catch(() => {
        // 预挂的元素放不出来 → 退回完整路径重新取一遍
        if (myToken === token) playAt(nidx)
      })
    return
  }

  playAt(nidx)
}

export function toggle() {
  if (player.playing) pause()
  else playAt(player.cursor)
}

export function pause() {
  token++
  player.playing = false
  player.buffering = false
  cancelPending('暂停')
  for (const a of els) if (a) a.pause()
  updateMediaSession()
}

export function next() {
  if (player.cursor >= player.playlist.length - 1) {
    player.playing = false
    return
  }
  playAt(player.cursor + 1)
}

export function prev() {
  const active = els[activeIdx]
  if (active && active.currentTime > 3) {
    playAt(player.cursor)
    return
  }
  playAt(player.cursor - 1)
}

export function jumpToSegment(bi, si) {
  const ch = currentChapter.value
  const seg = ch?.blocks?.[bi]?.segments?.[si]
  if (!seg || seg.pidx < 0) return
  playAt(seg.pidx)
}

export function seekChapter(ci, { autoplay = true } = {}) {
  const ch = player.chapters[ci]
  if (!ch) return
  const idx = player.playlist.findIndex((p) => p.ci === ci)
  if (idx < 0) return
  playAt(idx, { autoplay })
}

export function stop() {
  pause()
  player.cursor = 0
}

/* ---------------- 预缓存 ---------------- */
export function prefetchAhead(from) {
  const n = clamp(Number(store.settings.lookahead) || 0, 0, 20)
  // 第 1 段由 armNext() 负责（它要预挂到播放器上），这里从第 2 段开始。
  // 一次全发会把并发槽位占满，改成错峰，保证当前段的请求随时能挤进来。
  for (let d = 2; d <= n; d++) {
    const item = player.playlist[from + d]
    if (!item) break
    const myToken = token
    setTimeout(
      () => {
        if (myToken !== token || !player.playing) return
        prefetch(item.text, d)
      },
      (d - 2) * 700
    )
  }
}

/** 手动预缓存当前章节剩余内容 */
export async function warmChapter(chapterIndex = currentChapterIndex.value, onProgress) {
  const ch = player.chapters[chapterIndex]
  if (!ch) return
  const texts = []
  ch.blocks.forEach((b) => b.segments.forEach((s) => texts.push(s.text)))
  await warm(texts, (done, total, ok) => {
    if (onProgress) onProgress(done, total, ok)
    if (done % 5 === 0 || done === total) scheduleCacheInfo(0)
  })
  refreshCacheInfo()
}

/* ---------------- 缓存信息 ---------------- */
export async function refreshCacheInfo() {
  const ci = currentChapterIndex.value
  const ch = player.chapters[ci]
  if (!ch) {
    player.cacheInfo = { cached: 0, total: 0 }
    return
  }
  const keys = []
  ch.blocks.forEach((b) => b.segments.forEach((s) => keys.push(cacheKey(s.text))))
  const cached = await countCached(keys)
  player.cacheInfo = { cached, total: keys.length }
}

function scheduleCacheInfo(delay = 1400) {
  clearTimeout(cacheTimer)
  cacheTimer = setTimeout(refreshCacheInfo, delay)
}

/* ---------------- 进度 ---------------- */
export function flushProgress() {
  clearTimeout(saveTimer)
  const ci = currentChapterIndex.value
  persistProgress({
    cursor: player.cursor,
    chapterIndex: ci,
    percent: player.playlist.length ? (player.cursor / player.playlist.length) * 100 : 0,
  })
  flushLibraryMeta().catch(() => {})
}

function saveProgress() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const ci = currentChapterIndex.value
    const percent = player.playlist.length ? (player.cursor / player.playlist.length) * 100 : 0
    persistProgress({ cursor: player.cursor, chapterIndex: ci, percent })
    if (Date.now() - lastLibWrite > 12000) {
      lastLibWrite = Date.now()
      flushLibraryMeta().catch(() => {})
    }
  }, 600)
}

export function formatTime(sec) {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(ss)}` : `${m}:${pad(ss)}`
}
