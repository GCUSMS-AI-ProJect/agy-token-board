# Token Board (`agy-token-board`)

极简、苹果风格的 **Antigravity Token 与缓存命中率统计插件** —— 默认纯本地查看，可选接入自建排行榜（零依赖，树莓派即可跑）。

## 特点
- **不改 Antigravity 本体**：纯官方 `sidecar` 侧边栏插件，不用改快捷方式、不用注入 JS/CSS。
- **默认纯本地**：安装后不联网、不上传任何数据；开启同步前会展示完整的上报字段预览。
- **隐私优先**：只统计聚合数字（`inputTokens`、`cacheReadTokens`、`outputTokens`、`turns`、`model`、`day`），**绝不读取/上传对话内容、思考过程或邮箱**。
- **兼容目录联接（Junction）**：支持将 `.gemini\antigravity` 迁到其他盘符的用户。
- **极简自建榜服务端**：`server/server.py` 仅使用 Python 自带 `http.server` + `sqlite3`（WAL 模式），零第三方依赖，可轻松部署在树莓派 / NAS / 小 VPS。
- **多设备合并**：笔记本与台式机填写相同 `userId`、不同 `deviceId`，自动汇总到同一行并显示设备数。

## 目录结构
```text
agy-token-board/
├── plugin.json                    # 插件清单
├── assets/logo.svg                # 插件图标
├── sidecars/token_board/          # 侧边栏插件（本地统计 + 可选同步 + 苹果风 UI）
├── server/
│   ├── server.py                  # 零依赖排行榜服务端 (Python 3 + SQLite WAL)
│   └── index.html                 # 极简排行榜网页（自动适配深浅色）
└── scripts/
    └── sync_tokens.ps1            # Windows 独立同步脚本（未装插件的设备也可用）
```

## 安装插件
1. 将本仓库复制到 Antigravity 插件目录：
   - Windows：`%USERPROFILE%\.gemini\config\plugins\agy-token-board\`
   - macOS / Linux：`~/.gemini/config/plugins/agy-token-board/`
2. 在 Antigravity 的 **Customizations / Plugins** 页面找到 **Token Board** 并启用。
3. 在右侧辅助栏打开 **Token Board** 面板即可查看本机用量。

## 自建排行榜（可选）
在树莓派 / Linux 主机上：
```bash
mkdir -p ~/token-board
cp server/server.py server/index.html ~/token-board/
python3 ~/token-board/server.py   # 默认监听 http://0.0.0.0:8080
```
然后在插件「设置」页开启 **同步到自建排行榜**，填入你的地址（例如 `http://192.168.1.100:8080`），点击「立即同步」即可。

## License
MIT
