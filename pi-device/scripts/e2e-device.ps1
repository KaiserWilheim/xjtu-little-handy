# 端到端验收：Pi 端全部测试 + 服务器设备接口测试 + 画面截图
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot          # pi-device
$app = Split-Path -Parent $root                    # xjtu-little-handy

Push-Location $root
try {
  if (-not $env:LITTLEHANDY_HOME) { $env:LITTLEHANDY_HOME = Join-Path $root ".runtime" }

  Write-Host "===== 1/4 Pi 端：语法 + 测试 =====" -ForegroundColor Cyan
  python -m compileall -q littlehandy tests
  if ($LASTEXITCODE -ne 0) { throw "Pi 端语法检查失败" }
  python tests/run_all.py
  if ($LASTEXITCODE -ne 0) { throw "Pi 端测试失败" }

  Write-Host ""
  Write-Host "===== 2/4 服务器端：语法检查 =====" -ForegroundColor Cyan
  $files = @(
    (Join-Path $app "server/lib/device.js"),
    (Join-Path $app "server/lib/events.js"),
    (Join-Path $app "server/lib/api.js")
  )
  foreach ($file in $files) {
    node --check $file
    if ($LASTEXITCODE -ne 0) { throw "语法错误: $file" }
    Write-Host "  ok $file"
  }

  Write-Host ""
  Write-Host "===== 3/4 服务器端：设备接口测试 =====" -ForegroundColor Cyan
  node (Join-Path $app "server/scripts/test-device.mjs")
  if ($LASTEXITCODE -ne 0) { throw "服务器设备接口测试失败" }

  Write-Host ""
  Write-Host "===== 4/4 渲染画面截图 =====" -ForegroundColor Cyan
  python -m littlehandy --preview (Join-Path $root "preview-out")

  Write-Host ""
  Write-Host "三端联调验收通过" -ForegroundColor Green
} finally {
  Pop-Location
}
