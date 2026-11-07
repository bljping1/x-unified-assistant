#!/usr/bin/env python3
"""Manual macOS Native Messaging registration. Preview is the default."""
import argparse
import json
import os
from pathlib import Path
import re
import shlex
import sys
import tempfile

NAME = 'com.canghai.x_suite'
BROWSERS = {'chrome': 'Google/Chrome/NativeMessagingHosts', 'edge': 'Microsoft Edge/NativeMessagingHosts'}


def registration(extension_id, browser, home=None, python=None):
    # extension_id 可以是一个 ID，也可以是多个（例如「X统一助手」和「X统一助手 2」两份）。
    ids = [extension_id] if isinstance(extension_id, str) or extension_id is None else list(extension_id)
    if not ids or not all(re.fullmatch(r'[a-p]{32}', value or '') for value in ids) or browser not in BROWSERS:
        raise ValueError('扩展 ID 必须是 32 位 a–p 字母，浏览器必须是 chrome 或 edge。')
    ids = list(dict.fromkeys(ids))
    home = Path.home() if home is None else Path(home)
    origins = ['chrome-extension://' + value + '/' for value in ids]
    directory = home / 'Library' / 'Application Support'
    launcher = directory / 'XSuiteAI' / ('launcher-' + browser)
    target = directory / BROWSERS[browser] / (NAME + '.json')
    manifest = {'name': NAME, 'description': 'X 统一助手本机 AI 连接器', 'path': str(launcher),
                'type': 'stdio', 'allowed_origins': origins}
    host = Path(__file__).resolve().with_name('host.py')
    # Fixed launcher only. Browser arguments are forwarded as individual arguments.
    command = 'exec ' + shlex.quote(python or sys.executable) + ' -I ' + shlex.quote(str(host)) + ''.join(' --allowed-origin ' + shlex.quote(o) for o in origins) + ' "$@"\n'
    return target, launcher, manifest, '#!/bin/sh\n' + command


def atomic_write(path, text, mode):
    fd, temporary = tempfile.mkstemp(prefix='.x-suite-', dir=path.parent)
    try:
        os.fchmod(fd, mode)
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            stream.write(text); stream.flush(); os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def main():
    parser = argparse.ArgumentParser(description='手动注册本机连接器；不加 --apply 只显示预览。')
    parser.add_argument('--extension-id', required=True)
    parser.add_argument('--browser', choices=list(BROWSERS), default='chrome')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--replace', action='store_true', help='明确替换同名的旧连接器注册')
    args = parser.parse_args()
    try:
        if sys.platform != 'darwin':
            raise ValueError('本注册脚本仅支持 macOS。')
        target, launcher, manifest, script = registration(args.extension_id, args.browser)
        print(json.dumps({'registration': str(target), 'manifest': manifest}, ensure_ascii=False, indent=2))
        if not args.apply:
            print('仅预览；确认路径和扩展 ID 后加 --apply 执行。'); return 0
        if any(path.is_symlink() for path in (target, launcher, launcher.parent, target.parent)):
            raise ValueError('拒绝写入符号链接。')
        if not args.replace and (target.exists() or launcher.exists()):
            raise ValueError('同名连接器已存在；检查后用 --replace 明确替换。')
        launcher.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = launcher.parent.stat()
        if info.st_mode & 0o077 or info.st_uid != os.getuid():
            raise ValueError('XSuiteAI 目录须由当前用户拥有且权限为 0700。')
        target.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(launcher, script, 0o700)
        atomic_write(target, json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', 0o600)
        print('已注册指定扩展来源；未启动浏览器、未调用模型。重新加载扩展后检查连接。')
        return 0
    except (ValueError, OSError) as error:
        # Error messages here contain only user-chosen registration paths, never AI credentials.
        print('注册未完成：' + str(error), file=sys.stderr); return 1


if __name__ == '__main__':
    sys.exit(main())
