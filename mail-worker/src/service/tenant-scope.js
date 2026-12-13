import BizError from '../error/biz-error';
import orm from '../entity/orm';
import user from '../entity/user';
import perm from '../entity/perm';
import rolePerm from '../entity/role-perm';
import { and, eq, inArray } from 'drizzle-orm';
import { permConst } from '../const/entity-const';

// 租户管理员：客户购买后拿到与管理端一样的管理界面，但数据严格限定本租户。
// 隔离原则：任何非超级管理员、且属于某租户的账号，调用管理接口时都强制按
// 自己的 tenant_id 收窄范围（不论权限来自租户管理员标记还是角色），
// 后端逐接口校验，不靠前端隐藏。

// 租户管理员自动获得的管理权限（不含系统设置、角色写、租户管理）
export const TENANT_ADMIN_PERMS = [
	'user:query', 'user:add', 'user:set-pwd', 'user:set-status', 'user:set-type',
	'user:delete', 'user:reset-send', 'user:resend',
	'all-email:query', 'all-email:delete',
	'analysis:query',
	'reg-key:query', 'reg-key:add', 'reg-key:delete',
	'role:query',
	'tenant:my'
];

// 租户管理员可分配给本租户用户的角色不得包含这些权限（防提权到全局）
const UNSAFE_ROLE_PERMS = [
	'setting:query', 'setting:set',
	'role:add', 'role:set', 'role:delete',
	'tenant:query', 'tenant:my'
];

const tenantScope = {

	// 当前操作者（每次现查 DB，不信任 KV 会话里的旧 tenantId/标记）
	async actor(c) {
		const sessionUser = c.get('user');
		if (!sessionUser?.userId) {
			return { userRow: null, isSuper: false, isTenantAdmin: false, tenantId: 0, scoped: false };
		}
		const userRow = await orm(c).select().from(user).where(eq(user.userId, sessionUser.userId)).get();
		const isSuper = !!userRow && userRow.email === c.env.admin;
		const tenantId = userRow?.tenantId || 0;
		return {
			userRow,
			isSuper,
			isTenantAdmin: !!userRow?.isTenantAdmin && tenantId > 0 && !isSuper,
			tenantId,
			// scoped = 管理接口必须收窄到本租户
			scoped: !isSuper && tenantId > 0
		};
	},

	// 校验目标用户在操作者范围内，返回目标行
	async assertUser(c, actor, targetUserId) {
		const target = await orm(c).select().from(user).where(eq(user.userId, Number(targetUserId))).get();
		if (!target) {
			throw new BizError('用户不存在');
		}
		if (actor.scoped) {
			if (target.email === c.env.admin || target.tenantId !== actor.tenantId) {
				throw new BizError('无权操作其他租户的用户', 403);
			}
		}
		return target;
	},

	async assertUsers(c, actor, targetUserIds) {
		const ids = [...new Set((targetUserIds || []).map(Number).filter(Boolean))];
		if (!actor.scoped || ids.length === 0) {
			return ids;
		}
		// 允许注销自己（my/delete 走同一删除路径）
		if (ids.length === 1 && ids[0] === actor.userRow.userId) {
			return ids;
		}
		const rows = await orm(c).select({ userId: user.userId, tenantId: user.tenantId, email: user.email })
			.from(user).where(inArray(user.userId, ids)).all();
		if (rows.length !== ids.length || rows.some(r => r.tenantId !== actor.tenantId || r.email === c.env.admin)) {
			throw new BizError('无权操作其他租户的用户', 403);
		}
		return ids;
	},

	// 租户管理员分配角色时，角色不得含全局危险权限
	async assertSafeRole(c, actor, roleId) {
		if (!actor.scoped || !roleId) {
			return;
		}
		const rows = await orm(c).select({ permKey: perm.permKey }).from(rolePerm)
			.leftJoin(perm, eq(perm.permId, rolePerm.permId))
			.where(and(eq(rolePerm.roleId, Number(roleId)), eq(perm.type, permConst.type.BUTTON))).all();
		const bad = rows.map(r => r.permKey).filter(k => UNSAFE_ROLE_PERMS.includes(k));
		if (bad.length) {
			throw new BizError('租户管理员不能分配包含系统设置/角色管理权限的角色', 403);
		}
	}
};

export default tenantScope;
