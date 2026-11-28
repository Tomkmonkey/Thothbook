<script setup>
import { ref, computed } from 'vue'
import { store, importEpub, openBook, removeBook, toast } from '../store'
import Icon from './Icon.vue'

const inputRef = ref(null)
const dragging = ref(false)
const dragDepth = ref(0)
const pending = ref(null)
const deleting = ref(false)

const hasBooks = computed(() => store.books.length > 0)

const waveBars = [
  18, 34, 56, 30, 70, 44, 86, 58, 26, 48, 74, 40, 64, 24, 46, 80, 54, 34, 62, 42, 22, 52, 38, 28,
]

function pick() {
  inputRef.value?.click()
}

async function onFiles(files) {
  const list = Array.from(files || []).filter((f) => f && /\.epub$/i.test(f.name))
  if (!list.length) {
    if (files && files.length) toast('只支持 .epub 格式的文件', 'error')
    return
  }
  if (list.length === 1) {
    await importEpub(list[0], { open: true, autoplay: true })
    return
  }
  for (let i = 0; i < list.length; i++) {
    await importEpub(list[i], { open: i === list.length - 1, autoplay: true })
  }
}

function onPick(e) {
  const files = Array.from(e.target.files || [])
  e.target.value = ''
  onFiles(files)
}

function onDragEnter(e) {
  e.preventDefault()
  dragDepth.value++
  dragging.value = true
}
function onDragOver(e) {
  e.preventDefault()
}
function onDragLeave(e) {
  e.preventDefault()
  dragDepth.value = Math.max(0, dragDepth.value - 1)
  if (dragDepth.value === 0) dragging.value = false
}
function onDrop(e) {
  e.preventDefault()
  dragDepth.value = 0
  dragging.value = false
  onFiles(e.dataTransfer?.files)
}

/* ---------- 展示 ---------- */
const glyphCache = new Map()
function coverStyle(book) {
  let h = 0
  const s = (book.title || '') + (book.author || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360
  const hue = h
  return {
    background: `linear-gradient(155deg, hsl(${hue} 62% 96%) 0%, hsl(${(hue + 42) % 360} 55% 90%) 52%, hsl(${(hue + 80) % 360} 50% 88%) 100%)`,
  }
}

function initials(title) {
  const t = (title || '未命名').replace(/\s/g, '')
  if (glyphCache.has(t)) return glyphCache.get(t)
  const hasCJK = /[\u4e00-\u9fff]/.test(t)
  const out = hasCJK ? t.slice(0, 2) : t.slice(0, 2).toUpperCase()
  glyphCache.set(t, out)
  return out
}

function fmtDuration(sec) {
  if (!sec) return '未知时长'
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  if (h >= 1) return `${h} 小时 ${m} 分`
  return `${Math.max(1, m)} 分钟`
}

function fmtChars(n) {
  if (!n) return ''
  if (n > 10000) return `${(n / 10000).toFixed(1)} 万字`
  return `${n} 字`
}

function pct(book) {
  return Math.min(100, Math.max(0, book.progress || 0))
}

async function confirmDelete() {
  if (!pending.value) return
  deleting.value = true
  await removeBook(pending.value.id)
  deleting.value = false
  pending.value = null
}

async function startListen(book) {
  await openBook(book.id, { autoplay: true })
}
</script>

<template>
  <div class="shelf">
    <div class="shelf__inner">
      <header class="head">
        <div class="brand">
          <span class="brand__mark" aria-hidden="true">
            <i></i><i></i><i></i><i></i>
          </span>
          <div class="brand__text">
            <h1>听书怪</h1>
            <p>EPUB · Google TTS · 智能切片</p>
          </div>
        </div>
        <div class="head__actions">
          <button class="btn btn--icon-mobile" @click="store.settingsOpen = true">
            <Icon name="tune" :size="17" />
            <span class="btn__label">听书设置</span>
          </button>
          <button class="btn btn--primary" @click="pick">
            <Icon name="plus" :size="17" />
            导入 EPUB
          </button>
        </div>
      </header>

      <div class="hero" :class="{ 'hero--empty': !hasBooks }">
        <section
          class="drop"
          :class="{ 'is-drag': dragging, 'is-compact': hasBooks }"
          @click="pick"
          @dragenter="onDragEnter"
          @dragover="onDragOver"
          @dragleave="onDragLeave"
          @drop="onDrop"
        >
          <div v-if="!hasBooks" class="hero__wave" aria-hidden="true">
            <span v-for="(h, i) in waveBars" :key="i" :style="{ height: h + '%' }"></span>
          </div>
          <div class="drop__glass">
            <span class="drop__icon"><Icon name="upload" :size="22" /></span>
            <div class="drop__copy">
              <h2 v-if="hasBooks">继续导入 EPUB</h2>
              <h2 v-else>
                <span>把 EPUB 拖进来，</span><span class="h2-break">立刻开始听</span>
              </h2>
              <p v-if="!hasBooks">
                按语义断句、提前缓存，切到后台也不断章
              </p>
              <p v-else class="drop__tiny">支持批量拖拽，解析全程在本地完成</p>
            </div>
            <span class="drop__cta">{{ hasBooks ? '选择文件' : '选择 EPUB 文件' }}</span>
          </div>
      <input ref="inputRef" type="file" accept=".epub,application/epub+zip" multiple hidden @change="onPick" />
        </section>

        <ul v-if="!hasBooks" class="feats">
          <li>
            <span class="feats__icon"><Icon name="sparkle" :size="18" /></span>
            <div>
              <strong>智能切片</strong>
              <p>按标点语义断句，长句自动软切，呼吸感更自然</p>
            </div>
          </li>
          <li>
            <span class="feats__icon"><Icon name="bolt" :size="18" /></span>
            <div>
              <strong>提前缓存</strong>
              <p>边听边预生成后续段落，切片之间几乎无停顿</p>
            </div>
          </li>
          <li>
            <span class="feats__icon"><Icon name="book" :size="18" /></span>
            <div>
              <strong>断点续听</strong>
              <p>记住每一本书的句子位置，关掉网页也能接着听</p>
            </div>
          </li>
        </ul>
      </div>

      <div v-if="hasBooks" class="shelf-head">
        <h2>我的书架<span>{{ store.books.length }}</span></h2>
        <p>点封面即可从上次停下的句子继续</p>
      </div>

      <div v-if="hasBooks" class="grid">
        <article
          v-for="book in store.books"
          :key="book.id"
          class="card"
          tabindex="0"
          @click="startListen(book)"
          @keydown.enter="startListen(book)"
        >
          <div class="card__cover" :style="coverStyle(book)">
            <img v-if="book.cover" :src="book.cover" alt="" loading="lazy" />
            <span v-else class="card__glyph">{{ initials(book.title) }}</span>
            <span class="card__play">
              <Icon name="play" :size="17" />
            </span>
            <button class="card__del" title="移除" @click.stop="pending = book">
              <Icon name="trash" :size="14" />
            </button>
          </div>
          <div class="card__body">
            <h3>{{ book.title }}</h3>
            <p>{{ book.author || '未知作者' }}</p>
            <div class="card__meta">
              <span>{{ fmtDuration(book.duration) }}</span>
              <span v-if="book.chars">{{ fmtChars(book.chars) }}</span>
            </div>
            <div class="card__bar">
              <i :style="{ width: pct(book) + '%' }"></i>
            </div>
            <span class="card__pct">{{ Math.round(pct(book)) }}%</span>
          </div>
        </article>
      </div>

      <p class="foot">
        本地解析 · 音频缓存在浏览器 IndexedDB · 不上传你的书
      </p>
    </div>

    <Transition name="fade">
      <div v-if="pending" class="confirm" @click.self="pending = null">
        <div class="confirm__card glass glass--strong">
          <h3>移除《{{ pending.title }}》？</h3>
          <p>书签进度会一起删除，本地缓存的音频片段会在额度回收时清理。</p>
          <div class="confirm__actions">
            <button class="btn btn--ghost" @click="pending = null">再想想</button>
            <button class="btn btn--danger" :disabled="deleting" @click="confirmDelete">移除</button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.shelf {
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: rgba(17, 19, 24, 0.14) transparent;
}
.shelf::-webkit-scrollbar {
  width: 10px;
}
.shelf::-webkit-scrollbar-thumb {
  background: rgba(17, 19, 24, 0.12);
  border-radius: 99px;
  border: 3px solid transparent;
  background-clip: content-box;
}

.shelf__inner {
  max-width: 1120px;
  min-height: 100%;
  margin: 0 auto;
  padding: 8px clamp(18px, 4vw, 46px) 90px;
  display: flex;
  flex-direction: column;
}

.hero--empty {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 10px 0 30px;
}

.hero__wave {
  position: absolute;
  z-index: 3;
  right: clamp(24px, 5vw, 76px);
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: clamp(4px, 0.55vw, 7px);
  height: clamp(140px, 17vh, 176px);
  pointer-events: none;
  opacity: 0.6;
  -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 26%, #000 72%, transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0%, #000 26%, #000 72%, transparent 100%);
}

.hero__wave span {
  width: 3px;
  border-radius: 99px;
  background: linear-gradient(180deg, rgba(47, 99, 245, 0.34), rgba(47, 99, 245, 0.05));
}

/* ---------- 头部 ---------- */
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 0 12px;
  margin: 0 0 4px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 13px;
}

.brand__mark {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2.5px;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.96), rgba(240, 245, 255, 0.82));
  border: 1px solid rgba(255, 255, 255, 0.95);
  box-shadow: 0 10px 24px -14px rgba(15, 23, 42, 0.28), inset 0 1px 0 #fff;
}

.brand__mark i {
  width: 2.5px;
  border-radius: 99px;
  background: linear-gradient(180deg, #6f96ff, #2453e6);
  animation: bar 2.6s var(--ease) infinite;
}
.brand__mark i:nth-child(1) {
  height: 10px;
  animation-delay: 0s;
}
.brand__mark i:nth-child(2) {
  height: 19px;
  animation-delay: 0.18s;
}
.brand__mark i:nth-child(3) {
  height: 14px;
  animation-delay: 0.36s;
}
.brand__mark i:nth-child(4) {
  height: 7px;
  animation-delay: 0.54s;
}

@keyframes bar {
  0%,
  100% {
    transform: scaleY(0.55);
    opacity: 0.7;
  }
  50% {
    transform: scaleY(1);
    opacity: 1;
  }
}

.brand__text h1 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--ink);
}

.brand__text p {
  margin: 3px 0 0;
  font-size: 11px;
  letter-spacing: 0.09em;
  color: var(--ink-4);
  text-transform: uppercase;
}

.head__actions {
  display: flex;
  gap: 10px;
}

/* ---------- 拖拽区 ---------- */
.drop {
  margin-top: clamp(10px, 3vh, 28px);
  cursor: pointer;
  border-radius: var(--r-xl);
  transition: transform 0.4s var(--ease-out);
}

.drop__glass {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: clamp(26px, 4.4vw, 44px);
  border-radius: var(--r-xl);
  border: 1px dashed rgba(17, 19, 24, 0.14);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0.44));
  -webkit-backdrop-filter: var(--blur);
  backdrop-filter: var(--blur);
  box-shadow: var(--shadow-sm), var(--inset-hi);
  transition: border-color 0.3s var(--ease), box-shadow 0.4s var(--ease), background 0.3s var(--ease);
}

.drop:hover .drop__glass {
  border-color: rgba(47, 99, 245, 0.34);
  box-shadow: 0 24px 60px -30px rgba(47, 99, 245, 0.34), var(--inset-hi);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.92), rgba(248, 251, 255, 0.62));
}

/* 空书架时做成主视觉 */
.drop:not(.is-compact) {
  position: relative;
  margin-top: clamp(16px, 4vh, 38px);
}

.drop:not(.is-compact) .drop__glass {
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 16px;
  min-height: clamp(250px, 34vh, 330px);
  padding: clamp(28px, 4.4vw, 52px);
}

.drop:not(.is-compact) .drop__icon {
  width: 58px;
  height: 58px;
  border-radius: 18px;
}

.drop:not(.is-compact) .drop__copy h2 {
  font-family: var(--font-serif);
  font-size: clamp(23px, 2.6vw, 31px);
  font-weight: 600;
  letter-spacing: 0.02em;
  line-height: 1.45;
  max-width: 24ch;
}

/* 窄屏在逗号后断行，避免把「拖进来」拆开或留下孤字 */
.h2-break {
  display: inline;
}

@media (max-width: 520px) {
  .h2-break {
    display: block;
  }
}

.drop:not(.is-compact) .drop__copy p {
  font-size: 13px;
  margin-top: 10px;
  max-width: 46ch;
}

.drop:not(.is-compact) .drop__cta {
  margin-top: 6px;
  height: 42px;
  padding: 0 24px;
  font-size: 13px;
  color: #fff;
  background: linear-gradient(160deg, #4a7bff, #2453e6);
  border-color: transparent;
  box-shadow: 0 12px 28px -14px rgba(47, 99, 245, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.4);
}

.drop.is-drag {
  transform: scale(1.006);
}

.drop.is-drag .drop__glass {
  border-color: rgba(47, 99, 245, 0.6);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.96), rgba(238, 244, 255, 0.8));
  box-shadow: 0 30px 70px -30px rgba(47, 99, 245, 0.45), var(--inset-hi);
}

.drop.is-compact .drop__glass {
  padding: 18px 22px;
}

.drop__icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 16px;
  color: var(--accent);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.98), rgba(235, 242, 255, 0.86));
  border: 1px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 10px 26px -16px rgba(47, 99, 245, 0.55), inset 0 1px 0 #fff;
  flex: none;
}

.drop__copy {
  flex: 1;
  min-width: 0;
}
.drop__copy h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 550;
  letter-spacing: 0.01em;
  color: var(--ink);
}
.drop__copy p {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--ink-3);
  line-height: 1.6;
}
.drop__tiny {
  color: var(--ink-4);
}

.drop__cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 38px;
  padding: 0 18px;
  border-radius: var(--r-pill);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-2);
  background: #fff;
  border: 1px solid rgba(17, 19, 24, 0.08);
  box-shadow: var(--shadow-xs);
}

/* ---------- 特性 ---------- */
.feats {
  list-style: none;
  margin: clamp(24px, 4vh, 40px) 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}

.feats li {
  display: flex;
  gap: 12px;
  padding: 18px 18px 17px;
  border-radius: var(--r-lg);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.4));
  border: 1px solid rgba(255, 255, 255, 0.85);
  box-shadow: var(--shadow-xs), var(--inset-hi);
}

.feats__icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  color: var(--accent);
  background: rgba(47, 99, 245, 0.07);
  flex: none;
}

.feats strong {
  display: block;
  font-size: 13px;
  font-weight: 550;
  color: var(--ink);
  margin-bottom: 4px;
}

.feats p {
  margin: 0;
  font-size: 11.6px;
  line-height: 1.65;
  color: var(--ink-4);
}

/* ---------- 书架 ---------- */
.shelf-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin: 38px 0 18px;
}

.shelf-head h2 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.05em;
  display: flex;
  align-items: center;
  gap: 8px;
}

.shelf-head h2 span {
  font-family: var(--font-num);
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-4);
  padding: 2px 7px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.05);
  letter-spacing: 0;
}

.shelf-head p {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-4);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(192px, 1fr));
  gap: 32px 24px;
}

.card {
  position: relative;
  cursor: pointer;
  outline: none;
  border-radius: 20px;
}

.card__cover {
  position: relative;
  aspect-ratio: 3 / 4.1;
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 20px 40px -26px rgba(15, 23, 42, 0.34), 0 2px 6px rgba(15, 23, 42, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  transition: transform 0.42s var(--ease-out), box-shadow 0.42s var(--ease);
  display: grid;
  place-items: center;
}

.card__cover::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.4), inset -26px 0 42px -34px rgba(15, 23, 42, 0.16),
    inset 8px 0 18px -16px rgba(15, 23, 42, 0.1);
}

.card:hover .card__cover,
.card:focus-visible .card__cover {
  transform: translateY(-6px) rotate(-0.35deg);
  box-shadow: 0 34px 60px -28px rgba(15, 23, 42, 0.42), 0 3px 10px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.7);
}

.card__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.card__glyph {
  font-family: var(--font-serif);
  font-size: 34px;
  font-weight: 600;
  color: rgba(17, 19, 24, 0.42);
  letter-spacing: 0.14em;
  text-indent: 0.14em;
  user-select: none;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.8);
}

.card__play {
  position: absolute;
  right: 12px;
  bottom: 12px;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(160deg, #4d7cff, #2453e6);
  box-shadow: 0 10px 24px -10px rgba(36, 83, 230, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.35);
  opacity: 0;
  transform: translateY(6px) scale(0.9);
  transition: all 0.32s var(--ease-out);
}

.card:hover .card__play {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.card__del {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.9);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  opacity: 0;
  transition: all 0.26s var(--ease);
}

.card:hover .card__del {
  opacity: 1;
}
.card__del:hover {
  color: #d64545;
  background: #fff;
}

.card__body {
  padding: 12px 4px 0;
}

.card__body h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 550;
  line-height: 1.45;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card__body p {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--ink-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card__meta {
  display: flex;
  gap: 8px;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--ink-4);
  font-variant-numeric: tabular-nums;
}
.card__meta span + span::before {
  content: '·';
  margin-right: 8px;
  color: var(--ink-5);
}

.card__bar {
  position: relative;
  height: 2.5px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.07);
  margin-top: 10px;
  overflow: hidden;
}
.card__bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #8aa8ff, #2453e6);
  transition: width 0.6s var(--ease);
}

.card__pct {
  display: inline-block;
  margin-top: 6px;
  font-size: 10px;
  color: var(--ink-4);
  font-variant-numeric: tabular-nums;
}

.foot {
  margin: 56px 0 0;
  text-align: center;
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: var(--ink-5);
}

/* ---------- 确认弹窗 ---------- */
.confirm {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(255, 255, 255, 0.5);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}

.confirm__card {
  width: min(400px, 100%);
  padding: 26px;
  border-radius: 26px;
  border: 1px solid rgba(255, 255, 255, 0.95);
}

.confirm__card h3 {
  margin: 0 0 8px;
  font-size: 15.5px;
  font-weight: 550;
  color: var(--ink);
}

.confirm__card p {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-3);
}

.confirm__actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 22px;
}

.btn--danger {
  color: #fff;
  background: linear-gradient(160deg, #ee6b64, #d64545);
  border-color: transparent;
  box-shadow: 0 10px 24px -14px rgba(214, 69, 69, 0.7);
}
.btn--danger:hover {
  color: #fff;
  background: linear-gradient(160deg, #f27a73, #cf3d3d);
}

/* ---------- 响应式 ---------- */
@media (max-width: 720px) {
  .head {
    margin: 0 0 2px;
    padding: 12px 0 10px;
  }
  .brand__text p {
    display: none;
  }
  .brand__mark {
    width: 38px;
    height: 38px;
  }
  .btn__label {
    display: none;
  }
  .btn--icon-mobile {
    width: 40px;
    padding: 0;
    flex: none;
  }
  .feats {
    grid-template-columns: 1fr;
  }
  .hero__wave {
    display: none;
  }
  .drop__glass {
    flex-wrap: wrap;
    gap: 14px;
    padding: 20px;
  }
  .drop__copy h2 {
    font-size: 15px;
  }
  .drop__cta {
    width: 100%;
    justify-content: center;
  }
  .drop:not(.is-compact) .drop__cta {
    width: auto;
  }
  .drop.is-compact .drop__cta {
    height: 36px;
    color: var(--accent-ink);
    background: rgba(47, 99, 245, 0.06);
    border-color: rgba(47, 99, 245, 0.14);
    box-shadow: none;
  }
  .grid {
    grid-template-columns: repeat(auto-fill, minmax(146px, 1fr));
    gap: 22px 16px;
  }
  .shelf-head p {
    display: none;
  }
}
</style>
