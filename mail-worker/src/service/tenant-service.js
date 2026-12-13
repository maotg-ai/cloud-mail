import BizError from '../error/biz-error';
import orm from '../entity/orm';
import tenant from '../entity/tenant';
import user from '../entity/user';
import account from '../entity/account';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { isDel } from '../const/entity-const';
import { toUtc } from '../utils/date-uitil';
import { maskToken, normalizeResendToken } from '../utils/token-mask';
import tenantScope from './tenant-scope';
import emailUtils from '../utils/email-utils';

// 多租户（客户交付版）：一个租户 = 一个客户域名 + 品牌 + 配额。
// 本 service 只依赖 entity/orm，避免与 login/account/setting service 循环引用。

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function normalizeDomain(domain) {
	return String(domain || '').trim().toLowerCase().replace(/^@/, '');
}

function normalizeParams(params = {}) {
	const name = String(params.name || '').trim();
	const domain = normalizeDomain(params.domain);
	const brandTitle = String(params.brandTitle || '').trim();
	const brandColor = String(params.brandColor || '').trim();
	const maxUsers = Math.max(0, parseInt(params.maxUsers) || 0);
	const maxAccounts = Math.max(0, parseInt(params.maxAccounts) || 0);
	const expireTime = params.expireTime ? String(params.expireTime).trim() : null;
	const status = Number(params.status) === 0 ? 0 : 1;

	if (!name) {
		throw new BizError('租户名称不能为空');
	}
	if (!DOMAIN_RE.test(domain)) {
		throw new BizError('租户域名格式不正确');
	}
	if (brandColor && !COLOR_RE.test(brandColor)) {
		throw new BizError('品牌色格式不正确，应为 #RRGGBB');
	}
	if (expireTime && !toUtc(expireTime).isValid()) {
		throw new BizError('到期时间格式不正确');
	}

	return { name, domain, brandTitle, brandColor, maxUsers, maxAccounts, expireTime, status };
}

// 对外返回的租户行：去掉完整 resend_token，只留是否已配置 + 掩码
function publicRow(row) {
	if (!row) return row;
	const { resendToken, ...rest } = row;
	return { ...rest, resendConfigured: !!String(resendToken || '').trim(), resendMask: maskToken(resendToken) };
}

const tenantService = {

	async list(c) {
		const rows = await orm(c).select().from(tenant).orderBy(asc(tenant.tenantId)).all();
		if (!rows.length) {
			return rows;
		}
		const [userCounts, accountCounts] = await Promise.all([
			orm(c).select({ tenantId: user.tenantId, num: count() }).from(user)
				.where(eq(user.isDel, isDel.NORMAL)).groupBy(user.tenantId).all(),
			orm(c).select({ tenantId: user.tenantId, num: count() }).from(account)
				.innerJoin(user, eq(account.userId, user.userId))
				.where(and(eq(account.isDel, isDel.NORMAL), eq(user.isDel, isDel.NORMAL)))
				.groupBy(user.tenantId).all()
		]);
		const adminRows = await orm(c).select({ tenantId: user.tenantId, email: user.email }).from(user)
			.where(and(eq(user.isTenantAdmin, 1), eq(user.isDel, isDel.NORMAL))).all();
		const userMap = Object.fromEntries(userCounts.map(r => [r.tenantId, r.num]));
		const accountMap = Object.fromEntries(accountCounts.map(r => [r.tenantId, r.num]));
		for (const row of rows) {
			row.userCount = userMap[row.tenantId] || 0;
			row.accountCount = accountMap[row.tenantId] || 0;
			row.expired = this.isExpired(row);
			row.admins = adminRows.filter(r => r.tenantId === row.tenantId).map(r => r.email);
		}
		return rows.map(publicRow);
	},

	async add(c, params) {
		const data = normalizeParams(params);
		const exist = await this.selectByDomain(c, data.domain);
		if (exist) {
			throw new BizError('该域名已被其他租户使用');
		}
		// 租户共享 Resend Key：新建时传了就存（空字符串 = 未配置）
		const resendToken = normalizeResendToken(params.resendToken);
		if (resendToken === null) {
			throw new BizError('Resend API Key 格式不正确');
		}
		const row = await orm(c).insert(tenant).values({ ...data, resendToken }).returning().get();
		await this.assignAdminByEmail(c, row, params.adminEmail);
		const result = publicRow(row);
		result.admins = await this.adminEmails(c, row.tenantId);
		return result;
	},

	async update(c, params) {
		const tenantId = Number(params.tenantId);
		if (!tenantId) {
			throw new BizError('租户不存在');
		}
		const exist = await this.selectById(c, tenantId);
		if (!exist) {
			throw new BizError('租户不存在');
		}
		const data = normalizeParams(params);
		const domainOwner = await this.selectByDomain(c, data.domain);
		if (domainOwner && domainOwner.tenantId !== tenantId) {
			throw new BizError('该域名已被其他租户使用');
		}
		// resendToken 语义：不传 = 不改；传空字符串 = 清除；传非空 = 覆盖
		if (Object.prototype.hasOwnProperty.call(params, 'resendToken')) {
			const resendToken = normalizeResendToken(params.resendToken);
			if (resendToken === null) {
				throw new BizError('Resend API Key 格式不正确');
			}
			data.resendToken = resendToken;
		}
		await orm(c).update(tenant).set(data).where(eq(tenant.tenantId, tenantId)).run();
		const updated = await this.selectById(c, tenantId);
		await this.assignAdminByEmail(c, updated, params.adminEmail);
		const result = publicRow(updated);
		result.admins = await this.adminEmails(c, tenantId);
		return result;
	},

	// 超级管理员在租户弹窗指定管理员邮箱：用户须已存在且域名与租户一致，
	// 未归租户的同域名用户自动归入；已属其他租户则拒绝。
	async assignAdminByEmail(c, tenantRow, adminEmail) {
		const email = String(adminEmail || '').trim();
		if (!email) return;
		if (emailUtils.getDomain(email).toLowerCase() !== normalizeDomain(tenantRow.domain)) {
			throw new BizError(`租户管理员邮箱必须是 @${tenantRow.domain} 域名下已注册的用户`);
		}
		const userRow = await orm(c).select().from(user)
			.where(sql`${user.email} COLLATE NOCASE = ${email}`).get();
		if (!userRow || userRow.isDel === isDel.DELETE) {
			throw new BizError('租户管理员用户不存在，请先在用户列表创建该用户');
		}
		if (userRow.tenantId && userRow.tenantId !== tenantRow.tenantId) {
			throw new BizError('该用户已属于其他租户');
		}
		await orm(c).update(user).set({ tenantId: tenantRow.tenantId, isTenantAdmin: 1 })
			.where(eq(user.userId, userRow.userId)).run();
	},

	// 租户管理员查看自己的租户（受限版，不含完整 Key）
	async getMy(c) {
		const actor = await tenantScope.actor(c);
		if (!actor.isTenantAdmin) {
			throw new BizError('只有租户管理员可以查看租户设置', 403);
		}
		const row = await this.selectById(c, actor.tenantId);
		if (!row) throw new BizError('租户不存在');
		return { ...publicRow(row), expired: this.isExpired(row) };
	},

	// 租户管理员只能改品牌名/品牌色/共享 Resend Key，不能改域名/配额/到期/状态
	async updateMy(c, params = {}) {
		const actor = await tenantScope.actor(c);
		if (!actor.isTenantAdmin) {
			throw new BizError('只有租户管理员可以修改租户设置', 403);
		}
		const brandTitle = String(params.brandTitle || '').trim();
		const brandColor = String(params.brandColor || '').trim();
		if (brandColor && !COLOR_RE.test(brandColor)) {
			throw new BizError('品牌色格式不正确，应为 #RRGGBB');
		}
		const data = { brandTitle, brandColor };
		if (Object.prototype.hasOwnProperty.call(params, 'resendToken')) {
			const resendToken = normalizeResendToken(params.resendToken);
			if (resendToken === null) {
				throw new BizError('Resend API Key 格式不正确');
			}
			data.resendToken = resendToken;
		}
		await orm(c).update(tenant).set(data).where(eq(tenant.tenantId, actor.tenantId)).run();
		return this.getMy(c);
	},

	async delete(c, params) {
		const tenantId = Number(params.tenantId);
		const exist = await this.selectById(c, tenantId);
		if (!exist) {
			throw new BizError('租户不存在');
		}
		const userCount = await this.countUsers(c, tenantId);
		if (userCount > 0) {
			throw new BizError(`该租户下还有 ${userCount} 个用户，请先删除或迁移用户后再删除租户`);
		}
		// 已删除用户残留的 tenant_id 一并清掉，避免悬空引用
		await orm(c).update(user).set({ tenantId: 0 }).where(eq(user.tenantId, tenantId)).run();
		await orm(c).delete(tenant).where(eq(tenant.tenantId, tenantId)).run();
	},

	async adminEmails(c, tenantId) {
		const rows = await orm(c).select({ email: user.email }).from(user)
			.where(and(eq(user.tenantId, tenantId), eq(user.isTenantAdmin, 1), eq(user.isDel, isDel.NORMAL))).all();
		return rows.map(r => r.email);
	},

	selectById(c, tenantId) {
		if (!tenantId) {
			return null;
		}
		return orm(c).select().from(tenant).where(eq(tenant.tenantId, tenantId)).get();
	},

	selectByDomain(c, domain) {
		const normalized = normalizeDomain(domain);
		if (!normalized) {
			return null;
		}
		return orm(c).select().from(tenant)
			.where(sql`${tenant.domain} COLLATE NOCASE = ${normalized}`).get();
	},

	// 按访问 Host 匹配租户：host == domain 或以 .domain 结尾，取最长域名匹配
	async matchByHost(c, host) {
		const hostname = String(host || '').trim().toLowerCase().split(':')[0];
		if (!hostname) {
			return null;
		}
		const rows = await orm(c).select().from(tenant).all();
		let matched = null;
		for (const row of rows) {
			const domain = normalizeDomain(row.domain);
			if (hostname === domain || hostname.endsWith('.' + domain)) {
				if (!matched || domain.length > normalizeDomain(matched.domain).length) {
					matched = row;
				}
			}
		}
		return matched;
	},

	// 所有启用租户的域名（登录/注册页域名下拉用）
	async enabledDomains(c) {
		const rows = await orm(c).select({ domain: tenant.domain }).from(tenant)
			.where(eq(tenant.status, 1)).orderBy(asc(tenant.tenantId)).all();
		return rows.map(row => normalizeDomain(row.domain)).filter(Boolean);
	},

	isExpired(row) {
		return !!(row?.expireTime && !toUtc(row.expireTime).isAfter(toUtc()));
	},

	// 租户可用性校验：停用/过期直接抛中文错误
	assertUsable(row) {
		if (!row) {
			return;
		}
		if (row.status !== 1) {
			throw new BizError('该域名所属租户已停用，请联系管理员');
		}
		if (this.isExpired(row)) {
			throw new BizError('该域名所属租户已过期，请联系管理员续费');
		}
	},

	async countUsers(c, tenantId) {
		const { num } = await orm(c).select({ num: count() }).from(user)
			.where(and(eq(user.tenantId, tenantId), eq(user.isDel, isDel.NORMAL))).get();
		return num;
	},

	async countAccounts(c, tenantId) {
		const { num } = await orm(c).select({ num: count() }).from(account)
			.innerJoin(user, eq(account.userId, user.userId))
			.where(and(
				eq(user.tenantId, tenantId),
				eq(account.isDel, isDel.NORMAL),
				eq(user.isDel, isDel.NORMAL)
			)).get();
		return num;
	},

	// 注册校验：返回匹配到的租户（无匹配返回 null，走原有逻辑）
	async checkRegister(c, domain) {
		const row = await this.selectByDomain(c, domain);
		if (!row) {
			return null;
		}
		this.assertUsable(row);
		if (row.maxUsers > 0) {
			const userCount = await this.countUsers(c, row.tenantId);
			if (userCount >= row.maxUsers) {
				throw new BizError('该租户用户数量已达上限，请联系管理员');
			}
		}
		return row;
	},

	// 添加邮箱账号校验：用户属租户时，域名/配额/状态都要过
	async checkAddAccount(c, userRow, emailDomain) {
		if (!userRow?.tenantId) {
			return null;
		}
		const row = await this.selectById(c, userRow.tenantId);
		if (!row) {
			return null;
		}
		this.assertUsable(row);
		if (normalizeDomain(emailDomain) !== normalizeDomain(row.domain)) {
			throw new BizError(`租户用户只能添加 @${row.domain} 域名下的邮箱`);
		}
		if (row.maxAccounts > 0) {
			const accountCount = await this.countAccounts(c, row.tenantId);
			if (accountCount >= row.maxAccounts) {
				throw new BizError('该租户邮箱数量已达上限，请联系管理员');
			}
		}
		return row;
	},

	// 登录校验：非超级管理员且所属租户停用/过期则拒绝
	async checkLogin(c, userRow) {
		if (!userRow?.tenantId || userRow.email === c.env.admin) {
			return;
		}
		const row = await this.selectById(c, userRow.tenantId);
		if (row) {
			this.assertUsable(row);
		}
	}
};

export default tenantService;
