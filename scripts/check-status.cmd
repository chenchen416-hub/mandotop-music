@echo off
chcp 65001 >nul
setlocal
set "PROJECT_DIR=%~dp0.."
set "VBS_SCRIPT=%~dp0start-hidden.vbs"

echo ==================================================
echo   华语拾光 PWA 服务状态检查 / 一键拉起
echo ==================================================
echo.

powershell -NoProfile -Command ^
  "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:5173/api/network-info' -TimeoutSec 2; Write-Host '[在线] 服务运行正常！' -ForegroundColor Green; Write-Host '  本机地址: http://localhost:5173'; foreach ($i in $r.interfaces) { $tag = if ($i.isHotspot) { 'iPhone 热点直连' } else { '局域网(' + $i.iface + ')' }; Write-Host ('  ' + $tag + ': ' + $i.url) }; exit 0 } catch { exit 1 }"

if %errorlevel% neq 0 (
  echo [未启动] 正在后台拉起华语拾光独立守护服务...
  wscript.exe "%VBS_SCRIPT%"
  timeout /t 3 /nobreak >nul
  powershell -NoProfile -Command ^
    "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:5173/api/network-info' -TimeoutSec 3; Write-Host '[已恢复] 服务已成功拉起！' -ForegroundColor Green; foreach ($i in $r.interfaces) { $tag = if ($i.isHotspot) { 'iPhone 热点直连' } else { '局域网(' + $i.iface + ')' }; Write-Host ('  ' + $tag + ': ' + $i.url) } } catch { Write-Host '[失败] 无法连接 5173 端口，请查看 logs\server-5173.log' -ForegroundColor Red }"
)

echo.
pause
