import orm from '../entity/orm';
import regKey from '../entity/reg-key';
import { inArray, like, eq, desc, sql, or, and, gt } from 'drizzle-orm';
import roleService from './role-service';
import BizError from '../error/biz-error';
import { toUtc } from '../utils/date-uitil';
import userService from './user-service';
import { t } from '../i18n/i18n.js';
import tenantScope from './tenant-scope';
import user from '../entity/user';

const regKeyService = {

	async add(c, params, userId) {

		let {code,roleId,count,expireTime} = params;

		if (!code) {
			throw new BizError(t('emptyRegKey'));
		}

		if (!count) {
			throw new BizError(t('emptyRegKey'));
		}

		if (!expireTime) {
			throw new BizError(t('emptyRegKeyExpire'));
		}

		const regKeyRow = await orm(c).select().from(regKey).where(eq(regKey.code, code)).get();

		if (regKeyRow) {
			throw new BizError(t('isExistRegKye'));
		}

		const roleRow = await roleService.selectById(c, roleId);
		if (!roleRow) {
			throw new BizError(t('roleNotExist'));
		}
		await tenantScope.assertSafeRole(c, await tenantScope.actor(c), roleId);

		const expireUtc = toUtc(expireTime)
		if (!expireUtc.isValid()) {
			throw new BizError(t('emptyRegKeyExpire'));
		}
		expireTime = expireUtc.format('YYYY-MM-DD HH:mm:ss')

		await orm(c).insert(regKey).values({code,roleId,count,userId,expireTime}).run();
	},

	async delete(c, params) {
		let {regKeyIds} = params;
		regKeyIds = String(regKeyIds).split(',').map(id => Number(id)).filter(Boolean);
		const actor = await tenantScope.actor(c);
		if (actor.scoped) {
			await orm(c).delete(regKey).where(and(inArray(regKey.regKeyId,regKeyIds), eq(regKey.userId, actor.userRow.userId))).run();
			return;
		}
		await orm(c).delete(regKey).where(inArray(regKey.regKeyId,regKeyIds)).run();
	},

	async clearNotUse(c) {
		const now = toUtc().format('YYYY-MM-DD HH:mm:ss')
		const actor = await tenantScope.actor(c);
		const cond = or(eq(regKey.count, 0), sql`datetime(${regKey.expireTime}) <= datetime(${now})`);
		await orm(c).delete(regKey).where(actor.scoped ? and(cond, eq(regKey.userId, actor.userRow.userId)) : cond).run();
	},

	selectByCode(c, code) {
		return orm(c).select().from(regKey).where(eq(regKey.code, code)).get();
	},

	async list(c, params) {

		const {code} = params
		const actor = await tenantScope.actor(c);
		const conditions = [];
		if (actor.scoped) conditions.push(eq(regKey.userId, actor.userRow.userId));
		if (code) conditions.push(like(regKey.code, `${code}%`));
		let query = orm(c).select().from(regKey)
		if (conditions.length) {
			query = query.where(conditions.length > 1 ? and(...conditions) : conditions[0])
		}

		const regKeyList = await query.orderBy(desc(regKey.regKeyId)).all();
		const roleList = await roleService.roleSelectUse(c);

		const now = toUtc()

		regKeyList.forEach(regKeyRow => {

			const index = roleList.findIndex(roleRow => roleRow.roleId === regKeyRow.roleId)
			regKeyRow.roleName = index > -1 ? roleList[index].name : ''

			const expireTime = toUtc(regKeyRow.expireTime);

			if (!expireTime.isAfter(now)) {
				regKeyRow.expireTime = null
			}
		})

		return regKeyList;
	},

	async consumeCount(c, code) {
		const rows = await orm(c).update(regKey)
			.set({ count: sql`${regKey.count} - 1` })
			.where(and(eq(regKey.code, code), gt(regKey.count, 0)))
			.returning({ regKeyId: regKey.regKeyId });
		return rows.length > 0;
	},

	async restoreCount(c, code) {
		await orm(c).update(regKey)
			.set({ count: sql`${regKey.count} + 1` })
			.where(eq(regKey.code, code))
			.run();
	},

	async history(c, params) {
		const { regKeyId } = params;
		const actor = await tenantScope.actor(c);
		if (actor.scoped) {
			const keyRow = await orm(c).select().from(regKey).where(eq(regKey.regKeyId, regKeyId)).get();
			if (!keyRow || keyRow.userId !== actor.userRow.userId) {
				throw new BizError('无权查看其他租户的注册码', 403);
			}
			const rows = await userService.listByRegKeyId(c, regKeyId);
			const tenantEmails = await orm(c).select({ email: user.email }).from(user)
				.where(eq(user.tenantId, actor.tenantId)).all();
			const allowed = new Set(tenantEmails.map(r => r.email.toLowerCase()));
			return rows.filter(r => allowed.has(String(r.email).toLowerCase()));
		}
		return userService.listByRegKeyId(c, regKeyId);
	}
}

export default regKeyService;
