import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const tenant = sqliteTable('tenant', {
	tenantId: integer('tenant_id').primaryKey({ autoIncrement: true }),
	name: text('name').notNull().default(''),
	domain: text('domain').notNull().default(''),
	brandTitle: text('brand_title').notNull().default(''),
	brandColor: text('brand_color').notNull().default(''),
	maxUsers: integer('max_users').notNull().default(0),
	maxAccounts: integer('max_accounts').notNull().default(0),
	expireTime: text('expire_time'),
	status: integer('status').notNull().default(1),
	resendToken: text('resend_token').notNull().default(''),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`)
});

export default tenant;
