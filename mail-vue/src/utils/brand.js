// 品牌色应用：websiteConfig 返回 brandColor（租户品牌）时，
// 派生 Element Plus 主色阶并写入 CSS 变量；无品牌色时恢复默认靛蓝（方案 C 品牌渐变）。
const DEFAULT_BRAND = '#4f46e5';

function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return {r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255};
}

function mix(rgb, target, ratio) {
    const c = ['r', 'g', 'b'].map(k => Math.round(rgb[k] + (target[k] - rgb[k]) * ratio));
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

export function applyBrandColor(color) {
    const rgb = hexToRgb(color) || hexToRgb(DEFAULT_BRAND);
    const white = {r: 255, g: 255, b: 255};
    const black = {r: 0, g: 0, b: 0};
    const root = document.documentElement.style;
    root.setProperty('--brand-color', mix(rgb, rgb, 0));
    root.setProperty('--el-color-primary', mix(rgb, rgb, 0));
    root.setProperty('--el-color-primary-dark-2', mix(rgb, black, 0.2));
    root.setProperty('--el-color-primary-light-3', mix(rgb, white, 0.3));
    root.setProperty('--el-color-primary-light-5', mix(rgb, white, 0.5));
    root.setProperty('--el-color-primary-light-7', mix(rgb, white, 0.7));
    root.setProperty('--el-color-primary-light-8', mix(rgb, white, 0.8));
    root.setProperty('--el-color-primary-light-9', mix(rgb, white, 0.9));
}
