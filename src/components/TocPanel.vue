<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { store, toast } from '../store'
import { player, currentChapterIndex, seekChapter, warmChapter, refreshCacheInfo } from '../lib/player'
import Icon from './Icon.vue'

const listRef = ref(null)
const warming = ref(false)
const warmDone = ref(0)
const warmTotal = ref(0)

const chapters = computed(() => player.chapters)
const active = computed(() => currentChapterIndex.value)

function progressOf(ch) {
  if (!ch.segments) return 0
  const done = player.cursor - (ch.startPidx ?? 0) + 1
  return Math.max(0, Math.min(1, done / ch.segments))
}

function pick(i) {
  seekChapter(i)
  store.tocOpen = false
}

async function cacheChapter() {
  if (warming.value) return
  warming.value = true
  warmDone.value = 0
  warmTotal.value = 0
  const total = player.chapters[active.value]?.segments || 0
  warmTotal.value = total
  try {
    await warmChapter(active.value, (done, all) => {
      warmDone.value = done
      warmTotal.value = all
    })
    await refreshCacheInfo()
    toast('本章缓存完成，可离线连续播放', 'success')
  } catch (err) {
    toast(err?.message || '缓存中断', 'error')
  } finally {
    warming.value = false
  }
}

watch(
  () => store.tocOpen,
  async (open) => {
    if (!open) return
    await nextTick()
    const el = listRef.value?.querySelector('.toc__item.is-active')
    el?.scrollIntoView({ block: 'center' })
  }
)
</script>

<template>
  <Transition name="toc">
    <div v-if="store.tocOpen" class="toc-root">
      <div class="toc__backdrop" @click="store.tocOpen = false"></div>
      <aside class="toc glass glass--strong" aria-label="目录">
        <header class="toc__head">
          <div>
            <p class="toc__kicker">CONTENTS</p>
            <h2>目录</h2>
          </div>
          <button class="icon-btn" @click="store.tocOpen = false">
            <Icon name="close" :size="17" />
          </button>
        </header>

        <div class="toc__book">
          <p class="toc__title">{{ store.book?.title }}</p>
          <p class="toc__meta">
            {{ store.book?.author || '未知作者' }} · {{ chapters.length }} 章 · {{ player.playlist.length }} 段
          </p>
        </div>

        <div ref="listRef" class="toc__list scroll-thin">
          <button
            v-for="(ch, i) in chapters"
            :key="i"
            class="toc__item"
            :class="{ 'is-active': i === active }"
            @click="pick(i)"
          >
            <span class="toc__num">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="toc__body">
              <span class="toc__name">{{ ch.title }}</span>
              <span class="toc__sub">{{ ch.segments }} 段 · {{ Math.max(1, Math.round(ch.chars / 4.4 / 60)) }} 分钟</span>
              <span class="toc__bar"><i :style="{ width: progressOf(ch) * 100 + '%' }"></i></span>
            </span>
            <span v-if="i === active" class="toc__live">
              <i></i><i></i><i></i>
            </span>
          </button>
        </div>

        <footer class="toc__foot">
          <div class="toc__cacheline">
            <span>本章已缓存 {{ player.cacheInfo.cached }} / {{ player.cacheInfo.total }} 段</span>
            <em>{{ player.cacheInfo.total ? Math.round((player.cacheInfo.cached / player.cacheInfo.total) * 100) : 0 }}%</em>
          </div>
          <button class="btn btn--primary toc__warm" :disabled="warming" @click="cacheChapter">
            <Icon name="bolt" :size="15" />
            {{ warming ? `缓存中 ${warmDone}/${warmTotal}` : '预缓存本章' }}
          </button>
        </footer>
      </aside>
    </div>
  </Transition>
</template>

<style scoped>
.toc-root {
  position: fixed;
  inset: 0;
  z-index: 60;
}

.toc__backdrop {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.42);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
}

.toc {
  position: absolute;
  top: 14px;
  right: 14px;
  bottom: 14px;
  width: min(400px, calc(100vw - 28px));
  display: flex;
  flex-direction: column;
  border-radius: 26px;
  border: 1px solid rgba(255, 255, 255, 0.95);
  overflow: hidden;
  box-shadow: var(--shadow-lg);
}

.toc__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 20px 20px 8px;
}

.toc__kicker {
  margin: 0 0 3px;
  font-size: 9px;
  letter-spacing: 0.22em;
  color: var(--ink-4);
}
.toc__head h2 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 19px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.toc__book {
  padding: 0 20px 12px;
  border-bottom: 1px solid rgba(17, 19, 24, 0.06);
}
.toc__title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 550;
  color: var(--ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.toc__meta {
  margin: 4px 0 0;
  font-size: 10.5px;
  color: var(--ink-4);
}

.toc__list {
  flex: 1;
  overflow-y: auto;
  padding: 8px 10px 10px;
}

.toc__item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 10px 10px;
  border-radius: 12px;
  transition: background 0.2s var(--ease);
}
.toc__item:hover {
  background: rgba(17, 19, 24, 0.035);
}
.toc__item.is-active {
  background: linear-gradient(150deg, rgba(47, 99, 245, 0.09), rgba(47, 99, 245, 0.04));
}

.toc__num {
  font-family: var(--font-num);
  font-size: 10px;
  color: var(--ink-4);
  padding-top: 3px;
  width: 18px;
  flex: none;
  letter-spacing: 0.02em;
}
.toc__item.is-active .toc__num {
  color: var(--accent);
}

.toc__body {
  flex: 1;
  min-width: 0;
  display: block;
}

.toc__name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12.8px;
  line-height: 1.55;
  color: var(--ink-2);
}
.toc__item.is-active .toc__name {
  color: var(--ink);
  font-weight: 550;
}

.toc__sub {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  color: var(--ink-4);
  font-variant-numeric: tabular-nums;
}

.toc__bar {
  display: block;
  height: 2px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.06);
  margin-top: 7px;
  overflow: hidden;
}
.toc__bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #9fb8ff, #2453e6);
}

.toc__live {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
  padding-top: 4px;
  flex: none;
}
.toc__live i {
  width: 2.5px;
  height: 5px;
  border-radius: 99px;
  background: var(--accent);
  animation: live 1.1s var(--ease) infinite;
}
.toc__live i:nth-child(2) {
  height: 11px;
  animation-delay: 0.15s;
}
.toc__live i:nth-child(3) {
  height: 7px;
  animation-delay: 0.3s;
}

@keyframes live {
  0%,
  100% {
    transform: scaleY(0.4);
  }
  50% {
    transform: scaleY(1);
  }
}

.toc__foot {
  padding: 12px 16px 16px;
  border-top: 1px solid rgba(17, 19, 24, 0.06);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.4), rgba(255, 255, 255, 0.75));
}

.toc__cacheline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--ink-4);
  margin-bottom: 10px;
}
.toc__cacheline em {
  font-style: normal;
  font-variant-numeric: tabular-nums;
  color: var(--ink-3);
}

.toc__warm {
  width: 100%;
}

.toc-enter-active,
.toc-leave-active {
  transition: opacity 0.3s var(--ease);
}
.toc-enter-active .toc,
.toc-leave-active .toc {
  transition: transform 0.42s var(--ease-out), opacity 0.3s var(--ease);
}
.toc-enter-from,
.toc-leave-to {
  opacity: 0;
}
.toc-enter-from .toc,
.toc-leave-to .toc {
  transform: translateX(26px) scale(0.985);
  opacity: 0;
}
</style>
