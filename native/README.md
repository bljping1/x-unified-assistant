# 本机 AI 连接器

## 最简单：双击「连接本机AI.command」（0.9.5 起）

在 X统一助手 文件夹里双击 `连接本机AI.command`，它会：

1. 找到这台 Mac 上的 `codex`（ChatGPT / Codex 桌面版自带的也算）和 `claude`（Claude Code：官方安装器、Homebrew、npm，或 Claude 桌面版自带的那份）；
2. 检查是否已登录，没登录就打开浏览器让你用自己的账号登录；
3. 自动找到 Chrome 里已加载的扩展 ID，注册本机连接器（同时允许「X统一助手」「X统一助手 2」两份）；
4. 启用两者（ChatGPT 用 Codex 自己的默认模型，Claude 用 `sonnet`），并各用示例帖子实测生成一次；
5. 把结果写进 `本机AI检测结果.txt`。

之后在扩展的「AI / API 设置」、发帖助手或 X 页面的「AI回复」面板里选「本机 ChatGPT」「本机 Claude」或「API 直连」即可，三处同步。
X 发帖框（含回复框）工具栏里的「审稿」也用同一个选择（0.9.6 起），脚本会顺带实测一次审稿。

0.9.8 起「AI 改写」也走同一个选择；配图的「本机 ChatGPT 生图」只走 Codex：连接器只放开 Codex 自带的生图工具（其余工具全部关闭），生成后从 `~/.codex/generated_images` 取回最新的图，用 macOS 自带的 `sips` 按比例裁剪、压成 JPEG（≤700 KB）再交给扩展。脚本会顺带实测一次改写和生图，测试图存为「本机生图测试.jpg」。
本机方式用你已登录的账号，不需要 API Key；不读取、不复制登录凭据。

0.7.0 提供插件内 API 配置表单，保存与生成走同一套本机连接器。支持代码、mock 服务与隔离浏览器验证；本机注册和实际浏览器结果见上级目录的 `0.7.0验证报告.md`。未填写真实密钥、修改 CLI 登录或调用真实模型。

## 手动注册

需要 macOS 和 Python 3.9+。在 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions` 加载交付目录中的 `extension`，复制该扩展自己的 32 位 ID。以下命令中的 `YOUR_EXTENSION_ID` 必须替换成实际 ID。

在需要安装的机器上，从交付目录运行；不加 `--apply` 可先查看路径与来源：

```sh
python3 native/register.py --extension-id YOUR_EXTENSION_ID --browser chrome
python3 native/register.py --extension-id YOUR_EXTENSION_ID --browser chrome --apply
```

Edge 改用 `--browser edge`。仅注册精确的 `chrome-extension://<ID>/` 来源，不接受通配符。已有同名注册会拒绝覆盖；检查后可明确加 `--replace`。移动交付目录后需要重新注册，因为启动器引用当前 `native/host.py` 的绝对路径。

注册位置为用户目录 `Library/Application Support/Google/Chrome/NativeMessagingHosts/com.canghai.x_suite.json` 或 `Library/Application Support/Microsoft Edge/NativeMessagingHosts/com.canghai.x_suite.json`。本机启动器和 AI 配置位于 `Library/Application Support/XSuiteAI`。注册只写入指定扩展 ID 的 Native Messaging 清单和启动器，不启用 CLI、不创建 API 密钥。填写表单并保存后才会创建 `config.json`。

## 配置 API

推荐打开插件的“AI / API 设置”，选择“自配 API”，在“API 配置”填写协议、基础地址、模型和密码型密钥字段，再点“保存 API 配置”。X 页内悬浮栏也有“API 设置”直达入口。首次未配置时表单自动展开。保存只写本机配置，不调用模型；真正发送材料需另点“生成”。

表单只存在于本扩展的顶层 `suite/index.html`，X 网页和其他扩展不能通过消息保存配置。密钥通过 Native Messaging 发送到本机连接器，不进入 Chrome 扩展 storage、不回传或回填，保存后清空输入框。已有密钥时，同地址和协议可留空保留；地址或协议变动时必须重新输入。CLI 既有配置保持，超时字段由 API/CLI 共用。

配置目录须为 0700，`config.json` 为 0600；没有云同步或自动导出。它是权限保护的明文配置，并非加密保险库。扩展备份不包括此文件。终端配置仍可使用；密钥隐藏输入，不放在命令参数中：

```sh
python3 native/configure.py --provider api --protocol responses --base-url https://api.openai.com/v1 --model YOUR_MODEL
python3 native/configure.py --provider api --protocol chat-completions --base-url https://YOUR_API_HOST/v1 --model YOUR_MODEL
python3 native/configure.py --provider api --protocol anthropic --base-url https://api.anthropic.com/v1 --model YOUR_MODEL
```

每条命令会更新同一份 API 配置，按你所用服务选择一条。地址是协议基础地址，连接器分别追加 `/responses`、`/chat/completions` 或 `/messages`。默认超时 90 秒，可用 `--timeout 10..120`；默认输出上限 2048 tokens，可用 `--max-output-tokens 128..8192`。Chat Completions 使用 `max_completion_tokens`，不兼容此字段的服务需按服务契约适配。仅 HTTPS 或本机 loopback HTTP，禁止带账号密码/查询参数的地址；不跟随重定向，也不读取系统代理或 `HTTPS_PROXY` 环境变量。需要代理访问模型接口时（例如国内使用 OpenAI／Anthropic），加 `--proxy http://127.0.0.1:7890` 指定本机代理端口（仅允许本机 HTTP 代理；`--proxy ''` 清除）；扩展里保存 AI 设置不会清掉该代理。开启 TUN／全局模式时无需设置。

## 本机 CLI

先自行安装并登录官方 Codex/Claude CLI。连接器不读取、复制或改写登录文件，CLI 会按自身机制使用现有登录；不从浏览器接受命令、可执行路径或任意参数。CLI 默认关闭，使用以下命令明确启用（模型由你选择）：

```sh
python3 native/configure.py --provider codex --model YOUR_CODEX_MODEL --enable-cli
python3 native/configure.py --provider claude --model YOUR_CLAUDE_MODEL --enable-cli
```

省略 `--enable-cli` 可关闭对应 CLI。状态检查仅查找程序，不调用模型；首次及每次真实请求会先读取 CLI 帮助、版本与能力清单。Codex 要求版本至少 0.158.0，且所有必需 flag 存在；Claude 要求至少 2.1.248，且帮助列出所需参数。缺任一项就返回 `CLI_CAPABILITY_UNSUPPORTED`；未安装返回 `CLI_NOT_FOUND`，绝不回退另一提供方。

Codex 使用 `exec --ignore-user-config --ignore-rules --ephemeral --sandbox read-only --skip-git-repo-check`，关闭 shell、exec、hooks、插件及分享、apps、浏览器、计算机、图片、记忆、多代理、目标管理、worktrees 等特性；禁用 web search，清空 MCP 配置、通知命令，并跳过宿主技能发现。材料只走 stdin，模型名按白名单字符验证。

Claude 使用 `-p --safe-mode --tools '' --disallowedTools '*' --strict-mcp-config` 和空 MCP 配置、空 settings sources、`disableAllHooks`，禁用 slash commands/Chrome/会话持久化，只取 JSON 的文本结果。这里使用保留已有登录的 safe mode；bare mode 按官方文档不读取 OAuth/Keychain，故不用于复用本机登录。

两种 CLI 都在新的临时 cwd 运行，使用固定参数数组和经过筛选的环境，工作进程及其 CLI 子进程属于同一进程组；取消、超时、浏览器断连都会停止该组。没有任意 shell 或工作区路径入口。此方案是应用层能力约束，并非全系统沙箱；组织托管政策、CLI 版本行为和上游服务仍是边界。CLI 输出一旦含工具事件或权限拒绝，结果不予采纳，不能将其当作已完成的纯文本请求。本次未实测真实模型与登录状态。

官方参数依据（核对日期 2026-09-26）：[Codex 配置参考](https://developers.openai.com/codex/config-reference/)、[Claude CLI 参考](https://code.claude.com/docs/en/cli-reference)、[Claude 非交互模式](https://code.claude.com/docs/en/headless)、[Claude hooks 禁用说明](https://code.claude.com/docs/en/hooks)。本机只读核对到 Codex `0.158.0-alpha.2.1`，当前 PATH 未找到 Claude。

## 请求和数据边界

扩展仅接受本扩展 HTML 页发送 `X_SUITE_AI`、`X_SUITE_AI_CANCEL`、`X_SUITE_AI_STATUS`；X 内容脚本不能直接调用 AI。新增 `X_SUITE_AI_CONFIG_GET` / `X_SUITE_AI_CONFIG_SAVE` 更严格限定为本扩展顶层 `suite/index.html`，映射为本机 `config_get/config_save` 操作；不能指定任意路径或 CLI 参数。支持 `summary/rewrite/reply/review/profile/qa/filter`，输入最多 80,000 字符。所有输出经 `textContent` 作为纯文本展示，不自动发布、取关或应用筛选。输入只在用户点击生成后送到选中的 API/CLI 服务；提供方的数据保留政策仍适用。

Native Messaging 使用 4 字节 little-endian 长度和 UTF-8 JSON，单帧最多 512 KiB。未知操作、多余字段、错误类型被拒绝。每份本机配置只运行一个请求；生成和表单保存使用同一个跨进程锁，冲突返回 `BUSY`。异常只返回枚举代码，不返回服务器响应体、stderr 或密钥。状态响应不包含密钥或完整配置；配置 GET/SAVE 只回传地址、协议、模型、限额与是否已有密钥。取消会停止本机工作进程，无法撤销服务端已经接收的请求或相关计费。

## 验证

```sh
node --test tests/ai*.test.mjs
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_native*.py' -v
```

测试使用 mock API/CLI 与临时配置，覆盖协议转换、framing、来源/字段验证、注入拒绝、取消/超时和进程组终止；它们不构成浏览器注册、真实 API 或真实 CLI 模型成功的证据。
