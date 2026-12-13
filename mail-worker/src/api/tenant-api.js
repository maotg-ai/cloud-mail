import app from '../hono/hono';
import tenantService from '../service/tenant-service';
import result from '../model/result';

// 租户管理仅超级管理员可用：路径已加入 security 的 requirePerms，
// 且不映射任何 permKey，普通角色拿不到权限，只有 env.admin 能通过。

app.get('/tenant/list', async (c) => {
	const list = await tenantService.list(c);
	return c.json(result.ok(list));
});

app.post('/tenant/add', async (c) => {
	const row = await tenantService.add(c, await c.req.json());
	return c.json(result.ok(row));
});

app.put('/tenant/update', async (c) => {
	const row = await tenantService.update(c, await c.req.json());
	return c.json(result.ok(row));
});

app.delete('/tenant/delete', async (c) => {
	await tenantService.delete(c, c.req.query());
	return c.json(result.ok());
});
