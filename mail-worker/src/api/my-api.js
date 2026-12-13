import app from '../hono/hono';
import userService from '../service/user-service';
import result from '../model/result';
import userContext from '../security/user-context';

app.get('/my/loginUserInfo', async (c) => {
	const user = await userService.loginUserInfo(c, userContext.getUserId(c));
	return c.json(result.ok(user));
});

// 个人 Resend 配置：只回状态+掩码；PUT 传空字符串清除
app.get('/my/resend', async (c) => {
	const status = await userService.getMyResend(c, userContext.getUserId(c));
	return c.json(result.ok(status));
});

app.put('/my/resend', async (c) => {
	const status = await userService.setMyResend(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(status));
});

app.put('/my/resetPassword', async (c) => {
	await userService.resetPassword(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.delete('/my/delete', async (c) => {
	await userService.delete(c, userContext.getUserId(c));
	return c.json(result.ok());
});


