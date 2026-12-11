# 电脑上直接演示（无需树莓派）：.\scripts\run-sim.ps1
param(
  [string]$Server = "",
  [string]$Name = "桌面提醒器（电脑演示）",
  [switch]$Png
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$env:PYTHONPATH = $root
if (-not $env:LITTLEHANDY_HOME) { $env:LITTLEHANDY_HOME = Join-Path $root ".runtime" }
if ($Server) { $env:LITTLEHANDY_SERVER = $Server }

Write-Host "== LittleHandy 电脑演示版 ==" -ForegroundColor Cyan
Write-Host "本地数据: $env:LITTLEHANDY_HOME"
Write-Host "按键: A=上一屏 S=确认 D=跳过 F=下一屏（按住 0.6s 触发长按功能）"
Write-Host "      也可以点画面底部的四个按键框；关闭窗口即退出。"
if ($Png) {
  Write-Host "PNG 模式：帧写入 $env:LITTLEHANDY_HOME\frames" -ForegroundColor Yellow
  Push-Location $root
  python -m littlehandy --profile sim --renderer png --name $Name
  Pop-Location
  return
}

Push-Location $root
try {
  python -m littlehandy --profile sim --renderer tk --name $Name
} finally {
  Pop-Location
}
