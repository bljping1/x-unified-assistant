#!/bin/bash
# 双击运行：把 X 统一助手接到这台 Mac 上已登录的 ChatGPT（Codex）和 Claude（Claude Code）。
cd "$(dirname "$0")" || exit 1
PY=""
if /usr/bin/xcode-select -p >/dev/null 2>&1 && [ -x /usr/bin/python3 ]; then PY=/usr/bin/python3; fi
if [ -z "$PY" ]; then
  for c in /opt/homebrew/bin/python3 /usr/local/bin/python3; do [ -x "$c" ] && PY="$c" && break; done
fi
if [ -z "$PY" ]; then
  echo "没找到 Python 3。请先在「终端」运行 xcode-select --install 安装开发者工具，然后再双击本文件。"
else
  XSUITE_PYTHON="$PY" "$PY" -I native/setup_local.py
fi
echo
read -n 1 -s -r -p "按任意键关闭这个窗口……"
echo
