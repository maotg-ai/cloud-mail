// 自建 SMTP 中继发信（smtp-relay 测试分支）：收信仍走 CF Email Routing，
// 发信经 cloudflare:sockets 直连自建服务器的提交端口（465 隐式 TLS / 587 STARTTLS）。
// MIME 组装复用 forward-mime，与 CF 转发路径共用同一套信头/附件处理。
import forwardMime from '../utils/forward-mime';

const TIMEOUT_MS = 30000;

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
			if (done) throw new Error('SMTP 连接被服务器关闭');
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

	async command(line, expectCodes) {
		await this.writer.write(new TextEncoder().encode(line + '\r\n'));
		const reply = await this.readReply();
		if (expectCodes && !expectCodes.includes(reply.code)) {
			const shown = line.split(' ')[0];
			throw new Error(`SMTP ${shown} 失败（${reply.code}）：${reply.text.slice(0, 200)}`);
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
	const reply = await conn.command(`EHLO ${localName}`, [250]);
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
		await conn.command(`AUTH PLAIN ${b64(`\0${config.username}\0${config.password}`)}`, [235]);
	} else if (mechanisms.includes('LOGIN')) {
		await conn.command('AUTH LOGIN', [334]);
		await conn.command(b64(config.username), [334]);
		await conn.command(b64(config.password), [235]);
	} else {
		throw new Error(`SMTP 服务器不支持 AUTH PLAIN/LOGIN（通告：${mechanisms.join(',') || '无'}）`);
	}
}

// 发送一封邮件。params 与 email-service 的 sendParams 同构，attachments 需已转成
// { filename, type, content(ArrayBuffer), disposition, contentId }（toCloudflareAttachments 的产物）。
// connectImpl 可注入，便于本地 mock 测试；生产走 cloudflare:sockets。
export async function sendBySmtp(config, params, connectImpl) {
	const connect = connectImpl || (await import('cloudflare:sockets')).connect;
	const secureTransport = config.tls === 'tls' ? 'on' : config.tls === 'starttls' ? 'starttls' : 'off';
	let socket = connect(
		{ hostname: config.host, port: config.port },
		{ secureTransport, allowHalfOpen: false }
	);
	let conn = new SmtpConnection(socket);
	const localName = (params.accountEmail || '').split('@')[1] || 'localhost';

	const run = async () => {
		const greeting = await conn.readReply();
		if (greeting.code !== 220) {
			throw new Error(`SMTP 服务器拒绝连接（${greeting.code}）：${greeting.text.slice(0, 200)}`);
		}
		let extensions = await ehlo(conn, localName);

		if (config.tls === 'starttls') {
			if (!extensions.some(item => item === 'STARTTLS')) {
				throw new Error('SMTP 服务器未通告 STARTTLS，请改用 465 隐式 TLS 或检查服务器配置');
			}
			await conn.command('STARTTLS', [220]);
			// 升级后旧 reader/writer 失效，换新 socket 重新包装。
			conn.reader.releaseLock();
			conn.writer.releaseLock();
			socket = socket.startTls();
			conn = new SmtpConnection(socket);
			extensions = await ehlo(conn, localName);
		}

		await authenticate(conn, config, extensions);

		await conn.command(`MAIL FROM:<${params.accountEmail}>`, [250]);
		const recipients = [...(params.receiveEmail || []), ...(params.ccEmail || []), ...(params.bccEmail || [])];
		for (const address of recipients) {
			await conn.command(`RCPT TO:<${address}>`, [250, 251]);
		}
		await conn.command('DATA', [354]);
		const mime = forwardMime.build(params);
		// dot-stuffing：行首的 . 再加一个 .，结尾补 <CRLF>.<CRLF>
		const stuffed = mime.replace(/\r\n\./g, '\r\n..');
		await conn.writeRaw(stuffed.endsWith('\r\n') ? `${stuffed}.\r\n` : `${stuffed}\r\n.\r\n`);
		const result = await conn.readReply();
		if (result.code !== 250) {
			throw new Error(`SMTP 投递失败（${result.code}）：${result.text.slice(0, 200)}`);
		}
		try { await conn.command('QUIT', [221]); } catch { /* 服务器先关也算成功 */ }
		// 尝试从 250 应答里提取队列 ID 作为 providerId，提取不到用本地随机 ID。
		const idMatch = result.text.match(/queued as ([A-Za-z0-9]+)/) || result.text.match(/id=([A-Za-z0-9]+)/);
		return { data: { id: idMatch ? `smtp:${idMatch[1]}` : `smtp:${crypto.randomUUID()}` } };
	};

	let timer;
	try {
		return await Promise.race([
			run(),
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(`SMTP 连接超时（${TIMEOUT_MS / 1000}s）：${config.host}:${config.port}`)), TIMEOUT_MS);
			})
		]);
	} finally {
		clearTimeout(timer);
		await conn.close();
	}
}

export default { resolveSmtpConfig, sendBySmtp };
