import BizError from '../error/biz-error';
import verifyUtils from '../utils/verify-utils';
import emailUtils from '../utils/email-utils';
import userService from './user-service';
import emailService from './email-service';
import orm from '../entity/orm';
import account from '../entity/account';
import { and, asc, eq, gt, inArray, count, sql, ne, or, lt, desc } from 'drizzle-orm';
import {accountConst, isDel, settingConst} from '../const/entity-const';
import settingService from './setting-service';
import turnstileService from './turnstile-service';
import roleService from './role-service';
import { t } from '../i18n/i18n';
import verifyRecordService from './verify-record-service';
import { randomPrefix } from '../utils/random-prefix';
import { v4 as uuidv4 } from 'uuid';

let groupColumnReady = false;

function normalizeGroupName(value) {
	const name = String(value ?? '').trim().slice(0, 50);
	return name;
}

const accountService = {

	// 老库补 group_name 列（幂等，每 isolate 只查一次）
	async ensureGroupColumn(c) {
		if (groupColumnReady) return;
		try {
			const { results } = await c.env.db.prepare(`PRAGMA table_info(account)`).all();
			const existing = new Set((results || []).map(row => row.name));
			if (existing.size > 0 && !existing.has('group_name')) {
				await c.env.db.prepare(`ALTER TABLE account ADD COLUMN group_name TEXT NOT NULL DEFAULT ''`).run();
			}
			if (existing.size > 0 && !existing.has('fetch_token')) {
				await c.env.db.prepare(`ALTER TABLE account ADD COLUMN fetch_token TEXT NOT NULL DEFAULT ''`).run();
			}
			groupColumnReady = true;
		} catch (e) {
			if (/duplicate column/i.test(e.message || '')) groupColumnReady = true;
		}
	},


	async add(c, params, userId) {
		await this.ensureGroupColumn(c);

		const { addEmailVerify , addEmail, manyEmail, addVerifyCount, minEmailPrefix, emailPrefixFilter } = await settingService.query(c);

		let { email, token } = params;
		const groupName = normalizeGroupName(params.groupName);


		if (!(addEmail === settingConst.addEmail.OPEN && manyEmail === settingConst.manyEmail.OPEN)) {
			throw new BizError(t('addAccountDisabled'));
		}


		if (!email) {
			throw new BizError(t('emptyEmail'));
		}

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}

		const emailDomain = emailUtils.getDomain(email).toLowerCase();
		if (!c.env.domain.includes(emailDomain)) {
			throw new BizError(t('notExistDomain'));
		}

		if (emailUtils.getName(email).length < minEmailPrefix) {
			throw new BizError(t('minEmailPrefix', { msg: minEmailPrefix } ));
		}

		if (emailPrefixFilter.some(content => emailUtils.getName(email).includes(content))) {
			throw new BizError(t('banEmailPrefix'));
		}

		let accountRow = await this.selectByEmailIncludeDel(c, email);

		if (accountRow && accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelAccount'));
		}

		if (accountRow) {
			throw new BizError(t('isRegAccount'));
		}

		if (email.includes('+')) {
			const baseEmail = emailUtils.getBaseEmail(email);
			const baseAccount = await this.selectByEmailIncludeDel(c, baseEmail);
			if (!baseAccount || baseAccount.userId !== userId) {
				throw new BizError(t('notOwner'));
			}
		}

		const userRow = await userService.selectById(c, userId);
		const roleRow = await roleService.selectById(c, userRow.type);

		if (userRow.email !== c.env.admin) {

			if (roleRow.accountCount > 0) {
				const userAccountCount = await accountService.countUserAccount(c, userId)
				if(userAccountCount >= roleRow.accountCount) throw new BizError(t('accountLimit'), 403);
			}

			if(!roleService.hasAvailDomainPerm(roleRow.availDomain, email)) {
				throw new BizError(t('noDomainPermAdd'),403)
			}

		}

		let addVerifyOpen = false

		if (addEmailVerify === settingConst.addEmailVerify.OPEN) {
			addVerifyOpen = true
			await turnstileService.verify(c, token);
		}

		if (addEmailVerify === settingConst.addEmailVerify.COUNT) {
			addVerifyOpen = await verifyRecordService.isOpenAddVerify(c, addVerifyCount);
			if (addVerifyOpen) {
				await turnstileService.verify(c,token)
			}
		}


		accountRow = await orm(c).insert(account).values({ email: email, userId: userId, name: emailUtils.getName(email), groupName }).returning().get();

		if (addEmailVerify === settingConst.addEmailVerify.COUNT && !addVerifyOpen) {
			const row = await verifyRecordService.increaseAddCount(c);
			addVerifyOpen = row.count >= addVerifyCount
		}

		accountRow.addVerifyOpen = addVerifyOpen
		return accountRow;
	},

	async batchAdd(c, params, userId) {
		await this.ensureGroupColumn(c);
		const groupName = normalizeGroupName(params.groupName);
		// 上限 100 按实际能跑定：Workers Free 每 invocation 50 次 D1 查询，
		// 100 个 = 查重 2 片（每片 50）+ 插入 10 片（每片 10 行）+ 固定查询
		// （设置/用户/角色/计数等），远低于 50；500 个光插入就 50 片必超。
		const MAX_BATCH = 100;
		const { addEmail, manyEmail, minEmailPrefix, emailPrefixFilter } = await settingService.query(c);
		if (!(addEmail === settingConst.addEmail.OPEN && manyEmail === settingConst.manyEmail.OPEN)) {
			throw new BizError(t('addAccountDisabled'));
		}

		// 生成待添加邮箱列表：range=前缀+序号，list=多行前缀/完整地址，random=随机生成
		let emails = [];
		const suffix = String(params.suffix || '').replace(/^@/, '').trim().toLowerCase();
		let randomOpts = null;
		if (params.mode === 'random') {
			const count = Number(params.count);
			const length = params.length == null ? 8 : Number(params.length);
			const charset = params.charset === 'letters' ? 'letters' : 'alnum';
			const uppercase = params.uppercase === true;
			const fixedPrefix = String(params.randomPrefix || '').trim();
			if (!suffix || !Number.isInteger(count) || count < 1) {
				throw new BizError('批量添加参数不正确：请填域名和生成数量');
			}
			if (count > MAX_BATCH) {
				throw new BizError(`单次最多批量添加 ${MAX_BATCH} 个邮箱`);
			}
			if (!Number.isInteger(length) || length < 4 || length > 20) {
				throw new BizError('随机长度请填 4–20');
			}
			if (fixedPrefix && !/^[A-Za-z0-9._-]+$/.test(fixedPrefix)) {
				throw new BizError('固定前缀只能含字母、数字、点、下划线和横线');
			}
			if (fixedPrefix.length + length < minEmailPrefix) {
				throw new BizError(`前缀至少 ${minEmailPrefix} 个字符，请加长随机长度或固定前缀`);
			}
			if (emailPrefixFilter.some(content => fixedPrefix.includes(content))) {
				throw new BizError('固定前缀包含禁用词');
			}
			randomOpts = { count, length, charset, uppercase, fixedPrefix };
			const genOne = () => `${fixedPrefix}${randomPrefix({ length, charset, uppercase })}@${suffix}`;
			randomOpts.genOne = genOne;
			const seenGen = new Set();
			let guard = 0;
			while (emails.length < count && guard++ < count * 50) {
				const email = genOne();
				const key = email.toLowerCase();
				if (seenGen.has(key)) continue;
				if (emailPrefixFilter.some(content => emailUtils.getName(email).includes(content))) continue;
				seenGen.add(key);
				emails.push(email);
			}
			if (emails.length < count) throw new BizError('随机生成冲突过多，请加长随机长度后重试');
		} else if (params.mode === 'list') {
			const lines = String(params.text || '').split(/[\r\n,;，；\s]+/).map(s => s.trim()).filter(Boolean);
			for (const line of lines) {
				emails.push(line.includes('@') ? line : (suffix ? `${line}@${suffix}` : line));
			}
		} else {
			const prefix = String(params.prefix || '').trim();
			const start = Number(params.start);
			const end = Number(params.end);
			const pad = Math.min(Math.max(Number(params.pad) || 0, 0), 10);
			if (!prefix || !suffix || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
				throw new BizError('批量添加参数不正确：请填前缀、域名和正确的序号范围');
			}
			if (end - start + 1 > MAX_BATCH) {
				throw new BizError(`单次最多批量添加 ${MAX_BATCH} 个邮箱`);
			}
			for (let i = start; i <= end; i++) {
				emails.push(`${prefix}${String(i).padStart(pad, '0')}@${suffix}`);
			}
		}
		if (emails.length === 0) throw new BizError('没有要添加的邮箱');
		if (emails.length > MAX_BATCH) throw new BizError(`单次最多批量添加 ${MAX_BATCH} 个邮箱`);

		const userRow = await userService.selectById(c, userId);
		const roleRow = await roleService.selectById(c, userRow.type);
		const isAdmin = userRow.email === c.env.admin;

		// 已存在的邮箱（含已删除）一次查出，避免逐个查询
		const existing = new Map();
		const queryExisting = async (list) => {
			const lowers = [...new Set(list.map(e => e.toLowerCase()))]
				.filter(key => !existing.has(key));
			for (let i = 0; i < lowers.length; i += 50) {
				const chunk = lowers.slice(i, i + 50);
				const rows = await orm(c).select().from(account)
					.where(inArray(sql`lower(${account.email})`, chunk)).all();
				for (const row of rows) existing.set(row.email.toLowerCase(), row);
			}
		};
		await queryExisting(emails);

		// 随机模式：与库内已存在/已删除冲突的自动重生成补足，最多 10 轮
		if (randomOpts) {
			for (let round = 0; round < 10; round++) {
				const inBatch = new Set(emails.map(e => e.toLowerCase()));
				const conflictIdx = emails
					.map((e, i) => existing.has(e.toLowerCase()) ? i : -1)
					.filter(i => i >= 0);
				if (conflictIdx.length === 0) break;
				const replaced = [];
				for (const idx of conflictIdx) {
					let candidate = null;
					for (let tries = 0; tries < 50 && !candidate; tries++) {
						const email = randomOpts.genOne();
						const key = email.toLowerCase();
						if (inBatch.has(key) || existing.has(key)) continue;
						if (emailPrefixFilter.some(content => emailUtils.getName(email).includes(content))) continue;
						candidate = email;
						inBatch.add(key);
					}
					if (candidate) {
						emails[idx] = candidate;
						replaced.push(candidate);
					}
				}
				if (replaced.length === 0) break;
				await queryExisting(replaced);
			}
		}

		let remaining = Infinity;
		if (!isAdmin && roleRow.accountCount > 0) {
			remaining = roleRow.accountCount - await accountService.countUserAccount(c, userId);
		}

		const seen = new Set();
		const toInsert = [];
		const failed = [];
		for (const raw of emails) {
			const email = String(raw).trim();
			const fail = reason => failed.push({ email, reason });
			if (!verifyUtils.isEmail(email) || email.includes('+')) { fail('邮箱格式不正确'); continue; }
			const domain = emailUtils.getDomain(email).toLowerCase();
			if (!c.env.domain.includes(domain)) { fail('域名不存在'); continue; }
			const name = emailUtils.getName(email);
			if (name.length < minEmailPrefix) { fail(`前缀至少 ${minEmailPrefix} 个字符`); continue; }
			if (emailPrefixFilter.some(content => name.includes(content))) { fail('前缀包含禁用词'); continue; }
			const key = email.toLowerCase();
			if (seen.has(key)) { fail('本次列表中重复'); continue; }
			seen.add(key);
			const existRow = existing.get(key);
			if (existRow) { fail(existRow.isDel === isDel.DELETE ? '该邮箱已被删除，不能重新添加' : '邮箱已存在'); continue; }
			if (!isAdmin && !roleService.hasAvailDomainPerm(roleRow.availDomain, email)) { fail('没有该域名的添加权限'); continue; }
			if (toInsert.length >= remaining) { fail('已达账号可添加邮箱数量上限'); continue; }
			toInsert.push({ email, userId, name, groupName });
		}

		// 分片插入：D1 单语句绑定参数上限 100，每行 7 个参数
		// （email/name/status/user_id/all_receive/sort/is_del/group_name），
		// 每片 10 行 = 80 个参数留余量；30 行 = 240 个会超限报错。
		for (let i = 0; i < toInsert.length; i += 10) {
			await orm(c).insert(account).values(toInsert.slice(i, i + 10)).run();
		}

		return {
			total: emails.length,
			successCount: toInsert.length,
			failedCount: failed.length,
			failed,
			created: toInsert.map(r => r.email)
		};
	},

	selectByEmailIncludeDel(c, email) {
		return orm(c).select().from(account).where(sql`${account.email} COLLATE NOCASE = ${email}`).get();
	},

	async list(c, params, userId) {
		await this.ensureGroupColumn(c);
		let { accountId, size, lastSort, groupName, keyword } = params;

		accountId = Number(accountId);
		size = Number(size);
		lastSort = Number(lastSort);

		if (size > 30) {
			size = 30;
		}

		if (!accountId) {
			accountId = 0;
		}

		if(Number.isNaN(lastSort)) {
			lastSort = 9999999999;
		}

		const groupCond = groupName === undefined || groupName === null || groupName === '__all__'
			? undefined
			: eq(account.groupName, groupName === '__none__' ? '' : String(groupName));
		const kw = String(keyword ?? '').trim().toLowerCase().slice(0, 100);
		const kwCond = kw
			? sql`lower(${account.email}) like ${'%' + kw.replace(/[\\%_]/g, '\\$&') + '%'} escape '\\'`
			: undefined;
		return orm(c).select().from(account).where(
			and(
				eq(account.userId, userId),
				eq(account.isDel, isDel.NORMAL),
				groupCond,
				kwCond,
					or(
						lt(account.sort, lastSort),
						and(
							eq(account.sort, lastSort),
							gt(account.accountId, accountId)
						)
					))
				)
			.orderBy(desc(account.sort), asc(account.accountId))
			.limit(size)
			.all();
	},

	async delete(c, params, userId) {

		let { accountId } = params;

		const user = await userService.selectById(c, userId);
		const accountRow = await this.selectById(c, accountId);

		if (accountRow.email === user.email) {
			throw new BizError(t('delMyAccount'));
		}

		if (accountRow.userId !== user.userId) {
			throw new BizError(t('noUserAccount'));
		}

		const { syncDelete } = await settingService.query(c);
		if (syncDelete === settingConst.syncDelete.OPEN) {
			await this.physicsDelete(c, { accountId });
			return;
		}

		await orm(c).update(account).set({ isDel: isDel.DELETE }).where(
			and(eq(account.userId, userId),
				eq(account.accountId, accountId)))
			.run();
	},

	// 批量删除：accountIds 多选，或 groupName 按分组。普通用户只删自己的，管理员 all=1 删全部用户。
	// 与单个删除一致：syncDelete 开物理删（邮件+附件+账号行），否则软删。单次上限 500。
	async batchDelete(c, params, userId) {
		await this.ensureGroupColumn(c);
		const user = await userService.selectById(c, userId);
		const isAdmin = user.email === c.env.admin;
		const scopeAll = isAdmin && String(params.all) === '1';
		const MAX = 500;
		let requestedIds = null;

		if (Array.isArray(params.accountIds)) {
			requestedIds = [...new Set(params.accountIds.map(Number).filter(id => Number.isInteger(id) && id > 0))];
			if (requestedIds.length === 0) throw new BizError(t('batchDeleteEmpty'));
			if (requestedIds.length > MAX) throw new BizError(t('batchDeleteMax', { msg: MAX }));
		} else if (params.groupName !== undefined && params.groupName !== null && params.groupName !== '__all__') {
			const groupCond = eq(account.groupName, params.groupName === '__none__' ? '' : String(params.groupName));
			const rows = await orm(c).select({ accountId: account.accountId }).from(account)
				.where(and(eq(account.isDel, isDel.NORMAL), scopeAll ? undefined : eq(account.userId, userId), groupCond))
				.orderBy(asc(account.accountId)).limit(MAX + 1).all();
			if (rows.length > MAX) throw new BizError(t('batchDeleteMax', { msg: MAX }));
			requestedIds = rows.map(r => r.accountId);
			if (requestedIds.length === 0) return { total: 0, successCount: 0, failedCount: 0 };
		} else {
			throw new BizError(t('batchDeleteEmpty'));
		}

		// 分片查（D1 单语句 100 参数上限，50 一片）
		const rows = [];
		for (let i = 0; i < requestedIds.length; i += 50) {
			const chunk = requestedIds.slice(i, i + 50);
			const part = await orm(c).select({ accountId: account.accountId, email: account.email }).from(account)
				.where(and(eq(account.isDel, isDel.NORMAL), scopeAll ? undefined : eq(account.userId, userId), inArray(account.accountId, chunk)))
				.all();
			rows.push(...part);
		}
		// 当前登录主邮箱 / 管理员主邮箱不可删
		const deletable = rows.filter(r => r.email !== user.email && r.email !== c.env.admin);
		const ids = deletable.map(r => r.accountId);

		const { syncDelete } = await settingService.query(c);
		for (let i = 0; i < ids.length; i += 25) {
			const chunk = ids.slice(i, i + 25);
			if (syncDelete === settingConst.syncDelete.OPEN) {
				await emailService.physicsDeleteByAccountIds(c, chunk);
				await orm(c).delete(account).where(inArray(account.accountId, chunk)).run();
			} else {
				await orm(c).update(account).set({ isDel: isDel.DELETE })
					.where(and(eq(account.isDel, isDel.NORMAL), inArray(account.accountId, chunk))).run();
			}
		}
		return { total: requestedIds.length, successCount: ids.length, failedCount: requestedIds.length - ids.length };
	},

	selectById(c, accountId) {
		return orm(c).select().from(account).where(
			and(eq(account.accountId, accountId),
				eq(account.isDel, isDel.NORMAL)))
			.get();
	},

	async insert(c, params) {
		await orm(c).insert(account).values({ ...params }).returning();
	},

	async insertList(c, list) {
		await orm(c).insert(account).values(list).run();
	},

	async physicsDeleteByUserIds(c, userIds) {
		await emailService.physicsDeleteUserIds(c, userIds);
		await orm(c).delete(account).where(inArray(account.userId,userIds)).run();
	},

	async selectUserAccountCountList(c, userIds, del = isDel.NORMAL) {
		const result = await orm(c)
			.select({
				userId: account.userId,
				count: count(account.accountId)
			})
			.from(account)
			.where(and(
				inArray(account.userId, userIds),
				eq(account.isDel, del)
			))
			.groupBy(account.userId)
		return result;
	},

	async countUserAccount(c, userId) {
		const { num } = await orm(c).select({num: count()}).from(account).where(and(eq(account.userId, userId),eq(account.isDel, isDel.NORMAL))).get();
		return num;
	},

	async restoreByEmail(c, email) {
		await orm(c).update(account).set({isDel: isDel.NORMAL}).where(sql`${account.email} COLLATE NOCASE = ${email}`).run();
	},

	async restoreByUserId(c, userId) {
		await orm(c).update(account).set({isDel: isDel.NORMAL}).where(eq(account.userId, userId)).run();
	},

	async setName(c, params, userId) {
		const { name, accountId } = params
		if (name.length > 30) {
			throw new BizError(t('usernameLengthLimit'));
		}
		await orm(c).update(account).set({name}).where(and(eq(account.userId, userId),eq(account.accountId, accountId))).run();
	},

	async allList(c, params) {
		await this.ensureGroupColumn(c);
		let num = Number(params.num);
		let size = Number(params.size);
		if (isNaN(num) || num < 1) num = 1;
		if (isNaN(size) || size < 1) size = 500;
		if (size > 500) size = 500;
		const list = await orm(c).select({accountId: account.accountId, email: account.email, groupName: account.groupName, fetchToken: account.fetchToken})
			.from(account).where(eq(account.isDel, isDel.NORMAL))
			.orderBy(asc(account.accountId)).limit(size).offset((num - 1) * size);
		await this.fillFetchTokens(c, list);
		const { total } = await orm(c).select({ total: count() }).from(account)
			.where(eq(account.isDel, isDel.NORMAL)).get();
		return { list, total };
	},

	async allAccount(c, params) {

		let { userId, num, size } = params

		userId = Number(userId)

		num = Number(num)
		size = Number(size)

		if (size > 30) {
			size = 30;
		}

		num = (num - 1) * size;

		const userRow = await userService.selectByIdIncludeDel(c, userId);

		const list = await orm(c).select().from(account).where(and(eq(account.userId, userId),ne(account.email,userRow.email))).limit(size).offset(num);
		const { total } = await orm(c).select({ total: count() }).from(account).where(eq(account.userId, userId)).get();

		return { list, total }
	},

	async physicsDelete(c, params) {
		const { accountId } = params
		await emailService.physicsDeleteByAccountId(c, accountId)
		await orm(c).delete(account).where(eq(account.accountId, accountId)).run();
	},

	async setAllReceive(c, params, userId) {
		let a = null
		const { accountId } = params;
		const accountRow = await this.selectById(c, accountId);
		if (accountRow.userId !== userId) {
			return;
		}
		await orm(c).update(account).set({ allReceive: accountConst.allReceive.CLOSE }).where(eq(account.userId, userId)).run();
		await orm(c).update(account).set({ allReceive: accountRow.allReceive ? 0 : 1 }).where(eq(account.accountId, accountId)).run();
	},

	// 分组列表带数量：普通用户只看自己的；管理员传 all=1 看全部
	async groups(c, params, userId) {
		await this.ensureGroupColumn(c);
		const userRow = await userService.selectById(c, userId);
		const isAdmin = userRow.email === c.env.admin;
		const scopeAll = isAdmin && String(params.all) === '1';
		const rows = await orm(c).select({ groupName: account.groupName, count: count() })
			.from(account)
			.where(and(eq(account.isDel, isDel.NORMAL), scopeAll ? undefined : eq(account.userId, userId)))
			.groupBy(account.groupName)
			.orderBy(asc(account.groupName))
			.all();
		return { list: rows, isAdmin };
	},

	// 按分组导出邮箱号：一行一个。groupName 传 __all__ 全部、__none__ 未分组
	async exportGroup(c, params, userId) {
		await this.ensureGroupColumn(c);
		const userRow = await userService.selectById(c, userId);
		const isAdmin = userRow.email === c.env.admin;
		const scopeAll = isAdmin && String(params.all) === '1';
		const groupName = params.groupName;
		const groupCond = groupName === undefined || groupName === null || groupName === '__all__'
			? undefined
			: eq(account.groupName, groupName === '__none__' ? '' : String(groupName));
		const rows = await orm(c).select({ accountId: account.accountId, email: account.email, groupName: account.groupName, fetchToken: account.fetchToken })
			.from(account)
			.where(and(eq(account.isDel, isDel.NORMAL), scopeAll ? undefined : eq(account.userId, userId), groupCond))
			.orderBy(asc(account.accountId))
			.limit(5000)
			.all();
		await this.fillFetchTokens(c, rows);
		return { list: rows, total: rows.length };
	},

	// 改单个邮箱分组（只能改自己的；管理员可改全部）
	async setGroup(c, params, userId) {
		await this.ensureGroupColumn(c);
		const { accountId } = params;
		const groupName = normalizeGroupName(params.groupName);
		const userRow = await userService.selectById(c, userId);
		const isAdmin = userRow.email === c.env.admin;
		const cond = isAdmin
			? and(eq(account.accountId, accountId), eq(account.isDel, isDel.NORMAL))
			: and(eq(account.accountId, accountId), eq(account.userId, userId), eq(account.isDel, isDel.NORMAL));
		await orm(c).update(account).set({ groupName }).where(cond).run();
		return { groupName };
	},

	// 批量补齐缺失的单邮箱令牌：每片 30 条语句走 db.batch，避免 D1 参数上限
	async fillFetchTokens(c, rows) {
		const missing = rows.filter(r => !r.fetchToken);
		for (let i = 0; i < missing.length; i += 30) {
			const chunk = missing.slice(i, i + 30);
			chunk.forEach(r => { r.fetchToken = uuidv4(); });
			await c.env.db.batch(chunk.map(r =>
				c.env.db.prepare(`UPDATE account SET fetch_token = ? WHERE account_id = ? AND (fetch_token IS NULL OR fetch_token = '')`).bind(r.fetchToken, r.accountId)));
		}
	},

	// 单邮箱取件令牌：已有直接返回，没有生成存库。管理员或邮箱本人可用
	async fetchToken(c, params, userId, reset = false) {
		await this.ensureGroupColumn(c);
		const accountId = Number(params.accountId);
		const row = await orm(c).select().from(account)
			.where(and(eq(account.accountId, accountId), eq(account.isDel, isDel.NORMAL))).get();
		if (!row) throw new BizError(t('notExistUser'));
		const userRow = await userService.selectById(c, userId);
		if (row.userId !== userId && userRow.email !== c.env.admin) throw new BizError(t('unauthorized'), 403);
		let token = row.fetchToken;
		if (reset || !token) {
			token = uuidv4();
			await orm(c).update(account).set({ fetchToken: token }).where(eq(account.accountId, accountId)).run();
		}
		return { email: row.email, token };
	},

	async setAsTop(c, params, userId) {
		const { accountId } = params;
		const userRow = await userService.selectById(c, userId);
		const mainAccountRow = await accountService.selectByEmailIncludeDel(c, userRow.email);
		let mainSort = mainAccountRow.sort === 0 ? 2 : mainAccountRow.sort + 1;
		await orm(c).update(account).set({ sort: mainSort }).where(eq(account.accountId, mainAccountRow.accountId)).run();
		await orm(c).update(account).set({ sort: mainSort - 1 }).where(and(eq(account.accountId, accountId),eq(account.userId,userId))).run();
	}
};

export default accountService;
