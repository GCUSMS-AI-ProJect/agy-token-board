#!/usr/bin/env sh
set -eu

PLUGIN_ID="agy-token-board"
TARGET_DIR="$HOME/.gemini/config/plugins/$PLUGIN_ID"
DATA_DIR="$HOME/.gemini/antigravity/plugin_data/$PLUGIN_ID"
PURGE=0

for arg in "$@"; do
  if [ "$arg" = "--purge" ]; then
    PURGE=1
  fi
done

if [ -d "$TARGET_DIR" ]; then
  rm -rf "$TARGET_DIR"
  echo "[已卸载] $TARGET_DIR"
else
  echo "[提示] 未找到插件目录: $TARGET_DIR"
fi

if [ "$PURGE" -eq 1 ] && [ -d "$DATA_DIR" ]; then
  rm -rf "$DATA_DIR"
  echo "[已清理数据] $DATA_DIR"
elif [ -d "$DATA_DIR" ]; then
  echo "[保留设置] $DATA_DIR（如需一并删除请加 --purge）"
fi