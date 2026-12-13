const analysisDao = {
	// tenantId>0 时所有统计只算该租户用户的数据
	_scope(tenantId) {
		return tenantId ? {
			emailJoin: 'JOIN user u ON u.user_id = email.user_id',
			emailWhere: `u.tenant_id = ${Number(tenantId)}`,
			userWhere: `tenant_id = ${Number(tenantId)}`,
			accountJoin: 'JOIN user u ON u.user_id = account.user_id',
			accountWhere: `u.tenant_id = ${Number(tenantId)}`
		} : { emailJoin:'', emailWhere:'1=1', userWhere:'1=1', accountJoin:'', accountWhere:'1=1' };
	},

	async numberCount(c, tenantId = 0) {
		const { results } = await c.env.db.prepare(`
            SELECT
				COALESCE(e.receiveTotal, 0) AS receiveTotal,
				COALESCE(e.sendTotal, 0) AS sendTotal,
				COALESCE(e.delReceiveTotal, 0) AS delReceiveTotal,
				COALESCE(e.delSendTotal, 0) AS delSendTotal,
				COALESCE(e.normalReceiveTotal, 0) AS normalReceiveTotal,
				COALESCE(e.normalSendTotal, 0) AS normalSendTotal,
				COALESCE(u.userTotal, 0) AS userTotal,
				COALESCE(u.normalUserTotal, 0) AS normalUserTotal,
				COALESCE(u.delUserTotal, 0) AS delUserTotal,
				COALESCE(a.accountTotal, 0) AS accountTotal,
				COALESCE(a.normalAccountTotal, 0) AS normalAccountTotal,
				COALESCE(a.delAccountTotal, 0) AS delAccountTotal
            FROM
                (
                    SELECT
                        SUM(CASE WHEN email.type = 0 THEN 1 ELSE 0 END) AS receiveTotal,
                        SUM(CASE WHEN email.type = 1 THEN 1 ELSE 0 END) AS sendTotal,
                        SUM(CASE WHEN email.type = 0 AND email.is_del = 1 THEN 1 ELSE 0 END) AS delReceiveTotal,
                        SUM(CASE WHEN email.type = 1 AND email.is_del = 1 THEN 1 ELSE 0 END) AS delSendTotal,
                        SUM(CASE WHEN email.type = 0 AND email.is_del = 0 THEN 1 ELSE 0 END) AS normalReceiveTotal,
                        SUM(CASE WHEN email.type = 1 AND email.is_del = 0 THEN 1 ELSE 0 END) AS normalSendTotal
                    FROM
                        email ${this._scope(tenantId).emailJoin}
                    WHERE ${this._scope(tenantId).emailWhere}
                ) e
            CROSS JOIN (
                SELECT
                    COUNT(*) AS userTotal,
                    SUM(CASE WHEN account.is_del = 1 THEN 1 ELSE 0 END) AS delUserTotal,
                    SUM(CASE WHEN account.is_del = 0 THEN 1 ELSE 0 END) AS normalUserTotal
                FROM
                    user
                WHERE ${this._scope(tenantId).userWhere}
            ) u
            CROSS JOIN (
                SELECT
                    COUNT(*) AS accountTotal,
                    SUM(CASE WHEN is_del = 1 THEN 1 ELSE 0 END) AS delAccountTotal,
                    SUM(CASE WHEN is_del = 0 THEN 1 ELSE 0 END) AS normalAccountTotal
                FROM
                    account ${this._scope(tenantId).accountJoin}
                WHERE ${this._scope(tenantId).accountWhere}
            ) a
        `).all();
		return results[0];
	},

	async userDayCount(c, diffHours, tenantId = 0) {
		const { tzMod, tzBack } = this.tzModifiers(diffHours);
		const { results } = await c.env.db.prepare(`
            SELECT
                DATE(create_time, '${tzMod}') AS date,
                COUNT(*) AS total
            FROM
                user
            WHERE
                ${this._scope(tenantId).userWhere}
                AND create_time >= datetime('now', '${tzMod}', 'start of day', '-15 days', '${tzBack}')
                AND create_time < datetime('now', '${tzMod}', 'start of day', '${tzBack}')
            GROUP BY
                DATE(create_time, '${tzMod}')
            ORDER BY
                date ASC
        `).all();
		return results;
	},

	async receiveDayCount(c, diffHours, tenantId = 0) {
		const { tzMod, tzBack } = this.tzModifiers(diffHours);
		const { results } = await c.env.db.prepare(`
            SELECT
                DATE(create_time, '${tzMod}') AS date,
                COUNT(*) AS total
            FROM
                email ${this._scope(tenantId).emailJoin}
            WHERE
                ${this._scope(tenantId).emailWhere}
                AND type = 0
                AND create_time >= datetime('now', '${tzMod}', 'start of day', '-15 days', '${tzBack}')
                AND create_time < datetime('now', '${tzMod}', 'start of day', '${tzBack}')
            GROUP BY
                DATE(create_time, '${tzMod}')
            ORDER BY
                date ASC
        `).all();
		return results;
	},

	async sendDayCount(c, diffHours, tenantId = 0) {
		const { tzMod, tzBack } = this.tzModifiers(diffHours);
		const { results } = await c.env.db.prepare(`
            SELECT
                DATE(create_time, '${tzMod}') AS date,
                COUNT(*) AS total
            FROM
                email ${this._scope(tenantId).emailJoin}
            WHERE
                ${this._scope(tenantId).emailWhere}
                AND type = 1
                AND create_time >= datetime('now', '${tzMod}', 'start of day', '-15 days', '${tzBack}')
                AND create_time < datetime('now', '${tzMod}', 'start of day', '${tzBack}')
            GROUP BY
                DATE(create_time, '${tzMod}')
            ORDER BY
                date ASC
        `).all();
		return results;
	},

	tzModifiers(diffHours) {
		const tzMod = diffHours >= 0 ? `+${diffHours} hours` : `${diffHours} hours`;
		const tzBack = (-diffHours) >= 0 ? `+${-diffHours} hours` : `${-diffHours} hours`;
		return { tzMod, tzBack };
	}

};

export default analysisDao;
