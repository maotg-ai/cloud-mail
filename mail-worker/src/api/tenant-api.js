import app from '../hono/hono';
import tenantService from '../service/tenant-service';
import result from '../model/result';

// 租户管理仅超级管理员可用（/tenant/my 除外：租户管理员受限设置，service 内校验标记）。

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

app.get('/tenant/my', async (c) => {
	const row = await tenantService.getMy(c);
	return c.json(result.ok(row));
});

app.put('/tenant/my', async (c) => {
	const row = await tenantService.updateMy(c, await c.req.json());
	return c.json(result.ok(row));
});
