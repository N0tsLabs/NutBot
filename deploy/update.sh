#!/usr/bin/env bash
# 服务端升级脚本：拉取最新代码、安装生产依赖，可选重启 PM2/systemd。
# 用法：bash deploy/update.sh [--restart]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> git pull --ff-only"
git pull --ff-only

echo "==> npm ci --omit=dev"
npm ci --omit=dev

if [[ "${1:-}" == "--restart" ]]; then
  if command -v pm2 >/dev/null 2>&1; then
    pm2 restart nutbot-server
    pm2 save
  elif systemctl is-active --quiet n0ts 2>/dev/null; then
    sudo systemctl restart n0ts
  else
    echo "没有找到 PM2 或 n0ts systemd 服务；请手动重启。"
  fi
else
  echo "代码和依赖已更新。确认后重启服务器进程（或加 --restart）。"
fi
