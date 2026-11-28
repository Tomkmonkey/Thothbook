/**
 * 听书怪生产服务器（零依赖）
 *
 * 同时做两件事：
 *   1. 托管 dist/ 里的静态页面
 *   2. 把 Google TTS 请求放到服务端发出 —— 浏览器只访问同源地址，
 *      国内打不开 Google 也能正常听书
 *
 * 用法：npm run build && npm start
 * Docker 里由 Dockerfile 自动完成这两步。
 */
import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')

const PORT = Number(process.env.PORT || 3000)
const HOST = process.env.HOST || '0.0.0.0'
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*'
const RATE_LIMIT = Number(process.env.RATE_LIMIT || 120) // 次/分钟/IP，0 表示关闭
const TIMEOUT = Number(process.env.TTS_TIMEOUT || 20000)
const PROXY = (process.env.HTTPS_PROXY || process.env.https_proxy || '').trim()

const FREE_UPSTREAM = 'https://translate.googleapis.com/translate_tts'
const CLOUD_UPSTREAM = 'https://texttospeech.googleapis.com/v1/text:synthesize'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
}

function cors() {
  return {
    'Access-Control-Allow-Origin': ALLOW_ORIGIN,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length,Content-Type',
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...cors(), ...headers })
  res.end(body)
}

function json(res, status, obj) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' })
}

/* ---------------- 出网：可选 HTTPS_PROXY 隧道 ---------------- */
/**
 * 向 Google 发请求。若设置了 HTTPS_PROXY，先 CONNECT 到代理再走 TLS，
 * 这样部署在国内的服务器也能借代理出网；没设置则直连。
 */
function requestUpstream(target, { method = 'GET', headers = {}, body, timeout = TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(target)
    let done = false
    const ok = (v) => {
      if (!done) {
        done = true
        resolve(v)
      }
    }
    const fail = (e) => {
      if (!done) {
        done = true
        reject(e)
      }
    }

    function direct(socket) {
      const req = https.request(
        {
          hostname: u.hostname,
          port: 443,
          path: u.pathname + u.search,
          method,
          headers: { Host: u.hostname, ...headers },
          servername: u.hostname,
          ...(socket ? { createConnection: () => tls.connect({ socket, servername: u.hostname }) } : {}),
        },
        (up) => {
          const chunks = []
          up.on('data', (c) => chunks.push(c))
          up.on('end', () => ok({ status: up.statusCode, headers: up.headers, body: Buffer.concat(chunks) }))
        }
      )
      req.setTimeout(timeout, () => req.destroy(new Error('上游请求超时')))
      req.on('error', fail)
      if (body) req.write(body)
      req.end()
    }

    if (!PROXY) return direct()

    let p
    try {
      p = new URL(PROXY)
    } catch {
      return fail(new Error('HTTPS_PROXY 格式不正确'))
    }
    const proxyHeaders = {}
    if (p.username) {
      const auth = decodeURIComponent(p.username) + ':' + decodeURIComponent(p.password || '')
      proxyHeaders['Proxy-Authorization'] = 'Basic ' + Buffer.from(auth).toString('base64')
    }
    const requester = p.protocol === 'https:' ? https : http
    const c = requester.request({
      host: p.hostname,
      port: Number(p.port) || (p.protocol === 'https:' ? 443 : 80),
      method: 'CONNECT',
      path: `${u.hostname}:443`,
      headers: proxyHeaders,
    })
    c.setTimeout(timeout, () => c.destroy(new Error('代理连接超时')))
    c.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy()
        return fail(new Error(`代理 CONNECT 失败：HTTP ${res.statusCode}`))
      }
      direct(socket)
    })
    c.on('error', fail)
    c.end()
  })
}

/* ---------------- 简易限流 ---------------- */
const hits = new Map()
setInterval(() => hits.clear(), 60_000).unref()
function limited(req, res) {
  if (!RATE_LIMIT) return false
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?'
  const n = hits.get(ip) || 0
  if (n >= RATE_LIMIT) {
    json(res, 429, { error: '请求过于频繁，请稍后再试' })
    return true
  }
  hits.set(ip, n + 1)
  return false
}

/* ---------------- 免费 TTS ---------------- */
async function handleFree(req, res, url) {
  const q = url.searchParams.get('q') || ''
  const tl = url.searchParams.get('tl') || 'zh-CN'
  if (!q) return json(res, 400, { error: 'missing q' })
  if (q.length > 220) return json(res, 400, { error: 'text too long' })

  const target = `${FREE_UPSTREAM}?ie=UTF-8&client=gtx&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(q)}`
  try {
    const up = await requestUpstream(target, {
      headers: { 'User-Agent': UA, Referer: 'https://translate.google.com/', Accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8' },
    })
    if (up.status !== 200) return json(res, 502, { error: `Google TTS 返回 HTTP ${up.status}` })
    const type = String(up.headers['content-type'] || '').toLowerCase()
    if (!type.includes('audio')) return json(res, 502, { error: `上游返回的不是音频（${type || '空响应'}）` })
    send(res, 200, up.body, {
      'Content-Type': type.split(';')[0],
      'Cache-Control': 'public, max-age=604800',
    })
  } catch (err) {
    json(res, 502, { error: String(err?.message || err) })
  }
}

/* ---------------- Cloud TTS ---------------- */
async function readJson(req, max = 65536) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > max) throw new Error('请求体过大')
    chunks.push(c)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

async function handleCloud(req, res) {
  let input
  try {
    input = await readJson(req)
  } catch (err) {
    return json(res, 400, { error: String(err?.message || err) })
  }
  const { key, text, voice, lang, rate } = input
  if (!key) return json(res, 400, { error: '缺少 API Key' })
  if (!text || typeof text !== 'string' || text.length > 3000) return json(res, 400, { error: '文本无效或过长' })

  const languageCode = voice ? voice.split('-').slice(0, 2).join('-') : lang || 'cmn-CN'
  const payload = Buffer.from(
    JSON.stringify({
      input: { text },
      voice: { languageCode, ...(voice ? { name: voice } : {}) },
      audioConfig: {
        audioEncoding: 'MP3',
        speakingRate: Math.min(4, Math.max(0.25, Number(rate) || 1)),
        pitch: 0,
        sampleRateHertz: 24000,
      },
    })
  )

  try {
    const up = await requestUpstream(`${CLOUD_UPSTREAM}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
      body: payload,
    })
    if (up.status !== 200) {
      let msg = `Google Cloud TTS 返回 HTTP ${up.status}`
      try {
        const j = JSON.parse(up.body.toString())
        if (j?.error?.message) msg = j.error.message
      } catch {
        /* ignore */
      }
      return json(res, 502, { error: msg })
    }
    const data = JSON.parse(up.body.toString())
    if (!data?.audioContent) return json(res, 502, { error: 'Google 未返回音频内容' })
    send(res, 200, Buffer.from(data.audioContent, 'base64'), {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'no-store',
    })
  } catch (err) {
    json(res, 502, { error: String(err?.message || err) })
  }
}

/* ---------------- 静态文件 ---------------- */
function serveStatic(pathname, res) {
  let rel
  try {
    rel = decodeURIComponent(pathname)
  } catch {
    return json(res, 400, { error: 'bad path' })
  }
  if (rel.includes('\0')) return json(res, 400, { error: 'bad path' })
  rel = rel.replace(/^\/+/, '')

  let file = path.resolve(DIST, rel || 'index.html')
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return json(res, 403, { error: 'forbidden' })
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  if (!fs.existsSync(file)) return json(res, 404, { error: '缺少 dist，请先执行 npm run build' })

  const name = path.basename(file)
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': /\.[0-9a-f]{8,}\./.test(name) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  fs.createReadStream(file).pipe(res)
}

/* ---------------- 路由 ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const p = url.pathname

  if (req.method === 'OPTIONS') return send(res, 204, '')

  if (p === '/health') {
    return json(res, 200, { ok: true, freeProxy: true, cloudProxy: true, viaProxy: !!PROXY })
  }

  if (p === '/tts-proxy' || p.endsWith('/tts-proxy')) {
    if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
    if (limited(req, res)) return
    return handleFree(req, res, url)
  }

  if (p === '/cloud-tts' || p.endsWith('/cloud-tts')) {
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
    if (limited(req, res)) return
    return handleCloud(req, res)
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' })
  return serveStatic(p, res)
})

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.warn('[warn] 未找到 dist/index.html，请先执行 npm run build')
}
server.listen(PORT, HOST, () => {
  console.log(`[听书怪] http://${HOST}:${PORT}`)
  console.log(`[TTS] 服务端转发已就绪${PROXY ? '（经 HTTPS_PROXY 出网）' : '（直连 Google）'}`)
  if (RATE_LIMIT) console.log(`[限流] ${RATE_LIMIT} 次/分钟/IP`)
})

process.on('SIGTERM', () => server.close(() => process.exit(0)))
process.on('SIGINT', () => server.close(() => process.exit(0)))
