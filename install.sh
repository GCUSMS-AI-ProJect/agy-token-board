#!/usr/bin/env sh
set -eu

PLUGIN_ID="agy-token-board"
BRANCH="${BRANCH:-main}"
SERVER_URL=""
NICKNAME=""

while [ $# -gt 0 ]; do
  case "$1" in
    --server-url)
      SERVER_URL="${2:-}"
      shift 2
      ;;
    --nickname)
      NICKNAME="${2:-}"
      shift 2
      ;;
    --branch)
      BRANCH="${2:-main}"
      shift 2
      ;;
    *)
      shift
      ;;
  esac
done

TARGET_DIR="$HOME/.gemini/config/plugins/$PLUGIN_ID"
DATA_DIR="$HOME/.gemini/antigravity/plugin_data/$PLUGIN_ID"
SETTINGS_PATH="$DATA_DIR/settings.json"
REPO_TAR_URL="https://github.com/GCUSMS-AI-ProJect/agy-token-board/archive/refs/heads/$BRANCH.tar.gz"

TMP_DIR=""
cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

SCRIPT_DIR=""
if [ -n "${0:-}" ] && [ -f "$0" ]; then
  SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/plugin.json" ]; then
  SRC_DIR="$SCRIPT_DIR"
  echo "[Token Board] 使用本地目录安装: $SRC_DIR"
else
  echo "[Token Board] 正在从 GitHub 下载安装包..."
  TMP_DIR="$(mktemp -d)"
  curl -fsSL "$REPO_TAR_URL" | tar -xz -C "$TMP_DIR"
  SRC_DIR="$(find "$TMP_DIR" -maxdepth 2 -name plugin.json -exec dirname {} \; | head -n 1)"
  if [ -z "$SRC_DIR" ]; then
    echo "[错误] 安装包中未找到 plugin.json" >&2
    exit 1
  fi
fi

mkdir -p "$(dirname "$TARGET_DIR")"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"

for entry in plugin.json package.json LICENSE README.md assets sidecars; do
  if [ -e "$SRC_DIR/$entry" ]; then
    cp -R "$SRC_DIR/$entry" "$TARGET_DIR/$entry"
  fi
done

if [ -n "$SERVER_URL" ] || [ -n "$NICKNAME" ]; then
  mkdir -p "$DATA_DIR"
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$SETTINGS_PATH" "$SERVER_URL" "$NICKNAME" << 'PY'
import json, os, socket, sys, uuid
path, url, nick = sys.argv[1], sys.argv[2].strip().rstrip("/"), sys.argv[3].strip()
host = socket.gethostname() or "device"
data = {
    "syncEnabled": False,
    "serverUrl": "",
    "userId": str(uuid.uuid4()),
    "nickname": host,
    "deviceId": host,
    "lastSyncAt": None,
    "lastSyncError": "",
    "lastAccepted": 0,
}
if os.path.exists(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            data.update(json.load(f))
    except Exception:
        pass
if url:
    data["serverUrl"] = url
if nick:
    data["nickname"] = nick
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
PY
  fi
fi

echo ""
echo "[成功] Token Board 已安装到: $TARGET_DIR"
echo "下一步：重启 Antigravity 或在 Plugins 页面启用 Token Board，即可在右侧栏打开面板。"