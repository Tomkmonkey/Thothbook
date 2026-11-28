<script setup>
import { store } from '../store'
</script>

<template>
  <Transition name="fade">
    <div v-if="store.loading" class="loading">
      <div class="loading__card glass glass--strong">
        <div class="loading__ring">
          <svg viewBox="0 0 44 44" width="44" height="44">
            <circle cx="22" cy="22" r="18" fill="none" stroke="rgba(17,19,24,.07)" stroke-width="3" />
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="url(#lg)"
              stroke-width="3"
              stroke-linecap="round"
              :stroke-dasharray="113"
              :stroke-dashoffset="113 - (113 * store.loadingPercent) / 100"
              transform="rotate(-90 22 22)"
            />
            <defs>
              <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#7fa4ff" />
                <stop offset="100%" stop-color="#2453e6" />
              </linearGradient>
            </defs>
          </svg>
          <span class="loading__pct">{{ Math.round(store.loadingPercent) }}</span>
        </div>
        <div class="loading__meta">
          <p class="loading__label">{{ store.loadingLabel || '处理中' }}</p>
          <div class="loading__bar">
            <i :style="{ width: store.loadingPercent + '%' }"></i>
          </div>
          <p class="loading__hint">正在本地解析，不会上传到任何服务器</p>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.loading {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.55);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
}

.loading__card {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 22px 26px;
  border-radius: 26px;
  border: 1px solid rgba(255, 255, 255, 0.92);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.96), rgba(255, 255, 255, 0.84));
  -webkit-backdrop-filter: var(--blur);
  backdrop-filter: var(--blur);
  box-shadow: var(--shadow-lg);
  min-width: 340px;
  animation: pop 0.4s var(--ease-out);
}

@keyframes pop {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.98);
  }
}

.loading__ring {
  position: relative;
  width: 44px;
  height: 44px;
  flex: none;
}

.loading__pct {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-2);
  font-variant-numeric: tabular-nums;
}

.loading__meta {
  flex: 1;
  min-width: 0;
}

.loading__label {
  margin: 0 0 8px;
  font-size: 13.5px;
  font-weight: 550;
  color: var(--ink);
}

.loading__bar {
  height: 3px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.07);
  overflow: hidden;
}

.loading__bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #8aa8ff, #2453e6);
  transition: width 0.4s var(--ease);
}

.loading__hint {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--ink-4);
  letter-spacing: 0.01em;
}
</style>
