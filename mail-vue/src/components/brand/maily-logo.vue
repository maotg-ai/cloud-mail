<template>
  <svg class="maily-logo" :width="size" :height="size" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <defs>
      <linearGradient :id="gid" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#2b3a9e"/>
        <stop offset=".55" stop-color="#4f46e5"/>
        <stop offset="1" stop-color="#9333ea"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="16" :fill="`url(#${gid})`"/>
    <!-- 信封轮廓：圆角矩形 + V 形封口，右上角纸飞机冲出 -->
    <path d="M13 24.5c0-2.2 1.8-4 4-4h22.2l-8.4 9.1a4.6 4.6 0 0 1-6.8 0l-5.2-5.6" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".95"/>
    <path d="M13 27v15.5c0 2.2 1.8 4 4 4h30c2.2 0 4-1.8 4-4V29.6" stroke="#fff" stroke-width="3.4" stroke-linecap="round" fill="none" opacity=".95"/>
    <path d="M15.5 44.5 27 34.8M48.5 44.5 37 34.8" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".55"/>
    <!-- 纸飞机 -->
    <path d="M38.5 12.5 53 9l-4.6 13.2-4.1-5.1-5.8-4.6Z" fill="#fff"/>
    <path d="M44.3 17.1 53 9l-8.7 8.1Z" fill="#c7d2fe"/>
    <circle cx="15" cy="15" r="2.2" fill="#a5b4fc"/>
  </svg>
</template>

<script setup>
import {computed} from 'vue'
defineProps({size: {type: [Number, String], default: 36}})
const gid = computed(() => 'maily-g-' + Math.random().toString(36).slice(2, 8))
</script>

<style scoped>
.maily-logo { flex: none; filter: drop-shadow(0 4px 10px rgba(79, 70, 229, .35)); }
</style>
