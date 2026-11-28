<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { store, closeBook } from '../store'
import {
  player,
  loadBook,
  unloadBook,
  currentChapterIndex,
  jumpToSegment,
  seekChapter,
  toggle,
  next,
  prev,
  flushProgress,
} from '../lib/player'
import Icon from './Icon.vue'
import PlayerBar from './PlayerBar.vue'
import TocPanel from './TocPanel.vue'

const scrollEl = ref(null)
const book = computed(() => store.book)
const ci = computed(() => currentChapterIndex.value)
const chapter = computed(() => player.chapters[ci.value] || null)
const total = computed(() => player.chapters.length)
const fontSize = computed(() => store.settings.fontSize || 19.5)

let lastUserScroll = 0
let programmaticUntil = 0

function onScroll() {
  if (Date.now() < programmaticUntil) return
  lastUserScroll = Date.now()
}

function activeEl() {
  return scrollEl.value?.querySelector('.seg.is-active') || null
}

function scrollToActive(behavior = 'smooth', force = false) {
  const el = activeEl()
  if (!el) return
  const rect = el.getBoundingClientRect()
  const vh = window.innerHeight
  const inBand = rect.top > vh * 0.2 && rect.bottom < vh * 0.66
  if (inBand && !force) return
  programmaticUntil = Date.now() + 900
  el.scrollIntoView({ block: 'center', behavior })
}

watch(
  () => player.cursor,
  async () => {
    if (!store.settings.autoScroll) return
    await nextTick()
    if (Date.now() - lastUserScroll < 2600) return
    scrollToActive()
  }
)

watch(ci, async () => {
  await nextTick()
  if (!scrollEl.value) return
  if (player.playing) {
    if (store.settings.autoScroll) {
      programmaticUntil = Date.now() + 700
      scrollEl.value.scrollTo({ top: 0 })
      await nextTick()
      scrollToActive('smooth', true)
    }
  }
})

function isActive(bi, si) {
  const seg = chapter.value?.blocks?.[bi]?.segments?.[si]
  return seg && seg.pidx === player.cursor
}

function isPast(bi, si) {
  const seg = chapter.value?.blocks?.[bi]?.segments?.[si]
  return seg && seg.pidx < player.cursor
}

function onSegment(bi, si) {
  const sel = window.getSelection?.()
  if (sel && String(sel).trim().length > 1) return
  jumpToSegment(bi, si)
}

function onKeydown(e) {
  const tag = (e.target?.tagName || '').toLowerCase()
  if (['input', 'textarea', 'select', 'button'].includes(tag)) return
  if (e.code === 'Space') {
    e.preventDefault()
    toggle()
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    next()
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    prev()
  } else if (e.key === 'Escape') {
    store.tocOpen = false
  }
}

function backToShelf() {
  flushProgress()
  closeBook()
}

function chapterProgress() {
  const ch = chapter.value
  if (!ch || !ch.segments) return 0
  const blocks = ch.blocks
  let done = 0
  outer: for (const b of blocks) {
    for (const s of b.segments) {
      if (s.pidx > player.cursor) break outer
      done++
    }
  }
  return Math.round((done / Math.max(1, ch.segments)) * 100)
}

onMounted(async () => {
  const b = book.value
  if (!b) return
  const autoplay = !!b._autoplay
  loadBook(b, { autoplay })
  if (b._autoplay) delete b._autoplay
  await nextTick()
  if (!autoplay) {
    programmaticUntil = Date.now() + 900
    scrollToActive('auto', true)
  }
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  flushProgress()
  unloadBook()
})
</script>

<template>
  <div class="reader" :style="{ '--reader-size': fontSize + 'px' }">
    <header class="bar">
      <button class="icon-btn" title="返回书架" @click="backToShelf">
        <Icon name="back" :size="19" />
      </button>
      <div class="bar__meta">
        <span class="bar__chapter">{{ chapter?.title || book.title }}</span>
        <span class="bar__sub">{{ book.title }} · {{ ci + 1 }} / {{ total }}</span>
      </div>
      <div class="bar__actions">
        <button class="chip" @click="store.tocOpen = !store.tocOpen">
          <Icon name="list" :size="15" />
          目录
        </button>
        <button class="icon-btn" title="听书设置" @click="store.settingsOpen = true">
          <Icon name="tune" :size="18" />
        </button>
      </div>
      <div class="bar__progress"><i :style="{ width: chapterProgress() + '%' }"></i></div>
    </header>

    <main ref="scrollEl" class="paper scroll-thin" @scroll.passive="onScroll">
      <article v-if="chapter" class="page">
        <div class="page__head">
          <span class="page__kicker">
            <b>第 {{ ci + 1 }} 章</b>
            <i></i>
            <em>{{ chapter.segments }} 段 · 约 {{ Math.max(1, Math.round(chapter.chars / 4.4 / 60)) }} 分钟</em>
          </span>
          <h1 class="page__title">{{ chapter.title }}</h1>
        </div>

        <component
          v-for="(b, bi) in chapter.blocks"
          :is="b.type === 'h' ? 'h2' : 'p'"
          :key="bi"
          :class="b.type === 'h' ? 'blk-h' : 'blk'"
        >
          <span
            v-for="(s, si) in b.segments"
            :key="si"
            class="seg"
            :class="{ 'is-active': isActive(bi, si), 'is-past': isPast(bi, si) }"
            @click="onSegment(bi, si)"
            >{{ s.text }}</span
          >
        </component>

        <div class="page__end">
          <span></span>
          <em>本章完</em>
          <span></span>
        </div>

        <div class="page__next">
          <button v-if="ci < total - 1" class="btn" @click="seekChapter(ci + 1)">
            下一章：{{ player.chapters[ci + 1]?.title?.slice(0, 16) }}
            <Icon name="next" :size="14" />
          </button>
          <p v-else>已是最后一章</p>
        </div>
      </article>
    </main>

    <div class="veil" aria-hidden="true"></div>
    <PlayerBar />
    <TocPanel />
  </div>
</template>

<style scoped>
.reader {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
}

/* ---------- 顶栏 ---------- */
.bar {
  position: relative;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 10px;
  width: calc(100% - clamp(22px, 5vw, 52px));
  max-width: 848px;
  margin: 14px auto 0;
  padding: 9px 12px 9px 10px;
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0.66));
  -webkit-backdrop-filter: var(--blur);
  backdrop-filter: var(--blur);
  border: 1px solid rgba(255, 255, 255, 0.92);
  box-shadow: var(--shadow-sm), var(--inset-hi);
}

.bar__meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: center;
}

.bar__chapter {
  font-size: 13px;
  font-weight: 550;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bar__sub {
  font-size: 10.5px;
  color: var(--ink-4);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bar__actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.bar__progress {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 3px;
  height: 1.5px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.05);
  overflow: hidden;
}
.bar__progress i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #a8beff, #2453e6);
  transition: width 0.6s var(--ease);
}

/* ---------- 正文 ---------- */
.paper {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  scroll-behavior: auto;
  padding: 0 0 240px;
}

.page {
  max-width: 706px;
  margin: 0 auto;
  padding: clamp(40px, 7vh, 76px) clamp(22px, 5vw, 40px) 40px;
}

.page__head {
  margin-bottom: clamp(28px, 4vh, 44px);
}

.page__kicker {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 10.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ink-4);
}

.page__kicker b {
  font-weight: 550;
  color: var(--ink-3);
}

.page__kicker i {
  width: 22px;
  height: 1px;
  background: rgba(17, 19, 24, 0.16);
}

.page__kicker em {
  font-style: normal;
  letter-spacing: 0.02em;
  text-transform: none;
  color: var(--ink-4);
}

.page__title {
  margin: 14px 0 0;
  font-family: var(--font-serif);
  font-size: clamp(24px, 3vw, 31px);
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.01em;
  color: var(--ink);
}

.blk {
  margin: 0 0 1.15em;
  font-family: var(--font-serif);
  font-size: var(--reader-size);
  line-height: 2.06;
  letter-spacing: 0.012em;
  color: #22252c;
  text-align: justify;
  text-justify: inter-ideograph;
  -webkit-hyphens: auto;
  hyphens: auto;
}

.blk-h {
  margin: 2.2em 0 1em;
  font-family: var(--font-serif);
  font-size: calc(var(--reader-size) * 1.06);
  font-weight: 600;
  line-height: 1.8;
  color: var(--ink);
}

.seg {
  cursor: pointer;
  border-radius: 5px;
  padding: 0.14em 0;
  transition: background 0.42s var(--ease), box-shadow 0.42s var(--ease), color 0.3s var(--ease);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.seg:hover {
  background: rgba(47, 99, 245, 0.055);
}

.seg.is-past {
  color: #2a2d34;
}

.seg.is-active {
  color: #0a1020;
  background: linear-gradient(
    180deg,
    rgba(47, 99, 245, 0) 2%,
    rgba(47, 99, 245, 0.1) 6%,
    rgba(47, 99, 245, 0.1) 94%,
    rgba(47, 99, 245, 0) 98%
  );
  border-radius: 4px;
}

.page__end {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin: 56px 0 0;
  color: var(--ink-5);
}
.page__end span {
  width: 44px;
  height: 1px;
  background: rgba(17, 19, 24, 0.1);
}
.page__end em {
  font-family: var(--font-serif);
  font-style: normal;
  font-size: 11px;
  letter-spacing: 0.24em;
}

.page__next {
  margin-top: 34px;
  text-align: center;
}
.page__next p {
  font-size: 11px;
  color: var(--ink-5);
  letter-spacing: 0.1em;
}

/* 底部让正文柔和地淡入播放条下方 */
.veil {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  height: 240px;
  z-index: 35;
  pointer-events: none;
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.2) 24%,
    rgba(255, 255, 255, 0.74) 50%,
    rgba(255, 255, 255, 0.95) 68%,
    rgba(255, 255, 255, 0.97) 100%
  );
}

@media (max-width: 720px) {
  .bar {
    margin: 10px 10px 0;
    padding: 7px 9px;
  }
  .bar__actions .chip {
    padding: 0 9px;
  }
  .paper {
    padding-bottom: 210px;
  }
  .blk {
    line-height: 1.98;
    text-align: left;
  }
}
</style>
