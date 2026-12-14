import KvConst from '../const/kv-const';
import setting from '../entity/setting';
import orm from '../entity/orm';
import {settingConst, verifyRecordType} from '../const/entity-const';
import fileUtils from '../utils/file-utils';
import r2Service from './r2-service';
import constant from '../const/constant';
import BizError from '../error/biz-error';
import {t} from '../i18n/i18n'
import verifyRecordService from './verify-record-service';
import userContext from '../security/user-context';
import domainUtils from '../utils/domain-uitls';
import { dbInit } from '../init/init';

// 每个 isolate 只补一次列；补过后后续查询不再打 PRAGMA。
let smtpColumnsEnsured = false;

const settingService = {

	// 老库可能缺 smtp_* 列（见 init.ensureSmtpColumns 注释），
	// 查询/保存前先幂等补列；真补了列说明 KV 缓存是缺列时期的旧值，需刷新。
	async ensureSmtpColumns(c) {
		if (smtpColumnsEnsured) return 0;
		const added = await dbInit.ensureSmtpColumns(c);
		// 只有确认列齐全（added>=0）才缓存；失败/表不存在下次重试，
		// 否则一次瞬时失败会让该 isolate 永远不补列。
		if (added >= 0) smtpColumnsEnsured = true;
		return Math.max(added, 0);
	},

	async refresh(c) {
		await this.ensureSmtpColumns(c);
		const settingRow = await orm(c).select().from(setting).get();
		settingRow.resendTokens = JSON.parse(settingRow.resendTokens);
		settingRow.r2Domain = '';
		settingRow.version = constant.SETTING_VERSION;
		await c.env.kv.put(KvConst.SETTING, JSON.stringify(settingRow));
		return this.load(c, settingRow);
	},

	async query(c) {

		const current = c.get?.('setting');
		if (current?.version === constant.SETTING_VERSION) {
			return current;
		}

		// 版本对上也可能缺列（refresh 盖过版本戳），先补列；
		// 补了列就直读 DB 刷新 KV，不再用缺列时期的缓存值。
		if (await this.ensureSmtpColumns(c) > 0) {
			return this.refresh(c);
		}

		const setting = await c.env.kv.get(KvConst.SETTING, { type: 'json' });

		if (setting?.version !== constant.SETTING_VERSION) {
			await dbInit.init(c);
			return this.refresh(c);
		}

		return this.load(c, setting);
	},

	load(c, setting) {
		let domainList = c.env.domain;

		if (typeof domainList === 'string') {
			try {
				domainList = JSON.parse(domainList)
			} catch (error) {
				throw new BizError(t('notJsonDomain'));
			}
		}

		if (!c.env.domain) {
			throw new BizError(t('noDomainVariable'));
		}

		domainList = domainList.map(item => '@' + item);
		setting.domainList = domainList;

		let projectLink = c.env.project_link;
		if (typeof projectLink === 'string' && projectLink === 'false') {
			projectLink = false
		} else if (projectLink === false) {
			projectLink = false
		} else {
			projectLink = true
		}

		setting.projectLink = projectLink;
		setting.loginVerify ??= settingConst.loginVerify.CLOSE;
		setting.loginVerifyCount ??= 1;

		setting.emailPrefixFilter = setting.emailPrefixFilter.split(",").filter(Boolean);
		setting.autoRefresh = Number(setting.autoRefresh) === 1 ? 1 : 2; // 1 关闭，2 开启

		c.set?.('setting', setting);
		return setting;
	},

	async get(c, fresh = false) {

		// 管理员查询直读 DB：保存后 refresh 写 KV，KV 最终一致性可能短暂返回旧值，
		// 导致刚保存的 SMTP 等配置回显成旧状态。websiteConfig 等公开路径仍走缓存。
		const [settingRow, recordList] = await Promise.all([
			fresh ? await this.refresh(c) : await this.query(c),
			verifyRecordService.selectListByIP(c)
		]);

		settingRow.secretKey = settingRow.secretKey ? `${settingRow.secretKey.slice(0, 6)}******` : null;

		Object.keys(settingRow.resendTokens).forEach(key => {
			settingRow.resendTokens[key] = `${settingRow.resendTokens[key].slice(0, 12)}******`;
		});

		settingRow.s3AccessKey = settingRow.s3AccessKey ? `${settingRow.s3AccessKey.slice(0, 12)}******` : null;
		settingRow.s3SecretKey = settingRow.s3SecretKey ? `${settingRow.s3SecretKey.slice(0, 12)}******` : null;
		settingRow.tgBotToken = settingRow.tgBotToken ? `${settingRow.tgBotToken.slice(0, 20)}******` : null;
		settingRow.smtpPassword = settingRow.smtpPassword ? '******' : '';
		settingRow.hasR2 = !!c.env.r2
		settingRow.hasCfEmail = !!c.env.email

		let regVerifyOpen = false
		let addVerifyOpen = false
		let loginVerifyOpen = false

		recordList.forEach(row => {
			if (row.type === verifyRecordType.REG) {
				regVerifyOpen = row.count >= settingRow.regVerifyCount
			}
			if (row.type === verifyRecordType.ADD) {
				addVerifyOpen = row.count >= settingRow.addVerifyCount
			}
			if (row.type === verifyRecordType.LOGIN) {
				loginVerifyOpen = row.count >= settingRow.loginVerifyCount
			}
		})

		settingRow.regVerifyOpen = regVerifyOpen
		settingRow.addVerifyOpen = addVerifyOpen
		settingRow.loginVerifyOpen = loginVerifyOpen

		settingRow.storageType = await r2Service.storageType(c);
		settingRow.buildVersion = constant.BUILD_VERSION;

		return settingRow;
	},

	async set(c, params) {
		await this.ensureSmtpColumns(c);
		const settingData = await this.query(c);
		let resendTokens = { ...settingData.resendTokens, ...params.resendTokens };
		Object.keys(resendTokens).forEach(domain => {
			if (!resendTokens[domain]) delete resendTokens[domain];
		});

		if (Array.isArray(params.emailPrefixFilter)) {
			params.emailPrefixFilter = params.emailPrefixFilter + '';
		}

		if (Array.isArray(params.aiCodeFilter)) {
			params.aiCodeFilter = params.aiCodeFilter + '';
		}

		if (params.webhookUrl !== undefined) {
			params.webhookUrl = domainUtils.toOssDomain(params.webhookUrl) || '';
		}

		params.resendTokens = JSON.stringify(resendTokens);

		// SMTP 密码：留空或回传掩码都表示不修改，避免整表保存把密码冲掉。
		if (params.smtpPassword !== undefined && (!params.smtpPassword || String(params.smtpPassword).includes('******'))) {
			delete params.smtpPassword;
		}
		if (params.smtpPort !== undefined) {
			const port = Number(params.smtpPort);
			params.smtpPort = Number.isInteger(port) && port > 0 && port < 65536 ? port : 587;
		}
		if (params.smtpTls !== undefined && !['', 'tls', 'starttls', 'none'].includes(params.smtpTls)) {
			params.smtpTls = '';
		}
		if (params.smtpStatus !== undefined) {
			params.smtpStatus = Number(params.smtpStatus) === 0 ? 0 : 1;
		}

		if (params.autoRefresh !== undefined) {
			params.autoRefresh = Number(params.autoRefresh) === 1 ? 1 : 2;
		}

		if (params.loginVerifyCount !== undefined && (!Number.isSafeInteger(params.loginVerifyCount) || params.loginVerifyCount < 1)) {
			params.loginVerifyCount = 1;
		}

		// 只更新实体里存在的列：整表保存会带 domainList/projectLink/hasR2 等
		// 非列字段，drizzle 虽忽略，但白名单更明确、防未知字段进 SQL。
		const columns = new Set(Object.keys(setting));
		// 整表保存（开关切换等带 title 等多字段）不许覆盖 SMTP 配置：
		// 页面 setting 若是旧缓存，smtp 字段为空会把已保存中继冲掉。
		// SMTP 只能由其专属表单（仅 smtp_* 字段）修改。
		const keys = Object.keys(params);
		const isSmtpOnly = keys.every(k => k.startsWith('smtp') || k === 'resendTokens');
		const update = {};
		for (const [k, v] of Object.entries(params)) {
			if (!columns.has(k)) continue;
			if (!isSmtpOnly && k.startsWith('smtp')) continue;
			update[k] = v;
		}
		await orm(c).update(setting).set(update).returning().get();
		// 启用 SMTP 中继时批量修复已有用户发信权限：默认角色旧版初始化为
		// send_type='ban'，配置中继前注册的用户绑该角色会被禁发外部邮件，
		// 管理员误以为要删邮箱重建。只修默认角色的 ban/internal，不动
		// 管理员自建的限制角色，不删账号、不动邮件。
		if (isSmtpOnly && update.smtpStatus === 0 && update.smtpHost) {
			await c.env.db.prepare(
				`UPDATE role SET send_type = 'count',
				 send_count = CASE WHEN send_count IS NULL OR send_count = 0 THEN 100 ELSE send_count END
				 WHERE is_default = 1 AND send_type IN ('ban', 'internal')`
			).run().catch(() => null);
		}
		await this.refresh(c);
	},

	async deleteBackground(c) {

		const { background } = await this.query(c);
		if (!background) return

		if (background.startsWith('http')) {
			await orm(c).update(setting).set({ background: '' }).run();
			await this.refresh(c)
			return;
		}

		if (background) {
			await r2Service.delete(c,background)
			await orm(c).update(setting).set({ background: '' }).run();
			await this.refresh(c)
		}
	},

	async setBackground(c, params) {

		let { background } = params

		await this.deleteBackground(c);

		if (background && !background.startsWith('http')) {

			const file = fileUtils.base64ToFile(background)

			const arrayBuffer = await file.arrayBuffer();
			background = constant.BACKGROUND_PREFIX + await fileUtils.getBuffHash(arrayBuffer) + fileUtils.getExtFileName(file.name);


			await r2Service.putObj(c, background, arrayBuffer, {
				contentType: file.type,
				cacheControl: `public, max-age=31536000, immutable`,
				contentDisposition: `inline; filename="${file.name}"`
			});

		}

		await orm(c).update(setting).set({ background }).run();
		await this.refresh(c);
		return background;
	},


	async setBlacklist(c, params) {
		const { blackSubject, blackContent, blackFrom  } = params
		await orm(c).update(setting).set({ blackSubject, blackContent, blackFrom }).run();
		await this.refresh(c);
		return this.get(c);
	},

	async websiteConfig(c) {

		const settingRow = await this.get(c);
		const token = await userContext.getToken(c);

		return {
			buildVersion: constant.BUILD_VERSION,
			register: settingRow.register,
			title: settingRow.title,
			brandColor: '',
			manyEmail: settingRow.manyEmail,
			addEmail: settingRow.addEmail,
			autoRefresh: settingRow.autoRefresh,
			addEmailVerify: settingRow.addEmailVerify,
			registerVerify: settingRow.registerVerify,
			loginVerify: settingRow.loginVerify,
			send: settingRow.send,
			r2Domain: settingRow.r2Domain,
			siteKey: settingRow.siteKey,
			background: settingRow.background,
			loginOpacity: settingRow.loginOpacity,
			domainList: settingRow.loginDomain === 1 && !token ? [] : settingRow.domainList,
			regKey: settingRow.regKey,
			regVerifyOpen: settingRow.regVerifyOpen,
			addVerifyOpen: settingRow.addVerifyOpen,
			loginVerifyOpen: settingRow.loginVerifyOpen,
			noticeTitle: settingRow.noticeTitle,
			noticeContent: settingRow.noticeContent,
			noticeType: settingRow.noticeType,
			noticeDuration: settingRow.noticeDuration,
			noticePosition: settingRow.noticePosition,
			noticeWidth: settingRow.noticeWidth,
			noticeOffset: settingRow.noticeOffset,
			notice: settingRow.notice,
			loginDomain: settingRow.loginDomain,
			linuxdoClientId: settingRow.linuxdoClientId,
			linuxdoSwitch: settingRow.linuxdoSwitch,
			githubClientId: settingRow.githubClientId,
			githubSwitch: settingRow.githubSwitch,
			googleClientId: settingRow.googleClientId,
			googleSwitch: settingRow.googleSwitch,
			minEmailPrefix: settingRow.minEmailPrefix,
			projectLink: settingRow.projectLink
		};
	},

};

export default settingService;
