/**
 * 听书怪 · 音频缓存 Service Worker
 *
 * 职责只有一个：把 /__tts/<key> 映射到 Cache API 里的音频 Response。
 *
 * 这样 <audio> 拿到的是一个稳定的同源 URL，而不是 URL.createObjectURL() 出来的
 * blob: 地址。预加载、缓冲、Range 请求全部交给浏览器原生媒体管线处理，
 * JS 不再出现在「取音频」的关键路径上——这正是它比 IndexedDB + blob URL 强的地方。
 *
 * 缓存本身由页面侧（src/lib/audiocache.js）写入，SW 只负责读取和切片。
 */
const CACHE = 'tts-audio-v1'
const PREFIX = '/__tts/'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const names = await caches.keys()
        await Promise.all(
          names
            .filter((n) => n.startsWith('tts-audio-') && n !== CACHE)
            .map((n) => caches.delete(n))
        )
      } catch {
        /* 忽略：清旧缓存失败不影响主流程 */
      }
      await self.clients.claim()
    })()
  )
})

/** 解析 Range 头，返回 {start,end} / {invalid:true} / null */
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim())
  if (!m) return null
  const hasStart = m[1] !== ''
  const hasEnd = m[2] !== ''
  if (!hasStart && !hasEnd) return null

  let start
  let end
  if (!hasStart) {
    // bytes=-N：末尾 N 字节
    const n = Number(m[2])
    if (!n) return { invalid: true }
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = hasEnd ? Math.min(Number(m[2]), size - 1) : size - 1
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return { invalid: true }
  }
  return { start, end }
}

async function serve(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request, { ignoreSearch: true })
  if (!hit) {
    // 页面侧保证「先缓存再播放」，走到这里说明索引与实际缓存不一致
    return new Response('', { status: 404, statusText: 'audio not cached' })
  }

  const range = request.headers.get('range')
  if (!range) return hit

  const buffer = await hit.arrayBuffer()
  const size = buffer.byteLength
  const parsed = parseRange(range, size)

  if (!parsed) return hit
  if (parsed.invalid) {
    return new Response('', {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${size}` },
    })
  }

  return new Response(buffer.slice(parsed.start, parsed.end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': hit.headers.get('content-type') || 'audio/mpeg',
      'Content-Length': String(parsed.end - parsed.start + 1),
      'Content-Range': `bytes ${parsed.start}-${parsed.end}/${size}`,
      'Accept-Ranges': 'bytes',
    },
  })
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (!url.pathname.startsWith(PREFIX)) return

  event.respondWith(
    serve(request).catch(
      () => new Response('', { status: 503, statusText: 'audio cache error' })
    )
  )
})
