<script setup>
import { store, dismissToast } from '../store'
import Icon from './Icon.vue'
</script>

<template>
  <div class="toasts" role="status" aria-live="polite">
    <TransitionGroup name="toast">
      <div
        v-for="t in store.toasts"
        :key="t.id"
        class="toast glass glass--strong"
        :class="'toast--' + t.type"
        @click="dismissToast(t.id)"
      >
        <span class="toast__dot"></span>
        <span class="toast__text">{{ t.message }}</span>
        <Icon name="close" :size="13" class="toast__x" />
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed;
  top: 22px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 90;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  pointer-events: none;
  width: min(92vw, 560px);
}

.toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 10px 14px;
  border-radius: var(--r-pill);
  border: 1px solid rgba(255, 255, 255, 0.9);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.97), rgba(255, 255, 255, 0.9));
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  backdrop-filter: blur(24px) saturate(180%);
  box-shadow: 0 18px 44px -20px rgba(15, 23, 42, 0.28), 0 1px 2px rgba(15, 23, 42, 0.05);
  font-size: 12.8px;
  color: var(--ink-2);
  cursor: pointer;
  max-width: 100%;
}

.toast__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-4);
  flex: none;
}
.toast--error .toast__dot {
  background: #e2544e;
}
.toast--success .toast__dot {
  background: #27a06a;
}
.toast__text {
  line-height: 1.45;
  word-break: break-word;
}
.toast__x {
  color: var(--ink-4);
  margin-left: 2px;
  flex: none;
}

.toast-enter-active,
.toast-leave-active {
  transition: all 0.36s var(--ease-out);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.97);
}
.toast-move {
  transition: transform 0.3s var(--ease);
}
</style>
