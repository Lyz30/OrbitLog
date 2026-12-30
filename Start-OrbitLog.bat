@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "dist\server\index.js" (
  echo [OrbitLog] 首次启动，正在构建...
  call npm.cmd run build
)
node scripts\launch-desktop.mjs
