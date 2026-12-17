// 随机邮箱前缀生成：纯字母 / 字母+数字，可选含大写
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';

function randomIndex(max) {
	// 拒绝采样，避免取模偏差
	const limit = Math.floor(256 / max) * max;
	const buf = new Uint8Array(1);
	let v;
	do {
		crypto.getRandomValues(buf);
		v = buf[0];
	} while (v >= limit);
	return v % max;
}

function pick(pool) {
	return pool[randomIndex(pool.length)];
}

/**
 * @param {object} opts
 * @param {number} opts.length 随机串长度
 * @param {'letters'|'alnum'} opts.charset 纯字母 / 字母+数字
 * @param {boolean} opts.uppercase 是否含大写字母
 */
export function randomPrefix({ length = 8, charset = 'alnum', uppercase = false } = {}) {
	const letters = uppercase ? LOWER + UPPER : LOWER;
	const pool = charset === 'letters' ? letters : letters + DIGITS;
	const chars = [];
	for (let i = 0; i < length; i++) chars.push(pick(pool));
	if (charset !== 'letters' && length >= 2) {
		// 字母+数字模式保证至少一个数字、一个字母，效果看得见
		if (!chars.some(ch => DIGITS.includes(ch))) chars[randomIndex(length)] = pick(DIGITS);
		if (!chars.some(ch => letters.includes(ch))) chars[randomIndex(length)] = pick(letters);
	}
	return chars.join('');
}
