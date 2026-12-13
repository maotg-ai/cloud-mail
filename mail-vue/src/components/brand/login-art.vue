<template>
  <!-- 原创登录插画：夜空渐变中纸飞机拖着轨迹飞向发光信封 -->
  <svg viewBox="0 0 520 460" fill="none" aria-hidden="true" class="login-art">
    <defs>
      <linearGradient id="la-env" x1="120" y1="180" x2="400" y2="380" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#ffffff" stop-opacity=".96"/>
        <stop offset="1" stop-color="#dbe4ff" stop-opacity=".92"/>
      </linearGradient>
      <linearGradient id="la-plane" x1="330" y1="60" x2="460" y2="150" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#ffffff"/>
        <stop offset="1" stop-color="#c7d2fe"/>
      </linearGradient>
      <radialGradient id="la-glow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#818cf8" stop-opacity=".55"/>
        <stop offset="1" stop-color="#818cf8" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="260" cy="250" r="215" fill="url(#la-glow)"/>
    <circle cx="86" cy="92" r="3" fill="#c7d2fe" opacity=".9"/>
    <circle cx="150" cy="56" r="2" fill="#e0e7ff" opacity=".8"/>
    <circle cx="452" cy="210" r="2.6" fill="#c7d2fe" opacity=".85"/>
    <circle cx="66" cy="300" r="2.2" fill="#e0e7ff" opacity=".7"/>
    <circle cx="420" cy="392" r="3" fill="#a5b4fc" opacity=".8"/>
    <path d="M70 400c90-26 150-70 196-128" stroke="#a5b4fc" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1 9" opacity=".8"/>
    <!-- 飞行轨迹 -->
    <path d="M96 356c84-8 168-64 224-150 26-40 58-72 104-96" stroke="#e0e7ff" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="2 10" opacity=".9"/>
    <!-- 大信封 -->
    <g>
      <rect x="118" y="196" width="284" height="188" rx="22" fill="url(#la-env)"/>
      <path d="M126 216l118 92a24 24 0 0 0 32 0l118-92" stroke="#4f46e5" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".9"/>
      <path d="M140 366l92-76M380 366l-92-76" stroke="#818cf8" stroke-width="6" stroke-linecap="round" opacity=".55"/>
      <circle cx="260" cy="300" r="17" fill="#4f46e5"/>
      <path d="M251 300.5l6.5 6.5L270 294" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </g>
    <!-- 纸飞机 -->
    <g>
      <path d="M352 118 468 62l-40 104-30-40-46-8Z" fill="url(#la-plane)"/>
      <path d="M398 126l70-64-42 78-28-14Z" fill="#a5b4fc"/>
      <path d="M398 126l-4 44 32-30-28-14Z" fill="#6366f1"/>
    </g>
    <!-- 小信封 -->
    <g opacity=".92">
      <rect x="52" y="150" width="92" height="62" rx="12" fill="#ffffff" opacity=".16"/>
      <rect x="52" y="150" width="92" height="62" rx="12" stroke="#c7d2fe" stroke-width="2.4"/>
      <path d="M58 162l34 26a9 9 0 0 0 12 0l34-26" stroke="#e0e7ff" stroke-width="3" stroke-linecap="round" fill="none"/>
    </g>
    <!-- 通知气泡 -->
    <g>
      <rect x="356" y="252" width="118" height="46" rx="23" fill="#ffffff" opacity=".16"/>
      <rect x="356" y="252" width="118" height="46" rx="23" stroke="#c7d2fe" stroke-width="2"/>
      <circle cx="382" cy="275" r="7" fill="#34d399"/>
      <rect x="398" y="266" width="56" height="7" rx="3.5" fill="#e0e7ff"/>
      <rect x="398" y="279" width="38" height="7" rx="3.5" fill="#a5b4fc"/>
    </g>
  </svg>
</template>

<style scoped>
.login-art { width: 100%; max-width: 460px; height: auto; }
</style>
