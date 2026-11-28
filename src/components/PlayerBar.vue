<script setup>
import { computed } from 'vue'
import { store, toast, patchSettings } from '../store'
import {
  player,
  toggle,
  next,
  prev,
  currentChapter,
  currentChapterIndex,
  progressPercent,
} from '../lib/player'
import Icon from './Icon.vue'

const RATES = [0.75, 1, 1.25, 1.5, 1.75]

const playing = computed(() => player.playing)
const buffering = computed(() => player.buffering)
const chapter = computed(() => currentChapter.value)
const cache = computed(() => player.cacheInfo)
const cachePct = computed(() =>
  cache.value.total ? Math.round((cache.value.cached / cache.value.total) * 100) : 0
)
const rateLabel = computed(() => {
  const r = player.rate
  return (Number.isInteger(r) ? r.toFixed(1) : String(r)) + '×'
})

function cycleRate() {
  const idx = RATES.indexOf(player.rate)
  const nextRate = RATES[(idx + 1) % RATES.length]
  patchSettings({ rate: nextRate })
  toast(`语速 ${nextRate}×`, 'info', 1600)
}

function openEngine() {
  store.settingsTab = 'engine'
  store.settingsOpen = true
}

function onErrorClick() {
  if (player.errorKind === 'synth') openEngine()
}

function openCache() {
  store.settingsTab = 'cache'
  store.settingsOpen = true
}
</script>

<template>
  <div class="dock">
    <button
      v-if="player.error"
      class="dock__error"
      :class="{ 'is-action': player.errorKind === 'synth' }"
      @click="onErrorClick"
    >
      <span class="dock__dot"></span>
      <span class="dock__body">
        <span class="dock__msg">{{ player.error }}</span>
        <em v-if="player.errorKind === 'synth'">去配置 →</em>
      </span>
    </button>

    <div class="player">
      <div class="player__glass"></div>
      <div class="player__progress"><i :style="{ width: progressPercent + '%' }"></i></div>

      <div class="player__row">
        <div class="player__now">
          <div class="wave" :class="{ 'is-live': playing }" aria-hidden="true">
            <i></i><i></i><i></i>
          </div>
          <div class="now__text">
            <p class="now__title">{{ chapter?.title || '未选择章节' }}</p>
            <p class="now__sub">
              <span>第 {{ currentChapterIndex + 1 }} / {{ player.chapters.length }} 章</span>
              <span class="now__sep">·</span>
              <span>{{ player.cursor + 1 }} / {{ player.playlist.length }} 段</span>
            </p>
          </div>
        </div>

        <div class="player__ctrl">
          <button class="ctrl" title="上一句" @click="prev">
            <Icon name="prev" :size="20" />
          </button>
          <button class="play" :class="{ 'is-loading': buffering }" :title="playing ? '暂停' : '播放'" @click="toggle">
            <span v-if="buffering" class="play__ring"></span>
            <Icon v-else :name="playing ? 'pause' : 'play'" :size="24" />
          </button>
          <button class="ctrl" title="下一句" @click="next">
            <Icon name="next" :size="20" />
          </button>
        </div>

        <div class="player__tools">
          <button class="chip" title="切换语速" @click="cycleRate">{{ rateLabel }}</button>
          <button class="chip chip--voice" @click="openEngine">
            <Icon name="headphones" :size="14" />
            {{ store.settings.engine === 'cloud' ? 'Cloud' : 'Google' }}
          </button>
          <button class="chip chip--cache" :title="`本章已缓存 ${cache.cached}/${cache.total} 段`" @click="openCache">
            <span class="cache-pip"><i :style="{ width: cachePct + '%' }"></i></span>
            <b>{{ cache.cached }}</b><em>/{{ cache.total }}</em>
          </button>
          <button class="icon-btn" title="听书设置" @click="openCache">
            <Icon name="tune" :size="17" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 20px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  pointer-events: none;
}

.dock__error {
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  max-width: min(680px, 100%);
  padding: 9px 14px;
  border-radius: 14px;
  font-size: 11.5px;
  line-height: 1.6;
  text-align: left;
  color: #a4342f;
  background: rgba(255, 247, 246, 0.94);
  border: 1px solid rgba(214, 69, 69, 0.16);
  -webkit-backdrop-filter: blur(20px);
  backdrop-filter: blur(20px);
  box-shadow: 0 10px 30px -18px rgba(214, 69, 69, 0.5);
  animation: fadeUp 0.4s var(--ease-out);
  transition: background 0.2s var(--ease), box-shadow 0.2s var(--ease);
  cursor: default;
}
.dock__error.is-action {
  cursor: pointer;
}
.dock__error.is-action:hover {
  background: #fffafa;
  box-shadow: 0 14px 34px -18px rgba(214, 69, 69, 0.55);
}
.dock__dot {
  width: 5px;
  height: 5px;
  margin-top: 7px;
  border-radius: 50%;
  background: #d64545;
  flex: none;
}
.dock__msg {
  display: block;
}
.dock__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}
.dock__error em {
  font-style: normal;
  font-size: 11px;
  color: #c0504a;
  white-space: nowrap;
  flex: none;
  padding-top: 1px;
  border-bottom: 1px solid rgba(192, 80, 74, 0.32);
  line-height: 1.5;
}

@keyframes fadeUp {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

.player {
  position: relative;
  pointer-events: auto;
  width: min(900px, 100%);
  border-radius: 26px;
  padding: 1px;
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.98), rgba(255, 255, 255, 0.72));
  -webkit-backdrop-filter: var(--blur);
  backdrop-filter: var(--blur);
  border: 1px solid rgba(255, 255, 255, 0.95);
  box-shadow: 0 30px 70px -34px rgba(15, 23, 42, 0.36), 0 3px 10px rgba(15, 23, 42, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
  overflow: hidden;
  animation: rise 0.52s var(--ease-out);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(18px) scale(0.99);
  }
}

.player__glass {
  position: absolute;
  inset: 0;
  background: radial-gradient(120% 140% at 12% 0%, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0) 60%);
  pointer-events: none;
}

.player__progress {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: rgba(17, 19, 24, 0.05);
  z-index: 2;
}
.player__progress i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #9fb8ff, #2453e6 70%);
  box-shadow: 0 0 10px rgba(47, 99, 245, 0.4);
  transition: width 0.5s var(--ease);
}

.player__row {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 14px;
  padding: 12px 16px 12px 18px;
}

/* 左：正在播放 */
.player__now {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.wave {
  display: flex;
  align-items: flex-end;
  gap: 2.5px;
  height: 22px;
  width: 22px;
  flex: none;
}
.wave i {
  width: 3px;
  border-radius: 99px;
  background: linear-gradient(180deg, #8aa8ff, #2453e6);
  height: 7px;
  opacity: 0.5;
  transition: opacity 0.3s;
}
.wave i:nth-child(2) {
  height: 15px;
}
.wave i:nth-child(3) {
  height: 10px;
}
.wave.is-live i {
  opacity: 1;
  animation: wave 1.15s var(--ease) infinite;
}
.wave.is-live i:nth-child(2) {
  animation-delay: 0.16s;
}
.wave.is-live i:nth-child(3) {
  animation-delay: 0.32s;
}

@keyframes wave {
  0%,
  100% {
    transform: scaleY(0.45);
  }
  50% {
    transform: scaleY(1);
  }
}

.now__text {
  min-width: 0;
}
.now__title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 550;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.now__sub {
  margin: 3px 0 0;
  font-size: 10.5px;
  color: var(--ink-4);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.now__sep {
  margin: 0 5px;
  color: var(--ink-5);
}

/* 中：控制 */
.player__ctrl {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ctrl {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  transition: background 0.2s var(--ease), transform 0.2s var(--ease), color 0.2s;
}
.ctrl:hover {
  background: rgba(17, 19, 24, 0.05);
  color: var(--ink);
}
.ctrl:active {
  transform: scale(0.92);
}

.play {
  position: relative;
  width: 54px;
  height: 54px;
  margin: 0 6px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(155deg, #5580ff, #1f4fdd);
  box-shadow: 0 14px 30px -12px rgba(36, 83, 230, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.45);
  transition: transform 0.24s var(--ease), box-shadow 0.24s var(--ease);
}
.play:hover {
  transform: translateY(-1px) scale(1.02);
  box-shadow: 0 18px 36px -12px rgba(36, 83, 230, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.45);
}
.play:active {
  transform: scale(0.95);
}
.play__ring {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.32);
  border-top-color: #fff;
  animation: spin 0.78s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* 右：工具 */
.player__tools {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  min-width: 0;
}

.chip--voice :deep(svg) {
  color: var(--ink-3);
}

.chip--cache {
  gap: 7px;
  font-variant-numeric: tabular-nums;
}
.chip--cache b {
  font-weight: 600;
  color: var(--ink);
  font-size: 11.5px;
}
.chip--cache em {
  font-style: normal;
  color: var(--ink-4);
  font-size: 10.5px;
}
.cache-pip {
  position: relative;
  width: 26px;
  height: 4px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.09);
  overflow: hidden;
  flex: none;
}
.cache-pip i {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 99px;
  background: linear-gradient(90deg, #7fd1a8, #27a06a);
  transition: width 0.5s var(--ease);
}

@media (max-width: 940px) {
  .player__now {
    max-width: 220px;
  }
}

@media (max-width: 720px) {
  .dock {
    bottom: 12px;
    padding: 0 10px;
  }
  .player {
    border-radius: 22px;
  }
  .player__row {
    grid-template-columns: 1fr auto;
    grid-template-areas: 'now ctrl' 'tools tools';
    gap: 6px 10px;
    padding: 10px 12px 10px 14px;
  }
  .player__now {
    grid-area: now;
    max-width: none;
  }
  .player__ctrl {
    grid-area: ctrl;
  }
  .player__tools {
    grid-area: tools;
    justify-content: flex-start;
    gap: 7px;
    border-top: 1px solid rgba(17, 19, 24, 0.05);
    padding-top: 8px;
    margin-top: 2px;
  }
  .player__tools .icon-btn {
    margin-left: auto;
  }
  .chip {
    height: 28px;
    padding: 0 9px;
    font-size: 11.5px;
  }
  .chip--cache {
    flex: 0 0 auto;
    gap: 5px;
  }
  .cache-pip {
    display: none;
  }
  .play {
    width: 48px;
    height: 48px;
  }
  .ctrl {
    width: 34px;
    height: 34px;
  }
  .now__sub {
    display: none;
  }
}
</style>
