// Resend token 掩码：API 永不回传完整 token，只回是否已配置 + 后4位掩码
export function maskToken(token) {
	const value = String(token || '').trim();
	if (!value) return '';
	return '••••' + value.slice(-4);
}

export function tokenStatus(token) {
	const value = String(token || '').trim();
	return { configured: !!value, mask: maskToken(value) };
}

// 校验用户填入的 Resend API Key 基本格式（不做真实性验证，避免误拦）
export function normalizeResendToken(raw) {
	const value = String(raw ?? '').trim();
	if (value.length > 200 || /\s/.test(value)) {
		return null;
	}
	return value;
}
