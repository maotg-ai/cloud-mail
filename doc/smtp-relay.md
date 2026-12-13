# SMTP 中继发信（smtp-relay 测试分支）

收发分离：收信仍走 Cloudflare Email Routing Catch-all 进 Worker；发信走自建服务器的
SMTP 提交端口。二级/免费域名也能发，不依赖 Resend 域名验证或 Workers Paid。

## 启用

系统设置 → 邮件设置 →「SMTP 中继发信」→ 配置：

- 启用开关打开
- SMTP 服务器：自建服务器域名，如 `mail.example.com`（需有有效 TLS 证书）
- 端口：465（隐式 TLS）或 587（STARTTLS），加密方式留「自动」即可
- SMTP 账号 / 密码：中继服务器上的提交账号。密码存 D1 setting，界面只显示掩码，
  留空保存表示不修改
- 允许发件域名：逗号分隔，留空表示全部站点域名；发件域名不在列表时自动回退
  Resend / Cloudflare 发信

启用且域名匹配时，SMTP 优先于 Resend 和 Cloudflare 发信。站内互发仍走本地投递。

## 服务器侧要求（真测前置）

1. 一台能出站 25 端口的服务器跑 SMTP 提交服务（如 Stalwart / Postfix），
   开 465 或 587，允许该账号 AUTH 后以任意站点域名发件（relay 权限）。
2. 发件域名 DNS 加 SPF（指向中继服务器）、DKIM（中继服务器签名）、DMARC；
   服务器 IP 的 PTR 与邮件主机名对齐，否则容易进垃圾箱。
3. 中继服务器要限制只有本站账号能 relay，避免变成开放中继被滥用封 IP。

## 本地验证（已做）

- mock SMTP 服务器（web streams 假 socket）验证完整流程：
  greeting → EHLO → STARTTLS → EHLO → AUTH PLAIN → MAIL FROM → RCPT（To+Cc）→
  DATA（MIME 组装、dot-stuffing）→ 250 queued as → QUIT，providerId 提取正常。
- `mail-vue` 前端构建通过；`wrangler deploy --dry-run` 打包通过
  （本地无 pnpm，dry-run 时临时去掉了 wrangler.toml 的 [build] 段并借用已有
  node_modules，未改仓库配置）。

## 真测方法（需要中继服务器）

1. 把本分支部署到一个测试 Worker（不要动演示站 you.bnbd.cc.cd）。
2. 系统设置填中继服务器/账号/密码并启用，允许域名填测试域名。
3. 用测试域名邮箱给外部邮箱（Gmail/QQ）发一封带附件的邮件，确认收到、
   查看信头 SPF/DKIM/DMARC 均为 pass、发件人无平台标注。
4. 分开发送、抄送/密送各测一次；密码填错时应看到明确的 SMTP 报错。
