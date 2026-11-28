<script setup>
const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 20 },
  width: { type: [Number, String], default: 1.7 },
})

const FILL = {
  play: ['M6.7 6.75c0-1.06 1.16-1.72 2.07-1.17l8.5 5.24a1.38 1.38 0 010 2.36l-8.5 5.24c-.91.55-2.07-.11-2.07-1.17z'],
  pause: [
    'M7.7 5.5c0-.61.5-1.1 1.1-1.1h1.4c.61 0 1.1.49 1.1 1.1v13c0 .61-.49 1.1-1.1 1.1H8.8c-.6 0-1.1-.49-1.1-1.1z',
    'M13.7 5.5c0-.61.5-1.1 1.1-1.1h1.4c.61 0 1.1.49 1.1 1.1v13c0 .61-.49 1.1-1.1 1.1h-1.4c-.6 0-1.1-.49-1.1-1.1z',
  ],
  prev: [
    'M5.9 5.6h2.1v12.8H5.9z',
    'M19.1 7.2v9.6c0 .97-1.07 1.55-1.88 1.03l-7.02-4.8a1.25 1.25 0 010-2.06l7.02-4.8c.81-.52 1.88.06 1.88 1.03z',
  ],
  next: [
    'M16 5.6h2.1v12.8H16z',
    'M4.9 7.2v9.6c0 .97 1.07 1.55 1.88 1.03l7.02-4.8a1.25 1.25 0 000-2.06L6.78 6.17C5.97 5.65 4.9 6.23 4.9 7.2z',
  ],
  sparkle: [
    'M12 3.4l1.66 4.53a3 3 0 001.81 1.81L20 11.4l-4.53 1.66a3 3 0 00-1.81 1.81L12 19.4l-1.66-4.53a3 3 0 00-1.81-1.81L4 11.4l4.53-1.66a3 3 0 001.81-1.81z',
  ],
  bolt: ['M12.9 3.4L6 13.1h4.4l-.9 7.5 7.4-10h-4.6z'],
}

const STROKE = {
  list: ['M4.2 7h15.6', 'M4.2 12h15.6', 'M4.2 17h10.4'],
  back: ['M14.4 5.6L8 12l6.4 6.4'],
  chevron: ['M6.8 9.6L12 14.8l5.2-5.2'],
  close: ['M6.6 6.6l10.8 10.8', 'M17.4 6.6L6.6 17.4'],
  upload: [
    'M12 15.4V4.4',
    'M7.9 8.5L12 4.4l4.1 4.1',
    'M4.6 14.8v3.3a2.2 2.2 0 002.2 2.2h10.4a2.2 2.2 0 002.2-2.2v-3.3',
  ],
  trash: [
    'M4.6 7h14.8',
    'M9.6 7V5.7A1.7 1.7 0 0111.3 4h1.4a1.7 1.7 0 011.7 1.7V7',
    'M6.6 7l.88 12.05A1.75 1.75 0 009.23 20.7h5.54a1.75 1.75 0 001.75-1.65L17.4 7',
  ],
  tune: ['M4 8.6h8.3', 'M18.3 8.6h1.7', 'M4 15.4h2.7', 'M12.7 15.4h7.3'],
  check: ['M5.2 12.6l4.5 4.5L18.9 7.4'],
  book: [
    'M12 6.6C10.6 5.5 8.6 5 6.2 5H4.3v13.2h1.9c2.4 0 4.4.5 5.8 1.6',
    'M12 6.6c1.4-1.1 3.4-1.6 5.8-1.6h1.9v13.2h-1.9c-2.4 0-4.4.5-5.8 1.6',
    'M12 6.6v13.2',
  ],
  headphones: [
    'M4.6 14.4v-1.2a7.4 7.4 0 0114.8 0v1.2',
    'M4.6 14.2a2.3 2.3 0 012.3-2.3h.7c.66 0 1.2.54 1.2 1.2v6.3c0 .66-.54 1.2-1.2 1.2h-.7a2.3 2.3 0 01-2.3-2.3z',
    'M19.4 14.2a2.3 2.3 0 00-2.3-2.3h-.7c-.66 0-1.2.54-1.2 1.2v6.3c0 .66.54 1.2 1.2 1.2h.7a2.3 2.3 0 002.3-2.3z',
  ],
  clock: ['M12 7.3V12l3.1 1.9'],
  plus: ['M12 5.2v13.6', 'M5.2 12h13.6'],
}

const CIRCLES = {
  tune: [
    { cx: 16.3, cy: 8.6, r: 2.15 },
    { cx: 10.4, cy: 15.4, r: 2.15 },
  ],
  clock: [{ cx: 12, cy: 12, r: 8.3 }],
}
</script>

<template>
  <svg
    class="ico"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="FILL[name]">
      <path v-for="(d, i) in FILL[name]" :key="'f' + i" :d="d" fill="currentColor" />
    </template>
    <template v-else>
      <path
        v-for="(d, i) in STROKE[name] || []"
        :key="'s' + i"
        :d="d"
        fill="none"
        stroke="currentColor"
        :stroke-width="width"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <circle
        v-for="(c, i) in CIRCLES[name] || []"
        :key="'c' + i"
        :cx="c.cx"
        :cy="c.cy"
        :r="c.r"
        fill="none"
        stroke="currentColor"
        :stroke-width="width"
      />
    </template>
  </svg>
</template>

<style scoped>
.ico {
  display: block;
  flex: none;
}
</style>
