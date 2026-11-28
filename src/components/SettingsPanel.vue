<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { store, patchSettings, toast } from '../store'
import { FREE_LANGS, CLOUD_VOICES, cacheStats, clearCache } from '../lib/tts'
import Icon from './Icon.vue'

const TABS = [
  { key: 'engine', label: '语音引擎' },
  { key: 'play', label: '播放体验' },
  { key: 'cache', label: '音频缓存' },
]

const cache = ref({ count: 0, bytes: 0 })
const clearing = ref(false)
const isDev = import.meta.env.DEV

const activeTab = computed(() => store.settingsTab || 'engine')
const s = computed(() => store.settings)

const usageMB = computed(() => cache.value.bytes / 1048576)
const limitMB = computed(() => Number(s.value.cacheLimitMB) || 150)
const usagePct = computed(() => Math.min(100, (usageMB.value / limitMB.value) * 100))

const ratePct = computed(() => ((s.value.rate - 0.7) / (1.8 - 0.7)) * 100)
const lookPct = computed(() => (s.value.lookahead / 12) * 100)
const fontPct = computed(() => ((s.value.fontSize - 16) / (26 - 16)) * 100)
const limitPct = computed(() => ((limitMB.value - 50) / (500 - 50)) * 100)

const proxyReady = computed(() => !!s.value.proxy || isDev)

function set(patch) {
  patchSettings(patch)
}

function setTab(k) {
  store.settingsTab = k
}

async function loadStats() {
  try {
    cache.value = await cacheStats()
  } catch {
    cache.value = { count: 0, bytes: 0 }
  }
}

async function doClear() {
  if (clearing.value) return
  clearing.value = true
  try {
    await clearCache()
    await loadStats()
    toast('缓存已清空', 'success')
  } finally {
    clearing.value = false
  }
}

function close() {
  store.settingsOpen = false
}

function onKey(e) {
  if (e.key === 'Escape') close()
}

watch(activeTab, (t) => {
  if (t === 'cache') loadStats()
})

onMounted(() => {
  loadStats()
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="settings" @click.self="close">
    <section class="panel glass glass--strong">
      <header class="panel__head">
        <div>
          <p class="panel__kicker">PREFERENCES</p>
          <h2>听书设置</h2>
        </div>
        <button class="icon-btn" @click="close">
          <Icon name="close" :size="17" />
        </button>
      </header>

      <nav class="tabs">
        <button
          v-for="t in TABS"
          :key="t.key"
          class="tabs__item"
          :class="{ 'is-on': activeTab === t.key }"
          @click="setTab(t.key)"
        >
          {{ t.label }}
        </button>
      </nav>

      <div class="panel__body scroll-thin">
        <!-- 引擎 -->
        <div v-if="activeTab === 'engine'" class="sec">
          <div class="engines">
            <button class="engine" :class="{ 'is-on': s.engine === 'free' }" @click="set({ engine: 'free' })">
              <span class="engine__radio"><i></i></span>
              <span class="engine__body">
                <strong>Google 免费接口</strong>
                <em>无需 Key · 音色固定 · 适合快速开听</em>
              </span>
              <span class="engine__tag">免密钥</span>
            </button>
            <button class="engine" :class="{ 'is-on': s.engine === 'cloud' }" @click="set({ engine: 'cloud' })">
              <span class="engine__radio"><i></i></span>
              <span class="engine__body">
                <strong>Google Cloud TTS</strong>
                <em>Neural2 / Wavenet 音色 · 更自然 · 需 API Key</em>
              </span>
              <span class="engine__tag">高保真</span>
            </button>
          </div>

          <template v-if="s.engine === 'free'">
            <div class="field">
              <label>朗读语言</label>
              <div class="select">
                <select :value="s.lang" @change="set({ lang: $event.target.value })">
                  <option v-for="l in FREE_LANGS" :key="l.code" :value="l.code">{{ l.label }}</option>
                </select>
                <Icon name="chevron" :size="15" />
              </div>
              <p class="hint">导入 EPUB 时会自动识别语言；中文推荐「普通话」。</p>
            </div>

            <div class="field">
              <label>代理地址（可选）</label>
              <input
                class="input"
                type="text"
                :value="s.proxy"
                placeholder="https://your-domain.com（指向 /tts-proxy）"
                @input="set({ proxy: $event.target.value })"
              />
              <p class="hint">
                免费接口不带 CORS 头，浏览器无法把音频存进缓存，需要同源代理。
                <template v-if="isDev">开发 / 预览环境已内置 <code>/tts-proxy</code>，可直接预缓存。</template>
                <template v-else>部署 <code>server/proxy.mjs</code> 或任意反向代理后填入地址，即可边听边缓存。</template>
              </p>
            </div>

            <div class="notice" :class="{ 'is-warn': !proxyReady }">
              <span class="notice__dot"></span>
              <p v-if="proxyReady">缓存已就绪：当前段落之后的音频会在后台提前生成。</p>
              <p v-else>
                免费接口必须经<b>同源代理</b>才能播放（浏览器会拦截跨域音频）。运行
                <code>npm run proxy</code> 后把地址填到上方，或改用 Cloud TTS。
              </p>
            </div>
          </template>

          <template v-else>
            <div class="field">
              <label>API Key</label>
              <input
                class="input"
                type="password"
                :value="s.apiKey"
                placeholder="AIza..."
                autocomplete="off"
                spellcheck="false"
                @input="set({ apiKey: $event.target.value.trim() })"
              />
              <p class="hint">
                在 Google Cloud Console 启用 <b>Cloud Text-to-Speech API</b> 后创建密钥。密钥仅保存在本机浏览器。
              </p>
            </div>

            <div class="field">
              <label>音色</label>
              <div class="select">
                <select :value="s.voice" @change="set({ voice: $event.target.value })">
                  <option v-for="v in CLOUD_VOICES" :key="v.id" :value="v.id">{{ v.label }}</option>
                </select>
                <Icon name="chevron" :size="15" />
              </div>
            </div>

            <div class="notice" :class="{ 'is-warn': !s.apiKey }">
              <span class="notice__dot"></span>
              <p v-if="s.apiKey">Cloud 模式语速在合成时生效，切换语速后会自动重新生成音频。</p>
              <p v-else>还没有填 Key：点播放后会提示配置。</p>
            </div>
          </template>
        </div>

        <!-- 播放 -->
        <div v-else-if="activeTab === 'play'" class="sec">
          <div class="field">
            <div class="field__row">
              <label>朗读语速</label>
              <b>{{ s.rate.toFixed(2) }}×</b>
            </div>
            <input
              type="range"
              min="0.7"
              max="1.8"
              step="0.05"
              :value="s.rate"
              :style="{ '--p': ratePct + '%' }"
              @input="set({ rate: Number($event.target.value) })"
            />
            <p class="hint">免费接口通过变速播放实现，音高不变。</p>
          </div>

          <div class="field">
            <div class="field__row">
              <label>提前缓存段数</label>
              <b>{{ s.lookahead }} 段</b>
            </div>
            <input
              type="range"
              min="0"
              max="12"
              step="1"
              :value="s.lookahead"
              :style="{ '--p': lookPct + '%' }"
              @input="set({ lookahead: Number($event.target.value) })"
            />
            <p class="hint">每段约 8–12 秒音频。数值越大越流畅，也越早占用网络与缓存空间。</p>
          </div>

          <div class="field">
            <div class="field__row">
              <label>正文字号</label>
              <b>{{ s.fontSize }} px</b>
            </div>
            <input
              type="range"
              min="16"
              max="26"
              step="0.5"
              :value="s.fontSize"
              :style="{ '--p': fontPct + '%' }"
              @input="set({ fontSize: Number($event.target.value) })"
            />
          </div>

          <div class="row">
            <div class="row__text">
              <strong>朗读时自动跟随</strong>
              <em>滚动到当前句子所在位置；手动滚动后暂停 2.5 秒再跟随</em>
            </div>
            <button
              class="switch"
              :class="{ 'is-on': s.autoScroll }"
              role="switch"
              :aria-checked="s.autoScroll"
              @click="set({ autoScroll: !s.autoScroll })"
            >
              <i></i>
            </button>
          </div>

          <div class="row">
            <div class="row__text">
              <strong>自动识别朗读语言</strong>
              <em>导入时根据正文判断中文 / 英文 / 日文</em>
            </div>
            <button
              class="switch"
              :class="{ 'is-on': s.autoLang }"
              role="switch"
              :aria-checked="s.autoLang"
              @click="set({ autoLang: !s.autoLang })"
            >
              <i></i>
            </button>
          </div>

          <div class="keys">
            <span><kbd>空格</kbd> 播放 / 暂停</span>
            <span><kbd>←</kbd> 上一句</span>
            <span><kbd>→</kbd> 下一句</span>
            <span><kbd>Esc</kbd> 关闭面板</span>
          </div>
        </div>

        <!-- 缓存 -->
        <div v-else class="sec">
          <div class="usage">
            <div class="usage__nums">
              <div>
                <b>{{ usageMB.toFixed(1) }}</b>
                <em>MB 已用</em>
              </div>
              <div>
                <b>{{ cache.count }}</b>
                <em>段音频</em>
              </div>
              <div>
                <b>{{ limitMB }}</b>
                <em>MB 上限</em>
              </div>
            </div>
            <div class="usage__bar"><i :style="{ width: Math.max(usagePct, usageMB > 0 ? 1.5 : 0) + '%' }"></i></div>
            <p class="hint">
              音频按句子缓存，重复朗读同一句不会再请求网络。超过上限时自动淘汰最久未使用的片段。
            </p>
          </div>

          <div class="field">
            <div class="field__row">
              <label>缓存上限</label>
              <b>{{ limitMB }} MB</b>
            </div>
            <input
              type="range"
              min="50"
              max="500"
              step="25"
              :value="limitMB"
              :style="{ '--p': limitPct + '%' }"
              @input="set({ cacheLimitMB: Number($event.target.value) })"
            />
          </div>

          <div class="row">
            <div class="row__text">
              <strong>清空音频缓存</strong>
              <em>只删除已生成的音频，书籍与阅读进度保留</em>
            </div>
            <button class="btn" :disabled="clearing" @click="doClear">
              <Icon name="trash" :size="15" />
              {{ clearing ? '清理中' : '清空' }}
            </button>
          </div>

          <div class="notice">
            <span class="notice__dot"></span>
            <p>缓存保存在浏览器 IndexedDB。清理浏览器数据或使用隐私模式会一并丢失。</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings {
  position: fixed;
  inset: 0;
  z-index: 75;
  display: grid;
  place-items: center;
  padding: 22px;
  background: rgba(255, 255, 255, 0.46);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  backdrop-filter: blur(16px) saturate(160%);
}

.panel {
  width: min(620px, 100%);
  max-height: min(86vh, 760px);
  display: flex;
  flex-direction: column;
  border-radius: 28px;
  border: 1px solid rgba(255, 255, 255, 0.96);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  animation: pop 0.42s var(--ease-out);
}

@keyframes pop {
  from {
    opacity: 0;
    transform: translateY(14px) scale(0.985);
  }
}

.panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 22px 22px 14px;
}
.panel__kicker {
  margin: 0 0 4px;
  font-size: 9px;
  letter-spacing: 0.22em;
  color: var(--ink-4);
}
.panel__head h2 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.tabs {
  display: flex;
  gap: 4px;
  margin: 0 22px;
  padding: 4px;
  border-radius: 14px;
  background: rgba(17, 19, 24, 0.04);
}
.tabs__item {
  flex: 1;
  height: 32px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--ink-3);
  transition: all 0.24s var(--ease);
}
.tabs__item:hover {
  color: var(--ink);
}
.tabs__item.is-on {
  background: #fff;
  color: var(--ink);
  font-weight: 550;
  box-shadow: var(--shadow-xs), inset 0 1px 0 #fff;
}

.panel__body {
  padding: 20px 22px 24px;
  overflow-y: auto;
}

.sec {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

/* 引擎卡片 */
.engines {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.engine {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 16px;
  text-align: left;
  background: rgba(255, 255, 255, 0.55);
  border: 1px solid rgba(17, 19, 24, 0.07);
  transition: all 0.24s var(--ease);
}
.engine:hover {
  background: rgba(255, 255, 255, 0.9);
  border-color: rgba(17, 19, 24, 0.12);
}
.engine.is-on {
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.98), rgba(240, 245, 255, 0.86));
  border-color: rgba(47, 99, 245, 0.32);
  box-shadow: 0 12px 30px -20px rgba(47, 99, 245, 0.55);
}

.engine__radio {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1.5px solid rgba(17, 19, 24, 0.2);
  display: grid;
  place-items: center;
  flex: none;
  transition: border-color 0.2s;
}
.engine.is-on .engine__radio {
  border-color: var(--accent);
}
.engine__radio i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  opacity: 0;
  transform: scale(0.4);
  transition: all 0.22s var(--ease-out);
}
.engine.is-on .engine__radio i {
  opacity: 1;
  transform: scale(1);
}

.engine__body {
  flex: 1;
  min-width: 0;
}
.engine__body strong {
  display: block;
  font-size: 13px;
  font-weight: 550;
  color: var(--ink);
  margin-bottom: 3px;
}
.engine__body em {
  font-style: normal;
  font-size: 11px;
  color: var(--ink-4);
  line-height: 1.5;
  display: block;
}
.engine__tag {
  font-size: 9.5px;
  letter-spacing: 0.06em;
  color: var(--ink-3);
  padding: 3px 8px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.05);
  flex: none;
}
.engine.is-on .engine__tag {
  color: var(--accent-ink);
  background: rgba(47, 99, 245, 0.09);
}

/* 表单 */
.field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.field label {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-2);
}

.field__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}
.field__row b {
  font-family: var(--font-num);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-3);
}

.input,
.select select {
  width: 100%;
  height: 42px;
  padding: 0 14px;
  border-radius: 12px;
  font-size: 12.5px;
  color: var(--ink);
  background: rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(17, 19, 24, 0.09);
  outline: none;
  transition: border-color 0.2s, box-shadow 0.2s, background 0.2s;
}
.input:focus,
.select select:focus {
  background: #fff;
  border-color: rgba(47, 99, 245, 0.45);
  box-shadow: 0 0 0 4px rgba(47, 99, 245, 0.08);
}

.select {
  position: relative;
}
.select select {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 38px;
  cursor: pointer;
}
.select svg {
  position: absolute;
  right: 13px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-4);
  pointer-events: none;
}

.hint {
  margin: 0;
  font-size: 11.3px;
  line-height: 1.72;
  color: var(--ink-4);
}
.hint code {
  font-family: var(--font-num);
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(17, 19, 24, 0.05);
}
.hint b {
  font-weight: 550;
  color: var(--ink-3);
}

/* 提示条 */
.notice {
  display: flex;
  gap: 9px;
  padding: 11px 14px;
  border-radius: 12px;
  background: rgba(39, 160, 106, 0.06);
  border: 1px solid rgba(39, 160, 106, 0.14);
}
.notice__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #27a06a;
  margin-top: 6px;
  flex: none;
}
.notice.is-warn {
  background: rgba(214, 150, 40, 0.07);
  border-color: rgba(214, 150, 40, 0.18);
}
.notice.is-warn .notice__dot {
  background: #d6962a;
}
.notice p {
  margin: 0;
  font-size: 10.8px;
  line-height: 1.65;
  color: var(--ink-3);
}
.notice b {
  font-weight: 550;
  color: var(--ink-2);
}

/* range */
input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 22px;
  background: transparent;
  cursor: pointer;
}
input[type='range']::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 99px;
  background: linear-gradient(90deg, #2453e6 0%, #6d95ff var(--p), rgba(17, 19, 24, 0.09) var(--p));
}
input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 16px;
  height: 16px;
  margin-top: -6px;
  border-radius: 50%;
  background: #fff;
  border: 1px solid rgba(17, 19, 24, 0.14);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.18);
  transition: transform 0.15s var(--ease);
}
input[type='range']:active::-webkit-slider-thumb {
  transform: scale(1.12);
}
input[type='range']::-moz-range-track {
  height: 4px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.09);
}
input[type='range']::-moz-range-progress {
  height: 4px;
  border-radius: 99px;
  background: linear-gradient(90deg, #2453e6, #6d95ff);
}
input[type='range']::-moz-range-thumb {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #fff;
  border: 1px solid rgba(17, 19, 24, 0.14);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.18);
}

/* 行 */
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 15px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.55);
  border: 1px solid rgba(17, 19, 24, 0.06);
}
.row__text strong {
  display: block;
  font-size: 12.5px;
  font-weight: 550;
  color: var(--ink);
  margin-bottom: 3px;
}
.row__text em {
  font-style: normal;
  font-size: 10.8px;
  color: var(--ink-4);
  line-height: 1.6;
}

.switch {
  width: 40px;
  height: 23px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.12);
  padding: 2px;
  flex: none;
  transition: background 0.26s var(--ease);
}
.switch i {
  display: block;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.2);
  transition: transform 0.28s var(--ease-out);
}
.switch.is-on {
  background: linear-gradient(90deg, #4f7bff, #2453e6);
}
.switch.is-on i {
  transform: translateX(17px);
}

/* 使用量 */
.usage {
  padding: 16px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.55);
  border: 1px solid rgba(17, 19, 24, 0.06);
}
.usage__nums {
  display: flex;
  gap: 26px;
  margin-bottom: 12px;
}
.usage__nums b {
  font-family: var(--font-num);
  font-size: 17px;
  font-weight: 500;
  color: var(--ink);
  letter-spacing: -0.01em;
}
.usage__nums em {
  display: block;
  font-style: normal;
  font-size: 10px;
  color: var(--ink-4);
  margin-top: 3px;
  letter-spacing: 0.04em;
}
.usage__bar {
  height: 4px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.07);
  overflow: hidden;
  margin-bottom: 12px;
}
.usage__bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #7fd1a8, #27a06a);
  transition: width 0.5s var(--ease);
}

.keys {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  font-size: 10.5px;
  color: var(--ink-4);
}
kbd {
  font-family: var(--font-num);
  font-size: 10px;
  padding: 2px 6px;
  margin-right: 4px;
  border-radius: 5px;
  background: #fff;
  border: 1px solid rgba(17, 19, 24, 0.1);
  box-shadow: 0 1px 0 rgba(17, 19, 24, 0.06);
  color: var(--ink-3);
}

@media (max-width: 560px) {
  .settings {
    padding: 12px;
  }
  .panel {
    max-height: 92vh;
    border-radius: 22px;
  }
  .panel__body {
    padding: 16px;
  }
  .tabs {
    margin: 0 16px;
  }
  .usage__nums {
    gap: 16px;
  }
}
</style>
