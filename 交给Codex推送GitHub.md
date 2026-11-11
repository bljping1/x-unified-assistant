# 推送 X 统一助手到 GitHub（给 Codex 的说明）

目标仓库：https://github.com/bljping1/x-unified-assistant （私有，main 分支）
本地目录：/Users/canghai/Documents/Codex/2026-09-26/new-chat/outputs/X统一助手 2 （从 0.9.7 起这是唯一的主文件夹，Chrome 也从这里的 extension 加载；旧的「X统一助手」文件夹已停用，不要再从那里提交）。
`.gitignore` 已写好：backups/、dist/、verification/、本机AI检测结果.txt、本机生图测试.* 不上传。

请在本文件夹执行：

```sh
git status --short | head -80        # 确认没有 backups/ dist/ verification/ 本机AI检测结果.txt 本机生图测试.*
git add -A
git commit -m "X 统一助手 0.9.8 + 0.9.9：AI 改写与配图、X 页面内改写、爆文与账号监控、关键词搜索、工具箱、新版本提醒" \
  -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -m "Claude-Session: https://claude.ai/code/session_01D5M6zMmXJwPnnnh74hFWte"
git push origin main
gh release create v0.9.9 "dist/X-unified-assistant-0.9.9.zip" --repo bljping1/x-unified-assistant \
  --title "X 统一助手 0.9.9" --notes "包含 0.9.8：AI 改写（6 种写法 × 8 档字数、链接融合、角度生成）和配图（本机 ChatGPT 或图片 API）。0.9.9：改写直接嵌在 X 网页里（帖子下和发帖框里的「改写」）；爆文（本机爆文库、账号监控、关键词搜索）；工具箱（定时发帖提醒、图片水印、限流自查、海报卡片）；新版本提醒一键重新加载。详见 0.9.8验证报告.md、0.9.9验证报告.md。"
```

注意：不要上传任何 API Key；扩展的密钥只存在浏览器本机存储里，本机连接器的设置在 ~/Library/Application Support/XSuiteAI，都不在这个文件夹中。
