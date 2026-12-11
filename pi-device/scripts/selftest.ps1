# 零硬件自检：语法 + 全部测试 + 8 张画面截图
param([string]$OutDir = "")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  if (-not $env:LITTLEHANDY_HOME) { $env:LITTLEHANDY_HOME = Join-Path $root ".runtime" }

  Write-Host "[1/3] 语法检查" -ForegroundColor Cyan
  python -m compileall -q littlehandy tests
  if ($LASTEXITCODE -ne 0) { throw "语法检查失败" }

  Write-Host "[2/3] 单元测试 + 假服务器端到端" -ForegroundColor Cyan
  python tests/run_all.py
  if ($LASTEXITCODE -ne 0) { throw "测试未通过" }

  $target = if ($OutDir) { $OutDir } else { Join-Path $root "preview-out" }
  Write-Host "[3/3] 渲染 8 个画面到 $target" -ForegroundColor Cyan
  python -m littlehandy --preview $target
  if ($LASTEXITCODE -ne 0) { throw "渲染失败" }

  Write-Host ""
  Write-Host "自检通过 · 截图在 $target" -ForegroundColor Green
} finally {
  Pop-Location
}
