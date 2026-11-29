import { createApp } from 'vue'
import App from './App.vue'
import './styles/base.css'

createApp(App).mount('#app')

/**
 * 音频缓存依赖 Service Worker：只有它接管页面后，<audio src="/__tts/..."> 才能
 * 直接命中 Cache Storage，而不必再走 blob URL。
 * 注册失败（无 HTTPS / 不支持）会自动退回 blob 播放，功能不受影响。
 */
if ('serviceWorker' in navigator) {
  const register = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.warn('[sw] 注册失败，音频将退回 blob 播放', err)
    })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register)
}
