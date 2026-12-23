# Cloudflare Workers + D1 一键部署指南

完全免费、24 小时在线、全球加速、自带 `https://*.workers.dev`（无需购买域名或 VPS，不依赖树莓派开机）。

## 部署步骤（只需 5 条命令）

> 前置要求：已安装 [Node.js LTS](https://nodejs.org/) 并注册免费的 [Cloudflare](https://dash.cloudflare.com/) 账号。

```bash
cd server/cloudflare-worker
npm install
npx wrangler login

# 1. 创建免费 D1 数据库（把输出里的 database_id 填入 wrangler.jsonc）
npx wrangler d1 create token-board-db

# 2. 初始化线上表结构
npm run db:init:remote

# 3. 正式部署（部署后命令行会给出 https://agy-token-board.<你的子域>.workers.dev）
npm run deploy
```

## 接入插件
1. 打开 Antigravity 右侧栏 **Token Board → 设置**。
2. 开启 **同步到自建排行榜**。
3. 把 **排行榜地址** 填成部署输出的 `https://agy-token-board.<你的子域>.workers.dev`。
4. 多台设备填相同的 **用户 ID**、不同的 **设备标识**，点击 **保存设置 → 立即同步**。

## 建议（防刷限流）
在 Cloudflare 后台 **Security → WAF → Rate limiting rules** 中，可给 `/api/report` 免费加一条限流规则（例如单个 IP 每分钟最多 20 次请求）。

## 本地调试（可选）
```bash
npm run db:init:local
npm run dev   # 访问 http://localhost:8787
```
