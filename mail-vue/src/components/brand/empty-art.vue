<template>
  <!-- 原创空状态插画：打开的空信封 + 飘出的纸飞机 -->
  <svg viewBox="0 0 240 180" fill="none" aria-hidden="true" class="empty-art">
    <defs>
      <linearGradient id="ea-g" x1="40" y1="60" x2="200" y2="160" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#6366f1"/>
        <stop offset="1" stop-color="#9333ea"/>
      </linearGradient>
    </defs>
    <ellipse cx="120" cy="156" rx="72" ry="10" fill="#4f46e5" opacity=".12"/>
    <path d="M52 78 120 34l68 44" stroke="url(#ea-g)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".85"/>
    <rect x="46" y="78" width="148" height="74" rx="14" fill="#eef2ff"/>
    <rect x="46" y="78" width="148" height="74" rx="14" stroke="url(#ea-g)" stroke-width="4"/>
    <path d="M54 90l58 44a14 14 0 0 0 16 0l58-44" stroke="#4f46e5" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <path d="M62 142l44-34M178 142l-44-34" stroke="#a5b4fc" stroke-width="4" stroke-linecap="round"/>
    <path d="M158 40l40-20-14 38-11-14-15-4Z" fill="url(#ea-g)"/>
    <path d="M173 44l25-24-15 28-10-4Z" fill="#c7d2fe"/>
    <circle cx="44" cy="52" r="3" fill="#a5b4fc"/>
    <circle cx="206" cy="86" r="2.4" fill="#c7d2fe"/>
    <circle cx="188" cy="24" r="2" fill="#818cf8"/>
  </svg>
</template>

<style scoped>
.empty-art { width: 190px; max-width: 60vw; height: auto; }
</style>
