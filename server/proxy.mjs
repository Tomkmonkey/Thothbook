/**
 * 极简 CORS 代理：把 /tts-proxy 转发到 Google translate_tts
 *
 * 用法：
 *   npm run proxy          # 默认 http://127.0.0.1:8787
 *   然后在「听书设置 → 代理地址」填入 http://127.0.0.1:8787
 *
 * 部署到服务器时建议加一层限流，避免被滥用。
 */
import http from 'node:http'
import https from 'node:https'
import { URL } from 'node:url'

const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const UPSTREAM = 'https://translate.googleapis.com/translate_tts'

const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*'

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Access-Control-Allow-Origin': ALLOW_ORIGIN,
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Range',
    'Access-Control-Expose-Headers': 'Content-Length,Content-Type',
    ...headers,
  })
  res.end(body)
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    send(res, 204, '')
    return
  }

  const url = new URL(req.url, `http://${req.headers.host}`)
  if (!url.pathname.endsWith('/tts-proxy') && url.pathname !== '/tts-proxy') {
    send(res, 404, JSON.stringify({ error: 'not found, use /tts-proxy?tl=zh-CN&q=...' }), {
      'Content-Type': 'application/json; charset=utf-8',
    })
    return
  }

  const q = url.searchParams.get('q') || ''
  const tl = url.searchParams.get('tl') || 'zh-CN'
  if (!q) {
    send(res, 400, JSON.stringify({ error: 'missing q' }), {
      'Content-Type': 'application/json; charset=utf-8',
    })
    return
  }
  if (q.length > 220) {
    send(res, 400, JSON.stringify({ error: 'text too long' }), {
      'Content-Type': 'application/json; charset=utf-8',
    })
    return
  }

  const target = `${UPSTREAM}?ie=UTF-8&client=gtx&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(q)}`
  const upstream = https.get(
    target,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Referer: 'https://translate.google.com/',
        Accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8',
      },
    },
    (up) => {
      if (up.statusCode !== 200) {
        send(res, 502, JSON.stringify({ error: `upstream ${up.statusCode}` }), {
          'Content-Type': 'application/json; charset=utf-8',
        })
        up.resume()
        return
      }
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=604800',
        'Access-Control-Allow-Origin': ALLOW_ORIGIN,
      })
      up.pipe(res)
    }
  )

  upstream.on('error', (err) => {
    send(res, 502, JSON.stringify({ error: String(err.message || err) }), {
      'Content-Type': 'application/json; charset=utf-8',
    })
  })

  req.on('close', () => upstream.destroy())
})

server.listen(PORT, HOST, () => {
  console.log(`[tts-proxy] listening on http://${HOST}:${PORT}/tts-proxy`)
})
