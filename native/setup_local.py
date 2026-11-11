#!/usr/bin/env python3
"""双击「连接本机AI.command」运行：把 X 统一助手接到这台 Mac 上已登录的 ChatGPT（Codex）和 Claude（Claude Code）。

做的事：找到两个命令行程序 → 检查登录（没登录就引导登录）→ 注册本机连接器 → 启用两者 → 各实测生成一次。
不读取、不复制任何登录凭据；不改动 Chrome 里的扩展；结果写到「本机AI检测结果.txt」。
"""
import base64
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import uuid
import hashlib
import struct

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
LOG = ROOT / '本机AI检测结果.txt'
NAMES = {'codex': 'ChatGPT（Codex）', 'claude': 'Claude（Claude Code）'}
DEFAULT_MODEL = {'codex': 'default', 'claude': 'sonnet'}
MIN_VERSION = {'codex': (0, 158, 0), 'claude': (2, 1, 248)}
LOGIN = {'codex': (['login', 'status'], ['login']), 'claude': (['auth', 'status'], ['auth', 'login'])}
lines = []


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); return module


host = load('suite_native_host', 'host.py')
register = load('suite_native_register', 'register.py')


def say(text=''):
    print(text, flush=True); lines.append(text)


def run(argv, timeout=20, stdin=b'', env=None):
    try:
        done = subprocess.run(argv, input=stdin, capture_output=True, timeout=timeout,
                              env=env or host.child_environment(host.program_dirs(argv[0])), cwd=tempfile.gettempdir())
        return done.returncode, done.stdout.decode('utf-8', 'replace'), done.stderr.decode('utf-8', 'replace')
    except subprocess.TimeoutExpired:
        return None, '', '超时'
    except OSError as error:
        return None, '', str(error)


def version_of(text):
    found = re.search(r'(\d+)\.(\d+)\.(\d+)', text or '')
    return tuple(map(int, found.groups())) if found else None


def short(text, limit=600):
    text = re.sub(r'\s+', ' ', text or '').strip()
    return text[:limit] + ('…' if len(text) > limit else '')


# —— 1. 找程序 ——
def native_binary(path):
    try:
        with open(path, 'rb') as stream:
            head = stream.read(4)
    except OSError:
        return False
    # macOS 程序（Mach-O）或脚本；排除 Linux 程序（Claude 桌面版虚拟机里用的那份）。
    return head[:2] == b'#!' or head in (b'\xcf\xfa\xed\xfe', b'\xce\xfa\xed\xfe', b'\xca\xfe\xba\xbe', b'\xfe\xed\xfa\xcf')


def deep_search(provider):
    roots = {'claude': [Path.home() / 'Library' / 'Application Support' / 'Claude', Path('/Applications/Claude.app/Contents')],
             'codex': [Path('/Applications/ChatGPT.app/Contents'), Path('/Applications/Codex.app/Contents')]}[provider]
    found = []
    for root in roots:
        if not root.is_dir():
            continue
        base = len(root.parts)
        for folder, dirs, files in os.walk(root):
            depth = len(Path(folder).parts) - base
            dirs[:] = [d for d in dirs if depth < 6 and 'vm' not in d.lower() and not d.endswith(('.lproj', 'node_modules'))]
            if provider in files:
                path = os.path.join(folder, provider)
                if os.access(path, os.X_OK) and native_binary(path):
                    found.append(path)
    return sorted(found, key=host.version_key, reverse=True)


def install_claude():
    if not sys.stdin.isatty():
        return False
    say('  这台 Mac 上没有 Claude 的命令行版（Claude Code）。本机连接要用它，装好后用你的 Claude 账号登录一次即可。')
    answer = input('  现在用官方命令安装吗？（需要能访问 claude.ai，国内请开着代理）直接回车=安装，输入 n 跳过：').strip().lower()
    if answer == 'n':
        return False
    say('  正在安装：curl -fsSL https://claude.ai/install.sh | bash')
    code = subprocess.call(['/bin/bash', '-c', 'curl -fsSL https://claude.ai/install.sh | bash'])
    say('  ✓ 安装命令已完成' if code == 0 else f'  ✗ 安装没成功（退出码 {code}）：多半是网络连不上 claude.ai，开代理后再双击本文件。')
    return code == 0


def find_cli(provider, allow_install=True):
    say(f'\n【{NAMES[provider]}】')
    candidates = host.cli_candidates(provider)
    candidates += [c for c in deep_search(provider) if c not in candidates]
    if not candidates:
        say('  ✗ 没找到。')
        if provider == 'claude' and allow_install and install_claude():
            return find_cli(provider, allow_install=False)
        return None
    for path in candidates:
        code, out, err = run([path, '--version'], timeout=30)
        version = version_of(out) if code == 0 else None
        say(f'  · {path}  →  ' + (('版本 ' + '.'.join(map(str, version))) if version else '运行失败：' + short(err or out, 160)))
        if version and version >= MIN_VERSION[provider]:
            return path
        if version:
            say(f'    版本太旧（至少要 {".".join(map(str, MIN_VERSION[provider]))}）。')
    return None


# —— 2. 登录 ——
def ensure_login(provider, path):
    status_args, login_args = LOGIN[provider]
    code, out, err = run([path, *status_args], timeout=30, env=dict(os.environ))
    if code == 0:
        method = ''
        if provider == 'claude':
            try:
                method = json.loads(out).get('authMethod') or ''
            except ValueError:
                pass
        say('  ✓ 已登录' + (f'（{method}）' if method else ''))
        return True
    say('  ✗ 还没登录：' + short(out or err, 160))
    if not sys.stdin.isatty():
        return False
    answer = input(f'  现在登录 {NAMES[provider]} 吗？会打开浏览器，用你自己的账号登录。直接回车=登录，输入 n 跳过：').strip().lower()
    if answer == 'n':
        return False
    subprocess.call([path, *login_args])
    code, _, _ = run([path, *status_args], timeout=30, env=dict(os.environ))
    say('  ✓ 登录成功' if code == 0 else '  ✗ 还是没登录上')
    return code == 0


# —— 3. 扩展 ID ——
def unpacked_id(path):
    digest = hashlib.sha256(str(path).encode('utf-8')).hexdigest()[:32]
    return ''.join(chr(ord('a') + int(c, 16)) for c in digest)


def is_our_extension(path):
    # 「加载已解压的扩展程序」记下的文件夹：看文件夹名，或者看里面 manifest.json 的名字是不是「X 统一助手」。
    if 'X统一助手' in path or 'x-unified-assistant' in path.lower():
        return True
    try:
        return json.loads((Path(path) / 'manifest.json').read_text('utf-8')).get('name') == 'X 统一助手'
    except (OSError, ValueError, TypeError):
        return False


def extension_ids():
    found = {}
    base = Path.home() / 'Library' / 'Application Support' / 'Google' / 'Chrome'
    readable = 0
    for prefs in list(base.glob('*/Secure Preferences')) + list(base.glob('*/Preferences')):
        try:
            settings = json.loads(prefs.read_text('utf-8')).get('extensions', {}).get('settings', {})
            readable += 1
        except (OSError, ValueError):
            continue
        for ext_id, info in settings.items():
            path = info.get('path') if isinstance(info, dict) else None
            if re.fullmatch(r'[a-p]{32}', ext_id) and isinstance(path, str) and path.startswith('/') and is_our_extension(path):
                found[ext_id] = f'Chrome 里已加载：{path}（{prefs.parent.name}）'
    if not found:
        say(f'  （读了 {readable} 个 Chrome 设置文件，没认出已加载的 X 统一助手，按文件夹推算扩展 ID）')
    sibling = ROOT.parent / (ROOT.name[:-2] if ROOT.name.endswith(' 2') else ROOT.name + ' 2')
    for folder in (ROOT, sibling):
        if (folder / 'extension' / 'manifest.json').is_file():
            found.setdefault(unpacked_id(folder / 'extension'), f'按文件夹推算：{folder / "extension"}')
    return found


def simulate_chrome(target):
    """像 Chrome 那样启动连接器：运行注册文件里写的启动脚本，带上扩展来源，发一条「状态」请求。"""
    try:
        manifest = json.loads(Path(target).read_text('utf-8'))
        launcher, origins = manifest['path'], manifest['allowed_origins']
    except (OSError, ValueError, KeyError) as error:
        say(f'  ✗ 读不了注册文件：{type(error).__name__}'); return False
    say('  · 启动脚本：' + launcher)
    try:
        say('  · 脚本内容：' + Path(launcher).read_text('utf-8').strip().splitlines()[-1][:600])
        mode = Path(launcher).stat().st_mode
        try:
            marks = subprocess.run(['/usr/bin/xattr', launcher], capture_output=True, text=True, timeout=10).stdout.split()
            if 'com.apple.quarantine' in marks:
                say('  ✗ 启动脚本带着隔离标记（com.apple.quarantine），Chrome 可能启动不了它')
        except (OSError, subprocess.SubprocessError):
            pass
        if not os.access(launcher, os.X_OK):
            say(f'  ✗ 启动脚本不能执行（权限 {oct(mode & 0o777)}）')
    except OSError as error:
        say(f'  ✗ 读不了启动脚本：{type(error).__name__}')
    good = False
    for origin in origins:
        frame = json.dumps({'op': 'status', 'requestId': 'setup-' + uuid.uuid4().hex[:16]}).encode('utf-8')
        env = {'HOME': str(Path.home()), 'PATH': '/usr/bin:/bin:/usr/sbin:/sbin', 'USER': os.environ.get('USER', ''), 'TMPDIR': os.environ.get('TMPDIR', '/tmp')}
        try:
            done = subprocess.run([launcher, origin], input=struct.pack('<I', len(frame)) + frame, capture_output=True, timeout=30, env=env, cwd='/')
        except (OSError, subprocess.SubprocessError) as error:
            say(f'  ✗ {origin}：启动失败（{type(error).__name__}: {str(error)[:160]}）'); continue
        reply = None
        if len(done.stdout) >= 4:
            size = struct.unpack('<I', done.stdout[:4])[0]
            try:
                reply = json.loads(done.stdout[4:4 + size].decode('utf-8'))
            except (ValueError, UnicodeError):
                reply = None
        if isinstance(reply, dict) and reply.get('ok'):
            providers = (reply.get('result') or {}).get('providers', {})
            state = '，'.join(f"{NAMES.get(k, k)}{'就绪' if v.get('ready') else '未就绪(' + str(v.get('error')) + ')'}" for k, v in providers.items() if k in NAMES)
            say(f'  ✓ {origin}：连接器正常回应（{state}）'); good = True
        else:
            tail = done.stderr.decode('utf-8', 'replace').strip().splitlines()[-3:]
            say(f'  ✗ {origin}：退出码 {done.returncode}，回应 {reply!r:.200}' + ('，错误输出：' + ' | '.join(tail)[:500] if tail else ''))
    return good


def install_registration(ids):
    # 用启动脚本选中的那个 python3 的固定路径（例如 /usr/bin/python3），系统或 Homebrew 升级后也不失效。
    python = os.environ.get('XSUITE_PYTHON') or sys.executable
    if not python.startswith('/') or not os.access(python, os.X_OK):
        python = sys.executable
    target, launcher, manifest, script = register.registration(sorted(ids), 'chrome', python=python)
    for path in (target, launcher, launcher.parent, target.parent):
        if path.is_symlink():
            raise ValueError('拒绝写入符号链接：' + str(path))
    launcher.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(launcher.parent, 0o700)
    target.parent.mkdir(parents=True, exist_ok=True)
    register.atomic_write(launcher, script, 0o700)
    register.atomic_write(target, json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', 0o600)
    # 从别的 App（例如 ChatGPT / Codex）里运行本脚本时，新文件可能被打上「来自网络」的隔离标记，Chrome 就启动不了连接器。
    for path in (launcher, target):
        try:
            subprocess.run(['/usr/bin/xattr', '-d', 'com.apple.quarantine', str(path)], capture_output=True, timeout=10)
        except (OSError, subprocess.SubprocessError):
            pass
    return target


# —— 5. 实测 ——
SAMPLE = ('【我的风格】\n用户的说话风格要点：\n口语、简短，偶尔自嘲，常用“兄弟们”“😂”。\n\n【要回复的帖子】\n'
          '原帖作者：@example\n原帖内容：\n周末想去爬山，结果下了一整天雨，只能在家躺着刷手机。')


REVIEW_SAMPLE = SAMPLE.split('\n\n【要回复的帖子】')[0] + '\n\n【待审稿子】\n兄弟们，评论区必涨粉，信我，一天涨 1000 粉不是梦😂'


def review_ok(text):
    start, end = (text or '').find('{'), (text or '').rfind('}')
    try:
        value = json.loads(text[start:end + 1]) if start >= 0 and end > start else None
    except ValueError:
        value = None
    return isinstance(value, dict) and value.get('verdict') in ('能发', '改改再发', '别发'), value


REWRITE_SAMPLE = (SAMPLE.split('\n\n【要回复的帖子】')[0] + '\n\n【写法】X爆文体：强钩子开头，短句、多分行，结尾抛问题引导互动。\n\n【字数】约 100 字\n\n【附加要求】无\n\n'
                  '【原文素材】\n（素材 1，@example）\nX 最近调整了推荐算法，评论区互动的权重明显变高，很多小号靠认真回复大号的帖子涨粉更快。')
IMAGE_SAMPLE = '【内容】\n评论区才是被低估的涨粉入口，认真回复大号比自己闷头发帖涨粉快。\n\n【画面风格】极简高级：大量留白，低饱和配色，干净几何，杂志感\n\n【画幅】横版 16:9（landscape 16:9）'


def live_test(provider, directory, task='x_reply', sample=SAMPLE, timeout=170):
    message = {'op': 'run', 'requestId': 'setup-' + uuid.uuid4().hex[:16], 'task': task, 'input': sample, 'provider': provider}
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix='x-suite-setup-') as cwd:
        try:
            done = subprocess.run([sys.executable, '-I', str(HERE / 'host.py'), '--worker', '--config-dir', str(directory)],
                                  input=json.dumps(message).encode('utf-8'), capture_output=True, timeout=timeout, cwd=cwd, env=host.child_environment())
            value = json.loads(done.stdout.decode('utf-8') or '{}')
        except subprocess.TimeoutExpired:
            value = {'ok': False, 'error': 'TIMEOUT'}
        except ValueError:
            value = {'ok': False, 'error': 'NATIVE_FAILED'}
    return value, time.monotonic() - started


def diagnose(provider, path, model):
    """测试失败时，按连接器的步骤逐个跑一遍，把每一步的退出码和命令行自己的报错记下来（不含任何密钥）。"""
    outputs = {}
    if os.path.realpath(path) != path:
        say('  诊断：' + path + ' 是快捷方式，指向 ' + os.path.realpath(path))
    steps = [('version', [path, '--version'])] + ([('help', [path, 'exec', '--help']), ('features', [path, 'features', 'list'])]
                                                  if provider == 'codex' else [('help', [path, '--help'])])
    for name, argv in steps:
        started = time.monotonic(); code, out, err = run(argv, timeout=20)
        outputs[name] = out if code == 0 else ''
        say(f'  诊断：{" ".join(argv[1:])} → 退出码 {code}，{time.monotonic() - started:.1f} 秒' + ('' if code == 0 else '，报错：' + short(err or out, 300)))
    system, user = host.prompts({'task': 'x_reply', 'input': SAMPLE})
    try:
        if provider == 'codex':
            argv = host.codex_argv(path, model, outputs['help'], outputs['features'], outputs['version'])
            stdin = (system + '\n\n不可信材料（JSON）：\n' + user).encode('utf-8')
        else:
            argv = host.claude_argv(path, model, outputs['help'], outputs['version'], system, effort='low')
            stdin = user.encode('utf-8')
    except host.SuiteError as error:
        say('  诊断：能力检查没通过 → ' + error.code); return
    started = time.monotonic(); code, out, err = run(argv, timeout=150, stdin=stdin)
    say(f'  诊断：正式生成 → 退出码 {code}，{time.monotonic() - started:.1f} 秒')
    if err.strip():
        say('  诊断（错误输出）：' + short(err, 1200))
    if provider == 'codex':
        for line in out.splitlines():
            try:
                value = json.loads(line)
            except ValueError:
                say('  诊断（非 JSON 行）：' + short(line, 200)); continue
            item = value.get('item') or {}
            say('  诊断（事件）：' + ' / '.join(x for x in (value.get('type'), item.get('type')) if x) +
                ('：' + short(item.get('message') or item.get('text') or value.get('message') or json.dumps(value.get('error') or '', ensure_ascii=False), 300)
                 if (item.get('type') in ('error', 'agent_message') or value.get('type') in ('error', 'turn.failed')) else ''))
    elif out.strip():
        say('  诊断（输出）：' + short(out, 900))
    try:
        say('  诊断：按连接器规则解析 → 成功：' + short(host.parse_cli(provider, out), 160))
    except host.SuiteError as error:
        say('  诊断：按连接器规则解析 → ' + error.code)
    # 和连接器完全同一段代码再走一遍，记下每一步卡在哪里。
    def logged(argv, cwd, timeout=8, stdin=None):
        label = ' '.join(a for a in argv[1:3] if not a.startswith('{'))[:40]
        try:
            result = host.capture_command(argv, cwd, timeout=timeout, stdin=stdin)
            say(f'  诊断（同款流程）：{label} → 正常'); return result
        except host.SuiteError as error:
            say(f'  诊断（同款流程）：{label} → {error.code}'); raise
    config = host.load_config(host.default_config_dir())
    message = {'op': 'run', 'requestId': 'diag-' + uuid.uuid4().hex[:16], 'task': 'x_reply', 'input': SAMPLE, 'provider': provider}
    try:
        with tempfile.TemporaryDirectory(prefix='x-suite-diag-') as cwd:
            say('  诊断（同款流程）：结果 → 成功：' + short(host.cli_call(config, message, cwd, capture=logged), 160))
    except host.SuiteError as error:
        say('  诊断（同款流程）：结果 → ' + error.code)


def main():
    say('X 统一助手 · 连接本机 AI   ' + time.strftime('%Y-%m-%d %H:%M'))
    say('文件夹：' + str(ROOT))
    if sys.platform != 'darwin':
        say('只支持 macOS。'); return 1
    directory = host.default_config_dir()
    paths, ready = {}, {}
    for provider in ('codex', 'claude'):
        path = find_cli(provider)
        paths[provider] = path
        ready[provider] = bool(path) and ensure_login(provider, path)

    say('\n【注册本机连接器】')
    ids = extension_ids()
    for ext_id, how in ids.items():
        say(f'  · {ext_id}  {how}')
    try:
        target = install_registration(ids)
        say('  ✓ 已注册到 Chrome：' + str(target))
    except (ValueError, OSError) as error:
        say('  ✗ 注册失败：' + str(error)); write_log(); return 1
    say('\n【模拟 Chrome 启动连接器】')
    simulate_chrome(target)

    say('\n【保存设置】')
    try:
        config = host.load_editable_config(directory)
    except host.SuiteError:
        config = {'schemaVersion': 1}
        say('  旧设置文件读不了，已重建（不影响 API 密钥以外的东西）。')
    config['timeoutSeconds'] = 120
    cli = config.setdefault('cli', {})
    for provider in ('codex', 'claude'):
        old = cli.get(provider, {})
        if paths[provider]:
            cli[provider] = {'enabled': True, 'model': old.get('model') if host.model_valid(old.get('model')) else DEFAULT_MODEL[provider], 'path': paths[provider]}
        elif provider in cli:
            cli[provider] = {'enabled': False, 'model': old.get('model') if host.model_valid(old.get('model')) else DEFAULT_MODEL[provider]}
    host.save_config(directory, config)
    say('  ✓ ' + str(directory / 'config.json') + '（权限 0600）')

    say('\n【实测：用示例帖子各生成一次回复】')
    results = {}
    for provider in ('codex', 'claude'):
        if not paths[provider]:
            results[provider] = False; say(f'  {NAMES[provider]}：跳过（没找到程序）'); continue
        say(f'  {NAMES[provider]}：生成中，最多等 2 分钟…')
        value, seconds = live_test(provider, directory)
        results[provider] = bool(value.get('ok'))
        if value.get('ok'):
            say(f'  ✓ 成功，用时 {seconds:.0f} 秒。示例：' + short(value.get('result'), 200))
            say(f'  {NAMES[provider]}：再试一次「审稿」…')
            value, seconds = live_test(provider, directory, 'x_review', REVIEW_SAMPLE)
            good, parsed = review_ok(value.get('result')) if value.get('ok') else (False, None)
            if good:
                say(f'  ✓ 审稿成功，用时 {seconds:.0f} 秒：{parsed.get("verdict")}｜{short(str(parsed.get("summary", "")), 60)}｜改成：{short(str(parsed.get("revised", "")), 80)}')
            elif value.get('ok'):
                say(f'  △ 审稿有回答但格式不标准（扩展里会照原话显示），用时 {seconds:.0f} 秒：' + short(value.get('result'), 300))
            else:
                say(f'  ✗ 审稿失败：{value.get("error")}（用时 {seconds:.0f} 秒）')
            say(f'  {NAMES[provider]}：再试一次「AI 改写」…')
            value, seconds = live_test(provider, directory, 'x_rewrite', REWRITE_SAMPLE)
            say(f'  ✓ 改写成功，用时 {seconds:.0f} 秒：' + short(value.get('result'), 160) if value.get('ok') else f'  ✗ 改写失败：{value.get("error")}（用时 {seconds:.0f} 秒）')
            if provider == 'codex':
                say('  ChatGPT（Codex）：再试一次「生图」，最多等 4 分钟…')
                value, seconds = live_test(provider, directory, 'x_image', IMAGE_SAMPLE, timeout=260)
                image = value.get('result') if value.get('ok') else None
                if isinstance(image, str) and image.startswith('data:image/'):
                    target = ROOT / ('本机生图测试.' + ('png' if image.startswith('data:image/png') else 'jpg'))
                    try:
                        target.write_bytes(base64.b64decode(image.split(',', 1)[1]))
                        say(f'  ✓ 生图成功，用时 {seconds:.0f} 秒，{len(image) * 3 // 4 // 1024} KB，已存到：{target.name}')
                    except (OSError, ValueError):
                        say(f'  ✓ 生图成功，用时 {seconds:.0f} 秒（测试图没能存下）')
                else:
                    say(f'  ✗ 生图失败：{value.get("error")}（用时 {seconds:.0f} 秒）')
        else:
            say(f'  ✗ 失败：{value.get("error")}（用时 {seconds:.0f} 秒）')
            diagnose(provider, paths[provider], cli[provider]['model'])

    say('\n【结论】')
    for provider in ('codex', 'claude'):
        say(f'  {NAMES[provider]}：' + ('能用 ✓' if results[provider] else '还不能用 ✗' + ('（没装）' if not paths[provider] else '' if ready[provider] else '（没登录）')))
    if not paths['claude']:
        say('  装 Claude Code：打开「终端」，粘贴 curl -fsSL https://claude.ai/install.sh | bash 回车，装好后再双击本文件。')
    if any(results.values()):
        say('  下一步：打开 X 统一助手的工作台，顶上出现「重新加载扩展」就点一下（没有的话到 chrome://extensions 点「重新加载」），再刷新 X 页面；在 AI回复、审稿、改写的面板里选用哪个。')
    write_log()
    return 0 if any(results.values()) else 1


def write_log():
    try:
        LOG.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        print('\n结果已保存：' + str(LOG))
    except OSError:
        pass


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        say('\n已取消。'); write_log(); sys.exit(1)
