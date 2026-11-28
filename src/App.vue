<script setup>
import { onMounted } from 'vue'
import { store, initStore } from './store'
import { initPlayer } from './lib/player'
import LibraryView from './components/LibraryView.vue'
import ReaderView from './components/ReaderView.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import LoadingOverlay from './components/LoadingOverlay.vue'
import ToastHost from './components/ToastHost.vue'

onMounted(async () => {
  initPlayer()
  try {
    await initStore()
  } catch (err) {
    console.error(err)
  }
})
</script>

<template>
  <div class="ambient" aria-hidden="true">
    <span class="ambient__blob ambient__blob--a"></span>
    <span class="ambient__blob ambient__blob--b"></span>
    <span class="ambient__blob ambient__blob--c"></span>
  </div>
  <div class="grain" aria-hidden="true"></div>

  <div class="app-root">
    <Transition name="view" mode="out-in">
      <LibraryView v-if="!store.book" key="library" />
      <ReaderView v-else :key="store.activeId" />
    </Transition>
  </div>

  <Transition name="sheet" appear>
    <SettingsPanel v-if="store.settingsOpen" />
  </Transition>

  <LoadingOverlay />
  <ToastHost />
</template>

<style>
.app-root {
  position: relative;
  z-index: 2;
  height: 100%;
}

.view-enter-active,
.view-leave-active {
  transition: opacity 0.32s var(--ease), transform 0.42s var(--ease-out);
}
.view-enter-from {
  opacity: 0;
  transform: translateY(14px) scale(0.995);
}
.view-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.995);
}
</style>
