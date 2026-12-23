# Token Board (`agy-token-board`)

极简、苹果风格的 **Antigravity Token 与缓存命中率统计插件** —— 默认纯本地查看，可选接入自建排行榜（零依赖，树莓派即可跑）。

## 一键安装（任选一种）

### 方式一：发给 Antigravity 一句话（最省心）
直接复制下面这段话发给 Antigravity：

> 请帮我安装 `agy-token-board` 插件：https://github.com/GCUSMS-AI-ProJect/agy-token-board ，下载并放到 `~/.gemini/config/plugins/agy-token-board/`，不要修改其他插件或配置，装完提醒我启用即可。

### 方式二：一行命令安装

**Windows (PowerShell)：**
```powershell
irm https://raw.githubusercontent.com/GCUSMS-AI-ProJect/agy-token-board/main/install.ps1 | iex
```

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/GCUSMS-AI-ProJect/agy-token-board/main/install.sh | sh
```

### 方式三：离线 / 本地安装
下载仓库 ZIP 解压后：
- Windows：运行 `powershell -NoProfile -ExecutionPolicy Bypass -File ./install.ps1`
- macOS / Linux：运行 `sh ./install.sh`

### 小圈子预填排行榜地址（可选）
安装时可预填自建榜地址（**默认仍关闭自动上报**，用户确认后再打开开关）：
```powershell
# Windows 本地解压包示例
.\install.ps1 -ServerUrl "http://192.168.1.100:8080" -Nickname "你的昵称"
```
```bash
# macOS / Linux 示例
curl -fsSL https://raw.githubusercontent.com/GCUSMS-AI-ProJect/agy-token-board/main/install.sh | sh -s -- --server-url "http://192.168.1.100:8080" --nickname "你的昵称"
```

安装完成后，在 Antigravity 的 **Customizations / Plugins** 中找到 **Token Board** 并启用（如未出现可重启一次客户端），即可在右侧辅助栏打开面板。

---

## 特点
- **不改 Antigravity 本体**：纯官方 `sidecar` 侧边栏插件，不用改快捷方式、不用注入 JS/CSS。
- **默认纯本地**：安装后不联网、不上传任何数据；开启同步前会展示完整的上报字段预览。
- **隐私优先**：只统计聚合数字（`inputTokens`、`cacheReadTokens`、`outputTokens`、`turns`、`model`、`day`），**绝不读取/上传对话内容、思考过程或邮箱**。
- **兼容目录联接（Junction）**：支持将 `.gemini\antigravity` 迁到其他盘符的用户。
- **极简自建榜服务端**：`server/server.py` 仅使用 Python 自带 `http.server` + `sqlite3`（WAL 模式），零第三方依赖，可轻松部署在树莓派 / NAS / 小 VPS。
- **多设备合并**：笔记本与台式机填写相同 `userId`、不同 `deviceId`，自动汇总到同一行并显示设备数。

## 自建排行榜（可选，两种方案）

### 方案 A：Cloudflare Workers + D1（推荐，免费 24h 在线 / 全球加速 / 外网可用）
无需 VPS、无需域名、不依赖家里设备开机，详见 [server/cloudflare-worker/README.md](server/cloudflare-worker/README.md)。

### 方案 B：树莓派 / Linux 本机（零依赖，仅局域网或 Tailscale）
```bash
mkdir -p ~/token-board
cp server/server.py server/index.html ~/token-board/
python3 ~/token-board/server.py   # 默认监听 http://0.0.0.0:8080
```
然后在插件「设置」页开启 **同步到自建排行榜**，填入你的地址，点击「立即同步」即可。

## 卸载
- Windows：`powershell -NoProfile -ExecutionPolicy Bypass -File ./uninstall.ps1`（加 `-PurgeData` 同时删除本地设置）
- macOS / Linux：`sh ./uninstall.sh`（加 `--purge` 同时删除本地设置）

## 目录结构
```text
agy-token-board/
├── plugin.json                    # 插件清单
├── install.ps1 / install.sh       # 一键安装脚本
├── uninstall.ps1 / uninstall.sh   # 卸载脚本
├── assets/logo.svg                # 插件图标
├── sidecars/token_board/          # 侧边栏插件（本地统计 + 可选同步 + 苹果风 UI）
├── server/
│   ├── server.py                  # 零依赖排行榜服务端 (Python 3 + SQLite WAL)
│   ├── index.html                 # 极简排行榜网页（自动适配深浅色）
│   └── cloudflare-worker/         # Cloudflare Workers + D1 免费公网版
└── scripts/
    └── sync_tokens.ps1            # Windows 独立同步脚本（未装插件的设备也可用）
```

## License
MIT