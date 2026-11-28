/**
 * Google TTS 引擎
 *  - free ：translate_tts 免费接口（无需 Key，需代理才能缓存）
 *  - cloud：Google Cloud Text-to-Speech（API Key，直连可缓存）
 *
 * 对外只暴露：synthesize / prefetch / warm
 * 内部负责：拼 URL、限流调度、IndexedDB 缓存、LRU 淘汰、失败降级
 */
import {
  getAudio,
  hitAudio,
  putAudio,
  evictAudio,
  countAudio,
  countExisting,
  deleteAudioKeys,
  clearAudio,
} from './db'

const DEV_PROXY = '/tts-proxy'
const FREE_ENDPOINT = 'https://translate.googleapis.com/translate_tts'
const CLOUD_ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize'
const MAX_CONCURRENT = 3
const NO_PROXY_MSG =
  '免费接口必须经服务端代理才能播放（浏览器会被跨域拦截）。Docker 部署已内置；本地开发请用 npm run dev，或运行 npm run proxy 并在设置里填写代理地址。'

export const FREE_LANGS = [
  { code: 'zh-CN', label: '中文 · 普通话' },
  { code: 'zh-TW', label: '中文 · 台湾' },
  { code: 'yue', label: '粤语' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'ru', label: 'Русский' },
]

export const CLOUD_VOICES = [
  { id: 'cmn-CN-Wavenet-A', label: '普通话 · 女声 A（温柔叙述）' },
  { id: 'cmn-CN-Wavenet-B', label: '普通话 · 男声 B（沉稳）' },
  { id: 'cmn-CN-Wavenet-C', label: '普通话 · 男声 C（厚重）' },
  { id: 'cmn-CN-Wavenet-D', label: '普通话 · 女声 D（明亮）' },
  { id: 'cmn-CN-Standard-A', label: '普通话 · 女声 A（标准·省额度）' },
  { id: 'cmn-CN-Standard-B', label: '普通话 · 男声 B（标准·省额度）' },
  { id: 'cmn-TW-Wavenet-A', label: '台湾国语 · 女声 A' },
  { id: 'cmn-TW-Wavenet-B', label: '台湾国语 · 男声 B' },
  { id: 'en-US-Neural2-F', label: 'English US · Female F' },
  { id: 'en-US-Neural2-D', label: 'English US · Male D' },
  { id: 'en-GB-Neural2-A', label: 'English UK · Female A' },
  { id: 'ja-JP-Neural2-B', label: '日本語 · 女声 B' },
  { id: 'ja-JP-Neural2-C', label: '日本語 · 男声 C' },
  { id: 'ko-KR-Neural2-A', label: '한국어 · 여성 A' },
]

export function voiceLang(voiceId) {
  if (!voiceId) return ''
  const parts = voiceId.split('-')
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : voiceId
}

let settingsGetter = () => ({})
export function bindSettings(getter) {
  settingsGetter = getter
}
const S = () => settingsGetter() || {}

/* ---------------- 缓存键 ---------------- */
function hash(str) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

export function cacheKey(text) {
  const s = S()
  if (s.engine === 'cloud') {
    return `c|${voiceLang(s.voice)}|${s.voice}|${s.rate}|${hash(text)}${text.length}`
  }
  return `f|${s.lang}|${hash(text)}${text.length}`
}

/* ---------------- 并发调度 ---------------- */
const queue = []
let running = 0
const inflight = new Map()

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    const task = queue.shift()
    running++
    Promise.resolve()
      .then(task.fn)
      .then(task.resolve, task.reject)
      .finally(() => {
        running--
        pump()
      })
  }
}

function schedule(priority, fn) {
  return new Promise((resolve, reject) => {
    queue.push({ priority, fn, resolve, reject })
    queue.sort((a, b) => a.priority - b.priority)
    pump()
  })
}

/* ---------------- 地址 ---------------- */
// 探测部署方提供的能力：Docker 服务端同时代理免费接口和 Cloud 接口
let capsPromise
function serverCaps() {
  if (!capsPromise) {
    capsPromise = (async () => {
      try {
        const res = await fetch('/health', { signal: AbortSignal.timeout(2500) })
        const type = res.headers.get('content-type') || ''
        if (!res.ok || !type.includes('json')) return {}
        return await res.json()
      } catch {
        return {}
      }
    })()
  }
  return capsPromise
}

// 同源代理探测：dev / preview 由 vite 提供；静态托管首次失败后整体降级为直连
const proxyState = { broken: false }

function proxyEndpoint() {
  const custom = (S().proxy || '').trim().replace(/\/$/, '')
  if (custom) return custom.includes('tts-proxy') ? custom : `${custom}/tts-proxy`
  if (proxyState.broken) return ''
  return DEV_PROXY
}

export function freeUrl(text, lang, base) {
  const q = encodeURIComponent(text)
  const root = base || FREE_ENDPOINT
  const sep = root.includes('?') ? '&' : '?'
  return `${root}${sep}ie=UTF-8&client=gtx&tl=${encodeURIComponent(lang || 'zh-CN')}&q=${q}`
}

/* ---------------- 合成 ---------------- */
async function fetchFree(text, signal) {
  const s = S()
  const base = proxyEndpoint()
  if (!base) throw new Error('NO_PROXY')
  const res = await fetch(freeUrl(text, s.lang || 'zh-CN', base), { signal, mode: 'cors' })
  if (res.status === 404 || res.status === 405) {
    const err = new Error('代理不存在')
    err.proxyInvalid = true
    throw err
  }
  if (!res.ok) throw new Error(`TTS 请求失败（HTTP ${res.status}）`)
  const type = (res.headers.get('content-type') || '').toLowerCase()
  const blob = await res.blob()
  if (!blob.size) throw new Error('TTS 返回了空音频')
  // SPA 托管常把未知路径回落到 index.html，这里挡一下
  if (!type.includes('audio') && !blob.type.includes('audio')) {
    const err = new Error('代理返回的不是音频')
    err.proxyInvalid = true
    throw err
  }
  return blob
}

function b64ToBlob(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: 'audio/mpeg' })
}

async function fetchCloud(text, signal) {
  const s = S()
  if (!s.apiKey) throw new Error('请先在设置中填入 Google Cloud TTS 的 API Key')

  // Docker / 自建服务端：Key 只发给自己的服务器，由服务器出网访问 Google
  const cap = await serverCaps()
  if (cap.cloudProxy) {
    const res = await fetch('/cloud-tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: s.apiKey, text, voice: s.voice, lang: s.lang, rate: s.rate }),
      signal,
    })
    if (!res.ok) {
      let msg = `Cloud TTS 代理返回 ${res.status}`
      try {
        const j = await res.json()
        if (j?.error) msg = j.error
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }
    const blob = await res.blob()
    if (!blob.size) throw new Error('TTS 返回了空音频')
    return blob
  }

  const res = await fetch(`${CLOUD_ENDPOINT}?key=${encodeURIComponent(s.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: voiceLang(s.voice) || s.lang || 'cmn-CN', name: s.voice || undefined },
      audioConfig: {
        audioEncoding: 'MP3',
        speakingRate: Math.min(4, Math.max(0.25, Number(s.rate) || 1)),
        pitch: 0,
        sampleRateHertz: 24000,
      },
    }),
  })
  if (!res.ok) {
    let msg = `Google Cloud TTS 返回 ${res.status}`
    try {
      const j = await res.json()
      if (j?.error?.message) msg = j.error.message
    } catch {
      /* ignore */
    }
    if (res.status === 403) msg += '（检查 Key 是否已启用 Text-to-Speech API，或来源限制）'
    throw new Error(msg)
  }
  const data = await res.json()
  if (!data?.audioContent) throw new Error('Google 未返回音频内容')
  return b64ToBlob(data.audioContent)
}

/**
 * 取一段文本的音频
 * @returns {{url:string, key:string, cached:boolean, direct:boolean, baked:boolean}}
 */
export async function synthesize(text, { priority = 5 } = {}) {
  const s = S()
  const key = cacheKey(text)

  const cached = await hitAudio(key).catch(() => null)
  if (cached?.blob) {
    return { url: URL.createObjectURL(cached.blob), key, cached: true, direct: false, baked: s.engine === 'cloud' }
  }

  let shared = inflight.get(key)
  if (!shared) {
    shared = schedule(priority, async () => {
      if (s.engine !== 'cloud' && !proxyEndpoint()) throw new Error(NO_PROXY_MSG)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 20000)
      try {
        const blob =
          s.engine === 'cloud' ? await fetchCloud(text, controller.signal) : await fetchFree(text, controller.signal)
        return { blob, baked: s.engine === 'cloud' }
      } catch (err) {
        if (err?.name === 'AbortError') throw new Error('语音合成超时，请检查网络后重试')
        // 没有手动配置代理 → 说明同源确实没有可用的 /tts-proxy
        const noCustomProxy = !(S().proxy || '').trim()
        if (s.engine !== 'cloud' && noCustomProxy && (err?.proxyInvalid || err?.message === 'NO_PROXY')) {
          proxyState.broken = true
          throw new Error(NO_PROXY_MSG)
        }
        throw err
      } finally {
        clearTimeout(timer)
      }
    })
    inflight.set(key, shared)
    shared.finally(() => setTimeout(() => inflight.delete(key), 300)).catch(() => {})
  }

  const res = await shared
  if (res.blob) {
    putAudio({ key, blob: res.blob, size: res.blob.size, usedAt: Date.now(), createdAt: Date.now() }).catch(() => {})
    evictAudio((Number(s.cacheLimitMB) || 150) * 1024 * 1024).catch(() => {})
    return { url: URL.createObjectURL(res.blob), key, cached: false, direct: false, baked: res.baked }
  }
  return { url: '', key, cached: false, direct: false, baked: false }
}

/** 静默预取，绝不抛错 */
export async function prefetch(text, distance = 1) {
  try {
    const s = S()
    if (s.engine !== 'cloud' && !proxyEndpoint()) return false
    const key = cacheKey(text)
    const cached = await getAudio(key).catch(() => null)
    if (cached) return true
    const res = await synthesize(text, { priority: 20 + distance })
    if (res.url?.startsWith('blob:')) URL.revokeObjectURL(res.url)
    return true
  } catch {
    return false
  }
}

/** 批量预热（用于「预缓存本章」） */
export async function warm(texts, onEach) {
  let i = 0
  for (const t of texts) {
    if (i > 0 && i % 4 === 0) await new Promise((r) => setTimeout(r, 220))
    const ok = await prefetch(t, 40 + i)
    i++
    if (onEach) onEach(i, texts.length, ok)
  }
}

export async function countCached(keys) {
  return countExisting(keys)
}

export const cacheStats = countAudio
export const clearCache = async () => {
  await deleteAudioKeys([])
  await clearAudio()
}
export { evictAudio }
