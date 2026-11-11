# 推送 X 统一助手到 GitHub（在终端里运行；也可以交给 Codex）

目标仓库：https://github.com/bljping1/x-unified-assistant （私有，main 分支）
本地目录：/Users/canghai/Documents/Codex/2026-09-26/new-chat/outputs/X统一助手 2 （从 0.9.7 起这是唯一的主文件夹，Chrome 也从这里的 extension 加载；旧的「X统一助手」文件夹已停用，不要再从那里提交）。
`.gitignore` 已写好：backups/、dist/、verification/、本机AI检测结果.txt、本机生图测试.* 不上传。

请在本文件夹执行：

```sh
git status --short | head -80        # 确认没有 backups/ dist/ verification/ 本机AI检测结果.txt 本机生图测试.*
git add -A
git commit -m "X 统一助手 1.0.0：粉丝体检（僵尸粉检测）、本机 AI 连接排错改进" \
  -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -m "Claude-Session: https://claude.ai/code/session_01D5M6zMmXJwPnnnh74hFWte"
git push origin main
gh release create v1.0.0 "dist/X-unified-assistant-1.0.0.zip" --repo bljping1/x-unified-assistant \
  --title "X 统一助手 1.0.0" --notes "新增粉丝体检：给关注你的账号打僵尸分并列出理由（只检查、不移除）。本机 AI 连不上时报错更具体，连接脚本会模拟 Chrome 启动连接器。详见 1.0.0验证报告.md。"
```

注意：不要上传任何 API Key；扩展的密钥只存在浏览器本机存储里，本机连接器的设置在 ~/Library/Application Support/XSuiteAI，都不在这个文件夹中。
