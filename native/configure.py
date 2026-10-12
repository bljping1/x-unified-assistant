#!/usr/bin/env python3
"""Manual configuration only; never accepts a secret through command arguments."""
import argparse
import getpass
import importlib.util
from pathlib import Path
import sys

spec = importlib.util.spec_from_file_location('suite_native_host', Path(__file__).with_name('host.py'))
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


def main():
    parser = argparse.ArgumentParser(description='配置 X 统一助手 AI；API 密钥通过隐藏终端输入。')
    parser.add_argument('--provider', choices=['api', 'codex', 'claude'], required=True)
    parser.add_argument('--protocol', choices=['chat-completions', 'responses', 'anthropic'])
    parser.add_argument('--base-url', help='API 基础地址，例如 https://api.openai.com/v1')
    parser.add_argument('--model', required=True)
    parser.add_argument('--timeout', type=int, default=90, help='10–120 秒；到期终止请求进程组')
    parser.add_argument('--max-output-tokens', type=int, default=2048)
    parser.add_argument('--proxy', help='仅 API：本机代理，例如 http://127.0.0.1:7890；传空字符串清除。省略则保留原设置')
    parser.add_argument('--enable-cli', action='store_true', help='仅适用于 CLI，显式允许调用本机 CLI；默认关闭')
    parser.add_argument('--config-dir', type=Path, default=host.default_config_dir())
    args = parser.parse_args()
    if not host.model_valid(args.model):
        parser.error('模型名称无效。')
    if not 10 <= args.timeout <= 120 or not 128 <= args.max_output_tokens <= 8192:
        parser.error('超时或输出上限超出范围。')
    try:
        try:
            config = host.load_config(args.config_dir)
        except host.SuiteError as error:
            if error.code != 'NOT_CONFIGURED':
                raise
            config = {'schemaVersion': 1}
        config['timeoutSeconds'] = args.timeout
        if args.provider == 'api':
            if args.proxy and not host.proxy_valid(args.proxy):
                parser.error('代理只能是本机 HTTP 地址，例如 http://127.0.0.1:7890。')
            if not args.protocol or not args.base_url or args.enable_cli:
                parser.error('API 需要 --protocol 和 --base-url，不能使用 --enable-cli。')
            host.endpoint(args.base_url, args.protocol)
            if not sys.stdin.isatty():
                parser.error('请在交互终端运行配置命令；不从管道或命令参数接收密钥。')
            secret = getpass.getpass('API 密钥（输入不显示）：')
            previous_proxy = config.get('api', {}).get('proxy')
            config['api'] = {'protocol': args.protocol, 'baseURL': args.base_url, 'model': args.model,
                             'apiKey': secret, 'maxOutputTokens': args.max_output_tokens}
            proxy = previous_proxy if args.proxy is None else args.proxy
            if proxy:
                config['api']['proxy'] = proxy
        else:
            if args.protocol or args.base_url or args.proxy is not None:
                parser.error('CLI 不接受 API 地址、协议或代理参数。')
            config.setdefault('cli', {})[args.provider] = {'enabled': args.enable_cli, 'model': args.model}
        host.save_config(args.config_dir, config)
        print('已保存独立配置：' + str(args.config_dir / 'config.json'))
        print('文件权限 0600；未调用模型、未读取或更改现有 CLI 登录凭据。')
        if args.provider != 'api':
            print('CLI 已显式启用；实际调用前仍需通过能力检查。' if args.enable_cli else 'CLI 保持关闭。')
        return 0
    except host.SuiteError as error:
        print('配置未完成：' + error.code, file=sys.stderr)
        return 1
    except (OSError, EOFError, KeyboardInterrupt):
        print('配置未完成；未输出密钥。', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
