import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Google 免费 TTS 接口不带 CORS 头，浏览器无法直接 fetch 成 Blob 做缓存。
// 开发环境用 vite 代理转发，生产环境可自行部署 server/proxy.mjs 并在设置里填代理地址。
const ttsProxy = {
  '/tts-proxy': {
    target: 'https://translate.googleapis.com',
    changeOrigin: true,
    secure: true,
    rewrite: (p) => p.replace(/^\/tts-proxy/, '/translate_tts'),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Referer: 'https://translate.google.com/',
    },
  },
}

export default defineConfig({
  plugins: [vue()],
  server: { port: 5178, host: '127.0.0.1', proxy: ttsProxy },
  preview: { port: 5178, proxy: ttsProxy },
})
