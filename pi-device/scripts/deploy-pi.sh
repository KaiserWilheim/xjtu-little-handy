#!/usr/bin/env bash
# 在开发机执行：把 pi-device 同步到树莓派并装好开机自启
# 用法： ./scripts/deploy-pi.sh [pi@raspberrypi] [服务器地址]
set -euo pipefail

PI="$1"
[ -z "$PI" ] && PI="pi@raspberrypi"
SERVER="$2"
[ -z "$SERVER" ] && SERVER="https://cpd-ctcp.htxg.top/api"

HERE="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="/opt/littlehandy"

echo "==> 同步代码到 $PI:$TARGET"
ssh "$PI" "sudo mkdir -p $TARGET && sudo chown $(whoami):$(whoami) $TARGET"
rsync -av --delete --exclude '.runtime' --exclude '__pycache__' --exclude 'preview-out' \
  "$HERE/" "$PI:$TARGET/"

echo "==> 安装系统依赖（Pillow / luma.lcd / gpiozero）"
ssh "$PI" "sudo apt-get update -qq && sudo apt-get install -y -qq python3-pil python3-pip || true"
ssh "$PI" "pip3 install --break-system-packages -r $TARGET/requirements-pi.txt || pip3 install -r $TARGET/requirements-pi.txt"

echo "==> 安装 systemd 服务"
ssh "$PI" "sudo sed 's#@SERVER@#$SERVER#g' $TARGET/deploy/littlehandy.service | sudo tee /etc/systemd/system/littlehandy.service >/dev/null"
ssh "$PI" "sudo systemctl daemon-reload && sudo systemctl enable --now littlehandy"
ssh "$PI" "sudo systemctl --no-pager --lines=20 status littlehandy || true"

echo "==> 完成。看日志： ssh $PI journalctl -u littlehandy -f"
