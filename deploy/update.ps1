# 服务端升级脚本：拉取最新代码、安装生产依赖，可选重启 PM2。
# 用法：powershell -ExecutionPolicy Bypass -File deploy/update.ps1
#       powershell -ExecutionPolicy Bypass -File deploy/update.ps1 -Restart
param([switch]$Restart)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

Write-Host '==> git pull --ff-only'
git pull --ff-only

Write-Host '==> npm ci --omit=dev'
npm ci --omit=dev

if ($Restart) {
  if (Get-Command pm2 -ErrorAction SilentlyContinue) {
    pm2 restart nutbot-server
    pm2 save
  } else {
    Write-Host '没有安装 PM2；请手动重启服务器进程。'
  }
} else {
  Write-Host '代码和依赖已更新。确认后重启服务器进程（或加 -Restart）。'
}
