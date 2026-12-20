import app from '../hono/hono';
import accountService from '../service/account-service';
import result from '../model/result';
import userContext from '../security/user-context';

app.get('/account/list', async (c) => {
	const list = await accountService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.get('/account/allList', async (c) => {
	const data = await accountService.allList(c, c.req.query());
	return c.json(result.ok(data));
});

app.delete('/account/delete', async (c) => {
	await accountService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.post('/account/batchDelete', async (c) => {
	const data = await accountService.batchDelete(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/account/deleteGroup', async (c) => {
	const data = await accountService.batchDelete(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/account/add', async (c) => {
	const account = await accountService.add(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(account));
});

app.post('/account/batchAdd', async (c) => {
	const resultData = await accountService.batchAdd(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(resultData));
});

app.put('/account/setName', async (c) => {
	await accountService.setName(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/account/setAllReceive', async (c) => {
	await accountService.setAllReceive(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/account/setAsTop', async (c) => {
	await accountService.setAsTop(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.get('/account/groups', async (c) => {
	const data = await accountService.groups(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.get('/account/exportGroup', async (c) => {
	const data = await accountService.exportGroup(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.put('/account/setGroup', async (c) => {
	const data = await accountService.setGroup(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.get('/account/fetchToken', async (c) => {
	const data = await accountService.fetchToken(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/account/fetchToken/reset', async (c) => {
	const data = await accountService.fetchToken(c, await c.req.json(), userContext.getUserId(c), true);
	return c.json(result.ok(data));
});
