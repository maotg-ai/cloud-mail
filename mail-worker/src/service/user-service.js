import BizError from '../error/biz-error';
import accountService from './account-service';
import orm from '../entity/orm';
import user from '../entity/user';
import account from '../entity/account';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { emailConst, isDel, roleConst, settingConst, userConst } from '../const/entity-const';
import kvConst from '../const/kv-const';
import KvConst from '../const/kv-const';
import cryptoUtils from '../utils/crypto-utils';
import emailService from './email-service';
import dayjs from 'dayjs';
import permService from './perm-service';
import roleService from './role-service';
import emailUtils from '../utils/email-utils';
import saltHashUtils from '../utils/crypto-utils';
import constant from '../const/constant';
import { t } from '../i18n/i18n'
import reqUtils from '../utils/req-utils';
import {oauth} from "../entity/oauth";
import oauthService from "./oauth-service";
import settingService from './setting-service';
import starService from './star-service';
import userContext from '../security/user-context';
import tenant from '../entity/tenant';
import tenantService from './tenant-service';
import { maskToken, normalizeResendToken } from '../utils/token-mask';
import tenantScope from './tenant-scope';

const userService = {

	async loginUserInfo(c, userId) {

		const userRow = await userService.selectById(c, userId);

		if (!userRow) {
			throw new BizError(t('authExpired'), 401);
		}

		const [account, roleRow, permKeys] = await Promise.all([
			accountService.selectByEmailIncludeDel(c, userRow.email),
			roleService.selectById(c, userRow.type),
			userRow.email === c.env.admin ? Promise.resolve(['*']) : permService.userPermKeys(c, userId)
		]);

		const user = {};
		user.userId = userRow.userId;
		user.sendCount = userRow.sendCount;
		user.email = userRow.email;
		user.account = account;
		user.name = account.name;
		user.permKeys = permKeys;
		user.role = roleRow;
		user.type = userRow.type;
		user.tenantId = userRow.tenantId || 0;
		user.isTenantAdmin = !!(userRow.isTenantAdmin && userRow.tenantId);
		if (userRow.tenantId) {
			const tenantRow = await tenantService.selectById(c, userRow.tenantId);
			user.tenantName = tenantRow?.name || '';
			user.tenantDomain = tenantRow?.domain || '';
		}

		if (c.env.admin === userRow.email) {
			user.role = constant.ADMIN_ROLE
			user.type = 0;
		}

		return user;
	},


	async getMyResend(c, userId) {
		const userRow = await this.selectById(c, userId);
		if (!userRow) {
			throw new BizError(t('authExpired'), 401);
		}
		let tenantConfigured = false;
		let tenantMask = '';
		if (userRow.tenantId) {
			const tenantRow = await tenantService.selectById(c, userRow.tenantId);
			tenantConfigured = !!String(tenantRow?.resendToken || '').trim();
			tenantMask = maskToken(tenantRow?.resendToken);
		}
		return {
			configured: !!String(userRow.resendToken || '').trim(),
			mask: maskToken(userRow.resendToken),
			tenantConfigured,
			tenantMask
		};
	},

	// 超级管理员给指定用户设置/清除个人 Resend Key（权限在 security 层限定，仅 env.admin 可达）
	async setUserResend(c, params) {
		const userId = Number(params?.userId);
		if (!userId) {
			throw new BizError('缺少 userId');
		}
		const actor = await tenantScope.actor(c);
		const userRow = await tenantScope.assertUser(c, actor, userId);
		const resendToken = normalizeResendToken(params?.resendToken);
		if (resendToken === null) {
			throw new BizError('Resend API Key 格式不正确');
		}
		await orm(c).update(user).set({ resendToken }).where(eq(user.userId, userId)).run();
		return {
			userId,
			resendConfigured: !!resendToken,
			resendMask: maskToken(resendToken)
		};
	},

	// 保存/清除自己的 Resend Key：传空字符串 = 清除（回落到租户/系统共享配置）
	async setMyResend(c, params, userId) {
		const resendToken = normalizeResendToken(params?.resendToken);
		if (resendToken === null) {
			throw new BizError('Resend API Key 格式不正确');
		}
		await orm(c).update(user).set({ resendToken }).where(eq(user.userId, userId)).run();
		return this.getMyResend(c, userId);
	},

	async resetPassword(c, params, userId) {

		const { password } = params;

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}
		const { salt, hash } = await cryptoUtils.hashPassword(password);
		await orm(c).update(user).set({ password: hash, salt: salt }).where(eq(user.userId, userId)).run();

		// 个人设置改密：会话列表只留当前 uuid，其它设备下线。管理员改别人密码不走这里。
		if (userContext.getUserId(c) !== userId) {
			return;
		}

		const sessionToken = await userContext.getToken(c);
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		if (!authInfo) {
			return;
		}
		authInfo.tokens = sessionToken ? [sessionToken] : [];
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	},

	selectByEmail(c, email) {
		return orm(c).select().from(user).where(
			and(
				sql`${user.email} COLLATE NOCASE = ${email}`,
				eq(user.isDel, isDel.NORMAL)))
			.get();
	},

	async insert(c, params) {
		const { userId } = await orm(c).insert(user).values({ ...params }).returning().get();
		return userId;
	},

	selectByEmailIncludeDel(c, email) {
		return orm(c).select().from(user).where(sql`${user.email} COLLATE NOCASE = ${email}`).get();
	},

	selectByIdIncludeDel(c, userId) {
		return orm(c).select().from(user).where(eq(user.userId, userId)).get();
	},

	selectById(c, userId) {
		return orm(c).select().from(user).where(
			and(
				eq(user.userId, userId),
				eq(user.isDel, isDel.NORMAL)))
			.get();
	},

	async delete(c, userId) {
		const { syncDelete } = await settingService.query(c);
		if (syncDelete === settingConst.syncDelete.OPEN) {
			await this.physicsDelete(c, { userIds: String(userId) });
			await c.env.kv.delete(kvConst.AUTH_INFO + userId)
			return;
		}
		await orm(c).update(user).set({ isDel: isDel.DELETE }).where(eq(user.userId, userId)).run();
		await c.env.kv.delete(kvConst.AUTH_INFO + userId)
	},

	async physicsDelete(c, params) {
		let { userIds } = params;
		userIds = String(userIds).split(',').map(Number).filter(Boolean);
		const actor = await tenantScope.actor(c);
		await tenantScope.assertUsers(c, actor, userIds);
		await starService.removeByUserIds(c, userIds);
		await accountService.physicsDeleteByUserIds(c, userIds);
		await oauthService.deleteByUserIds(c, userIds);
		await orm(c).delete(user).where(inArray(user.userId, userIds)).run();
	},

	async list(c, params) {

		let { num, size, email, timeSort, status } = params;

		size = Number(size);
		num = Number(num);
		timeSort = Number(timeSort);
		params.isDel = Number(params.isDel);

		if (isNaN(size)) {
			size = 50;
		}

		if (isNaN(num)) {
			num = 1;
		}

		if (size > 50) {
			size = 50;
		}

		num = (num - 1) * size;

		const conditions = [];

		if (status > -1) {
			conditions.push(eq(user.status, status));
			conditions.push(eq(user.isDel, isDel.NORMAL));
		}


		if (email) {
			conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${email + '%'}`);
		}


		if (params.isDel) {
			conditions.push(eq(user.isDel, params.isDel));
		}

		const actor = await tenantScope.actor(c);
		if (actor.scoped) {
			// 租户管理员只能看本租户用户（忽略前端传的 tenantId）
			conditions.push(eq(user.tenantId, actor.tenantId));
		} else {
			const tenantId = Number(params.tenantId);
			if (Number.isInteger(tenantId) && tenantId >= 0 && params.tenantId !== undefined && params.tenantId !== '') {
				conditions.push(eq(user.tenantId, tenantId));
			}
		}


		const query = orm(c).select({
			...user,
			username: oauth.username,
			trustLevel: oauth.trustLevel,
			avatar: oauth.avatar,
			name: oauth.name,
			platform: oauth.platform,
			tenantName: tenant.name
		}).from(user).leftJoin(oauth, eq(oauth.userId, user.userId))
			.leftJoin(tenant, eq(tenant.tenantId, user.tenantId))
			.where(and(...conditions));


		if (timeSort) {
			query.orderBy(asc(user.userId));
		} else {
			query.orderBy(desc(user.userId));
		}

		const list = await query.limit(size).offset(num);

		const { total } = await orm(c)
			.select({ total: count() })
			.from(user)
			.where(and(...conditions)).get();
		const userIds = list.map(user => user.userId);

		const types = [...new Set(list.map(user => user.type))];

		const [emailCounts, delEmailCounts, sendCounts, delSendCounts, accountCounts, delAccountCounts, roleList] = await Promise.all([
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.RECEIVE),
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.RECEIVE, isDel.DELETE),
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.SEND),
			emailService.selectUserEmailCountList(c, userIds, emailConst.type.SEND, isDel.DELETE),
			accountService.selectUserAccountCountList(c, userIds),
			accountService.selectUserAccountCountList(c, userIds, isDel.DELETE),
			roleService.selectByIdsHasPermKey(c, types,'email:send')
		]);

		const receiveMap = Object.fromEntries(emailCounts.map(item => [item.userId, item.count]));
		const sendMap = Object.fromEntries(sendCounts.map(item => [item.userId, item.count]));
		const accountMap = Object.fromEntries(accountCounts.map(item => [item.userId, item.count]));

		const delReceiveMap = Object.fromEntries(delEmailCounts.map(item => [item.userId, item.count]));
		const delSendMap = Object.fromEntries(delSendCounts.map(item => [item.userId, item.count]));
		const delAccountMap = Object.fromEntries(delAccountCounts.map(item => [item.userId, item.count]));

		for (const user of list) {

			const userId = user.userId;
			user.resendConfigured = !!String(user.resendToken || '').trim();
			user.resendMask = maskToken(user.resendToken);
			delete user.resendToken;
			delete user.password;
			delete user.salt;

			user.receiveEmailCount = receiveMap[userId] || 0;
			user.sendEmailCount = sendMap[userId] || 0;
			user.accountCount = accountMap[userId] || 0;

			user.delReceiveEmailCount = delReceiveMap[userId] || 0;
			user.delSendEmailCount = delSendMap[userId] || 0;
			user.delAccountCount = delAccountMap[userId] || 0;

			const roleIndex = roleList.findIndex(roleRow => user.type === roleRow.roleId);
			let sendAction = {};

			if (roleIndex > -1) {
				sendAction.sendType = roleList[roleIndex].sendType;
				sendAction.sendCount = roleList[roleIndex].sendCount;
				sendAction.hasPerm = true;
			} else {
				sendAction.hasPerm = false;
			}

			if (user.email === c.env.admin) {
				sendAction.sendType = constant.ADMIN_ROLE.sendType;
				sendAction.sendCount = constant.ADMIN_ROLE.sendCount;
				sendAction.hasPerm = true;
				user.type = 0
			}

			user.sendAction = sendAction;
		}

		return { list, total };
	},

	async updateUserInfo(c, userId, recordCreateIp = false) {



		const activeIp = reqUtils.getIp(c);

		const {os, browser, device} = reqUtils.getUserAgent(c);

		const params = {
			os,
			browser,
			device,
			activeIp,
			activeTime: dayjs().format('YYYY-MM-DD HH:mm:ss')
		};

		if (recordCreateIp) {
			params.createIp = activeIp;
		}

		await orm(c)
			.update(user)
			.set(params)
			.where(eq(user.userId, userId))
			.run();
	},

	async setPwd(c, params) {

		const { password, userId } = params;
		await tenantScope.assertUser(c, await tenantScope.actor(c), userId);
		await this.resetPassword(c, { password }, userId);
		await c.env.kv.delete(KvConst.AUTH_INFO + userId);
	},

	async setStatus(c, params) {

		const { status, userId } = params;
		const actor = await tenantScope.actor(c);
		await tenantScope.assertUser(c, actor, userId);
		if (actor.scoped && Number(userId) === actor.userRow.userId) {
			throw new BizError('不能禁用自己的账号', 403);
		}

		await orm(c)
			.update(user)
			.set({ status })
			.where(eq(user.userId, userId))
			.run();

		if (status === userConst.status.BAN) {
			await c.env.kv.delete(KvConst.AUTH_INFO + userId);
		}
	},

	async setType(c, params) {

		const { type, userId } = params;
		const actor = await tenantScope.actor(c);
		await tenantScope.assertUser(c, actor, userId);
		await tenantScope.assertSafeRole(c, actor, type);

		const roleRow = await roleService.selectById(c, type);

		if (!roleRow) {
			throw new BizError(t('roleNotExist'));
		}

		await orm(c)
			.update(user)
			.set({ type })
			.where(eq(user.userId, userId))
			.run();

	},

	async incrUserSendCount(c, quantity, userId) {
		await orm(c).update(user).set({
			sendCount: sql`${user.sendCount}
	  +
	  ${quantity}`
		}).where(eq(user.userId, userId)).run();
	},

	async updateAllUserType(c, type, curType) {
		await orm(c)
			.update(user)
			.set({ type })
			.where(eq(user.type, curType))
			.run();
	},

	async initAdmin(c) {
		const email = c.env.admin;
		const password = c.env.password;

		if (!email || !password) {
			return;
		}

		const exist = await userService.selectByEmailIncludeDel(c, email);
		if (exist) {
			return;
		}

		const role = await roleService.selectDefaultRole(c);
		const { salt, hash } = await cryptoUtils.hashPassword(password);
		const ip = c.req ? reqUtils.getIp(c) : 'Unknown';
		const { os, browser, device } = c.req ? reqUtils.getUserAgent(c) : { os: '', browser: '', device: 'Desktop' };
		const db = orm(c);

		// 并发初始化时，只有实际创建管理员的请求会同时创建邮箱。
		await db.batch([
			db.insert(user).values({
				email,
				type: role?.roleId || 1,
				password: hash,
				salt,
				activeTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
				createIp: ip,
				activeIp: ip,
				os,
				browser,
				device
			}).onConflictDoNothing(),
			db.insert(account).select(db.select({
				accountId: sql`NULL`,
				email: sql`${email}`,
				name: sql`${emailUtils.getName(email)}`,
				status: sql`${account.status.default}`,
				latestEmailTime: sql`NULL`,
				createTime: account.createTime.default,
				userId: sql`last_insert_rowid()`,
				allReceive: sql`${account.allReceive.default}`,
				sort: sql`${account.sort.default}`,
				isDel: sql`${account.isDel.default}`
			}).from(sql`(SELECT 1)`).where(sql`changes() = 1`))
		]);
	},

	async add(c, params) {

		let { email, type, password } = params;

		const actor = await tenantScope.actor(c);
		if (actor.scoped) {
			const tenantRow = await tenantService.selectById(c, actor.tenantId);
			tenantService.assertUsable(tenantRow);
			if (emailUtils.getDomain(email).toLowerCase() !== String(tenantRow.domain).toLowerCase()) {
				throw new BizError(`租户管理员只能添加 @${tenantRow.domain} 域名下的用户`, 403);
			}
			if (tenantRow.maxUsers > 0 && await tenantService.countUsers(c, actor.tenantId) >= tenantRow.maxUsers) {
				throw new BizError('该租户用户数量已达上限，请联系管理员');
			}
			if (type !== undefined) {
				await tenantScope.assertSafeRole(c, actor, type);
			}
		}

		const emailDomain = emailUtils.getDomain(email).toLowerCase();
		if (!c.env.domain.includes(emailDomain) && !await tenantService.selectByDomain(c, emailDomain)) {
			throw new BizError(t('notEmailDomain'));
		}

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}

		const accountRow = await accountService.selectByEmailIncludeDel(c, email);

		if (accountRow && accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if (accountRow) {
			throw new BizError(t('isRegAccount'));
		}

		let role;
		if (type === undefined) {
			role = await roleService.selectDefaultRole(c);
			type = role?.roleId;
		} else {
			role = await roleService.selectById(c, type);
		}

		if (!role) {
			throw new BizError(t('roleNotExist'));
		}

		const { salt, hash } = await saltHashUtils.hashPassword(password);

		const tenantRow = await tenantService.selectByDomain(c, emailUtils.getDomain(email));
		const userId = await userService.insert(c, { email, password: hash, salt, type, tenantId: tenantRow?.tenantId || 0 });

		await userService.updateUserInfo(c, userId, true);

		await accountService.insert(c, { userId: userId, email, type, name: emailUtils.getName(email) });
	},

	// 超级管理员设置/取消租户管理员（security 层已限定仅 env.admin 可达）
	async setTenantAdmin(c, params) {
		const userId = Number(params?.userId);
		const flag = params?.isTenantAdmin ? 1 : 0;
		const userRow = await this.selectById(c, userId);
		if (!userRow) {
			throw new BizError('用户不存在');
		}
		if (userRow.email === c.env.admin) {
			throw new BizError('超级管理员不需要租户管理员标记');
		}
		if (flag && !userRow.tenantId) {
			throw new BizError('该用户不属于任何租户，不能设为租户管理员');
		}
		await orm(c).update(user).set({ isTenantAdmin: flag }).where(eq(user.userId, userId)).run();
		return { userId, isTenantAdmin: !!flag, tenantId: userRow.tenantId };
	},

	async resetDaySendCount(c) {
		// 仅 UTC 0 点执行，便于配合每小时 cron
		if (new Date().getUTCHours() !== 0) {
			return;
		}
		const roleList = await roleService.selectByIdsAndSendType(c, 'email:send', roleConst.sendType.DAY);
		const roleIds = roleList.map(action => action.roleId);
		await orm(c).update(user).set({ sendCount: 0 }).where(inArray(user.type, roleIds)).run();
	},

	async resetSendCount(c, params) {
		await tenantScope.assertUser(c, await tenantScope.actor(c), params.userId);
		await orm(c).update(user).set({ sendCount: 0 }).where(eq(user.userId, params.userId)).run();
	},

	async restore(c, params) {
		const { userId, type } = params
		await tenantScope.assertUser(c, await tenantScope.actor(c), userId);
		await orm(c)
			.update(user)
			.set({ isDel: isDel.NORMAL })
			.where(eq(user.userId, userId))
			.run();
		const userRow = await this.selectById(c, userId);
		await accountService.restoreByEmail(c, userRow.email);

		if (type) {
			await emailService.restoreByUserId(c, userId);
			await accountService.restoreByUserId(c, userId);
		}

	},

	listByRegKeyId(c, regKeyId) {
		return orm(c)
			.select({email: user.email,createTime: user.createTime})
			.from(user)
			.where(eq(user.regKeyId, regKeyId))
			.orderBy(desc(user.userId))
			.all();
	}
};

export default userService;
