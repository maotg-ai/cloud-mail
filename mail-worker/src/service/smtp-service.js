// 自建 SMTP 中继发信（smtp-relay 测试分支）：收信仍走 CF Email Routing，
// 发信经 cloudflare:sockets 直连自建服务器的提交端口（465 隐式 TLS / 587 STARTTLS）。
// MIME 组装复用 forward-mime，与 CF 转发路径共用同一套信头/附件处理。
import forwardMime from '../utils/forward-mime';

const TIMEOUT_MS = 30000;

// 面向用户的友好报错文案：原始 SMTP 错误只记日志，不回前端
// （避免把 535/服务器地址等技术细节暴露给客户）。
export const SMTP_FRIENDLY_MESSAGES = {
	paused: '发信服务已暂停，请联系管理员处理。',
	connection: '发信服务器连接失败，请稍后再试；一直失败请联系管理员。',
	limit: '今日发信数量已达上限，明天自动恢复。如需提高额度，请联系管理员。',
	recipient: '收件人地址被对方服务器拒绝，请检查邮箱地址是否正确。',
	generic: '发送失败，请稍后再试；一直失败请联系管理员。'
};

// 带 SMTP 应答码与阶段的内部错误，仅用于日志与文案分类。
class SmtpSendError extends Error {
	constructor(message, { code = 0, stage = '' } = {}) {
		super(message);
		this.smtpCode = code;
		this.smtpStage = stage;
	}
}

// 按错误码/阶段映射友好文案。error 可为 SmtpSendError 或连接层原始 Error。
export function friendlySmtpMessage(error) {
	const code = Number(error?.smtpCode) || 0;
	const stage = String(error?.smtpStage || '').toUpperCase();
	const raw = String(error?.message || '');
	// 停用与密码错误同为 535，统一提示已暂停，不区分原因。
	if (code === 535 || (stage === 'AUTH' && code >= 500)) {
		return SMTP_FRIENDLY_MESSAGES.paused;
	}
	// 限额/限速：421/450/452，或应答含 throttle/rate/limit/quota 等字样。
	if ([421, 450, 452].includes(code)
		|| (code >= 400 && code < 500 && /throttl|rate|limit|quota|too many/i.test(raw))) {
		return SMTP_FRIENDLY_MESSAGES.limit;
	}
	// 收件人被拒：RCPT 阶段 550/551/553。
	if (stage === 'RCPT' && [550, 551, 553].includes(code)) {
		return SMTP_FRIENDLY_MESSAGES.recipient;
	}
	// 连不上/超时/证书/连接被关等连接层问题（无 SMTP 应答码）。
	if (!code && /超时|timeout|连接|connect|certificate|tls|ssl|handshake|cancel|closed|refused|reset|dns|resolve|network|STARTTLS/i.test(raw)) {
		return SMTP_FRIENDLY_MESSAGES.connection;
	}
	if (['CONNECT', 'GREETING', 'EHLO', 'STARTTLS'].includes(stage) && !code) {
		return SMTP_FRIENDLY_MESSAGES.connection;
	}
	return SMTP_FRIENDLY_MESSAGES.generic;
}

function b64(text) {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

// 从 setting 行解析 SMTP 配置；未启用/未填服务器返回 null。
// smtpDomains 为逗号分隔的允许发件域名，留空表示全部站点域名都可发。
export function resolveSmtpConfig(settingRow, senderDomain) {
	if (!settingRow || Number(settingRow.smtpStatus) !== 0) return null;
	const host = String(settingRow.smtpHost || '').trim();
	if (!host) return null;
	const port = Number(settingRow.smtpPort) || 587;
	const domains = String(settingRow.smtpDomains || '')
		.split(',').map(item => item.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
	if (domains.length > 0 && senderDomain && !domains.includes(String(senderDomain).toLowerCase())) {
		return null;
	}
	// 加密方式：显式配置优先，否则 465 隐式 TLS、其余 STARTTLS。
	let tls = String(settingRow.smtpTls || '').trim().toLowerCase();
	if (!['tls', 'starttls', 'none'].includes(tls)) {
		tls = port === 465 ? 'tls' : 'starttls';
	}
	return {
		host,
		port,
		tls,
		username: String(settingRow.smtpUsername || '').trim(),
		password: String(settingRow.smtpPassword || ''),
		domains
	};
}

// SMTP 应答读取器：处理多行应答（250-... / 250 ...），返回 { code, lines }。
class SmtpConnection {
	constructor(socket) {
		this.socket = socket;
		this.reader = socket.readable.getReader();
		this.writer = socket.writable.getWriter();
		this.buffer = '';
		this.decoder = new TextDecoder();
	}

	async readLine() {
		for (;;) {
			const idx = this.buffer.indexOf('\r\n');
			if (idx >= 0) {
				const line = this.buffer.slice(0, idx);
				this.buffer = this.buffer.slice(idx + 2);
				return line;
			}
			const { value, done } = await this.reader.read();
			if (done) throw new SmtpSendError('SMTP 连接被服务器关闭', { stage: 'CONNECT' });
			this.buffer += this.decoder.decode(value, { stream: true });
		}
	}

	async readReply() {
		const lines = [];
		for (;;) {
			const line = await this.readLine();
			lines.push(line);
			// 末行格式：三位数字 + 空格（或只有三位数字）
			if (/^\d{3}( |$)/.test(line)) {
				return { code: Number(line.slice(0, 3)), lines, text: lines.join(' ') };
			}
			if (!/^\d{3}-/.test(line)) {
				return { code: 0, lines, text: lines.join(' ') };
			}
		}
	}

	async command(line, expectCodes, stage) {
		await this.writer.write(new TextEncoder().encode(line + '\r\n'));
		const reply = await this.readReply();
		if (expectCodes && !expectCodes.includes(reply.code)) {
			// stage 显式传入，避免 AUTH LOGIN 的 base64 凭据出现在错误信息里。
			const shown = stage || line.split(' ')[0];
			throw new SmtpSendError(
				`SMTP ${shown} 失败（${reply.code}）：${reply.text.slice(0, 200)}`,
				{ code: reply.code, stage: shown }
			);
		}
		return reply;
	}

	async writeRaw(text) {
		await this.writer.write(new TextEncoder().encode(text));
	}

	async close() {
		try { await this.writer.close(); } catch { /* 已关闭 */ }
		try { this.reader.releaseLock(); } catch { /* 忽略 */ }
		try { await this.socket.close(); } catch { /* 忽略 */ }
	}
}

async function ehlo(conn, localName) {
	const reply = await conn.command(`EHLO ${localName}`, [250], 'EHLO');
	const extensions = reply.lines
		.map(line => line.slice(4).trim().toUpperCase())
		.filter(Boolean);
	return extensions;
}

function authMechanisms(extensions) {
	const line = extensions.find(item => item.startsWith('AUTH '));
	return line ? line.slice(5).split(/\s+/) : [];
}

async function authenticate(conn, config, extensions) {
	if (!config.username) return;
	const mechanisms = authMechanisms(extensions);
	if (mechanisms.includes('PLAIN')) {
		await conn.command(`AUTH PLAIN ${b64(`\0${config.username}\0${config.password}`)}`, [235], 'AUTH');
	} else if (mechanisms.includes('LOGIN')) {
		await conn.command('AUTH LOGIN', [334], 'AUTH');
		await conn.command(b64(config.username), [334], 'AUTH');
		await conn.command(b64(config.password), [235], 'AUTH');
	} else {
		throw new SmtpSendError(`SMTP 服务器不支持 AUTH PLAIN/LOGIN（通告：${mechanisms.join(',') || '无'}）`, { stage: 'AUTH' });
	}
}

// 发送一封邮件。params 与 email-service 的 sendParams 同构，attachments 需已转成
// { filename, type, content(ArrayBuffer), disposition, contentId }（toCloudflareAttachments 的产物）。
// connectImpl 可注入，便于本地 mock 测试；生产走 cloudflare:sockets。
export async function sendBySmtp(config, params, connectImpl) {
	const secureTransport = config.tls === 'tls' ? 'on' : config.tls === 'starttls' ? 'starttls' : 'off';
	let socket;
	let conn;
	const localName = (params.accountEmail || '').split('@')[1] || 'localhost';

	const run = async () => {
		const greeting = await conn.readReply();
		if (greeting.code !== 220) {
			throw new SmtpSendError(`SMTP 服务器拒绝连接（${greeting.code}）：${greeting.text.slice(0, 200)}`, { code: greeting.code, stage: 'GREETING' });
		}
		let extensions = await ehlo(conn, localName);

		if (config.tls === 'starttls') {
			if (!extensions.some(item => item === 'STARTTLS')) {
				throw new SmtpSendError('SMTP 服务器未通告 STARTTLS，请改用 465 隐式 TLS 或检查服务器配置', { stage: 'STARTTLS' });
			}
			await conn.command('STARTTLS', [220], 'STARTTLS');
			// 升级后旧 reader/writer 失效，换新 socket 重新包装。
			conn.reader.releaseLock();
			conn.writer.releaseLock();
			socket = socket.startTls();
			conn = new SmtpConnection(socket);
			extensions = await ehlo(conn, localName);
		}

		await authenticate(conn, config, extensions);

		await conn.command(`MAIL FROM:<${params.accountEmail}>`, [250], 'MAIL');
		const recipients = [...(params.receiveEmail || []), ...(params.ccEmail || []), ...(params.bccEmail || [])];
		for (const address of recipients) {
			await conn.command(`RCPT TO:<${address}>`, [250, 251], 'RCPT');
		}
		await conn.command('DATA', [354], 'DATA');
		const mime = forwardMime.build(params);
		// dot-stuffing：行首的 . 再加一个 .，结尾补 <CRLF>.<CRLF>
		const stuffed = mime.replace(/\r\n\./g, '\r\n..');
		await conn.writeRaw(stuffed.endsWith('\r\n') ? `${stuffed}.\r\n` : `${stuffed}\r\n.\r\n`);
		const result = await conn.readReply();
		if (result.code !== 250) {
			throw new SmtpSendError(`SMTP 投递失败（${result.code}）：${result.text.slice(0, 200)}`, { code: result.code, stage: 'DATA' });
		}
		try { await conn.command('QUIT', [221]); } catch { /* 服务器先关也算成功 */ }
		// 尝试从 250 应答里提取队列 ID 作为 providerId，提取不到用本地随机 ID。
		const idMatch = result.text.match(/queued as ([A-Za-z0-9]+)/) || result.text.match(/id=([A-Za-z0-9]+)/);
		return { data: { id: idMatch ? `smtp:${idMatch[1]}` : `smtp:${crypto.randomUUID()}` } };
	};

	let timer;
	try {
		const connect = connectImpl || (await import('cloudflare:sockets')).connect;
		socket = connect(
			{ hostname: config.host, port: config.port },
			{ secureTransport, allowHalfOpen: false }
		);
		conn = new SmtpConnection(socket);
		return await Promise.race([
			run(),
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new SmtpSendError(
					`SMTP 连接超时（${TIMEOUT_MS / 1000}s）：${config.host}:${config.port}`,
					{ stage: 'CONNECT' }
				)), TIMEOUT_MS);
			})
		]);
	} catch (error) {
		// 原始错误（含应答码/服务器地址）只记日志，前端只回友好文案。
		console.error(
			`[smtp] 发送失败 host=${config.host}:${config.port} stage=${error?.smtpStage || '-'} code=${error?.smtpCode || '-'}:`,
			error?.message || error
		);
		throw new Error(friendlySmtpMessage(error));
	} finally {
		clearTimeout(timer);
		if (conn) await conn.close();
	}
}

export default { resolveSmtpConfig, sendBySmtp, friendlySmtpMessage, SMTP_FRIENDLY_MESSAGES };
