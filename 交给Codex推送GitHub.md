# 推送 X 统一助手到 GitHub（给 Codex 的说明）

目标仓库：https://github.com/bljping1/x-unified-assistant （私有，main 分支）
本地目录：/Users/canghai/Documents/Codex/2026-09-26/new-chat/outputs/X统一助手 2 （从 0.9.7 起这是唯一的主文件夹，Chrome 也从这里的 extension 加载；旧的「X统一助手」文件夹已停用，不要再从那里提交）。
`.gitignore` 已写好：backups/、dist/、verification/、本机AI检测结果.txt 不上传。

请在本文件夹执行：

```sh
git status --short | head -60        # 确认没有 backups/ dist/ verification/ 本机AI检测结果.txt
git add -A
git commit -m "X 统一助手 0.9.7：按数据挑「我的风格」例句，我的风格单独显示"
git push origin main
gh release create v0.9.7 "dist/X-unified-assistant-0.9.7.zip" --repo bljping1/x-unified-assistant \
  --title "X 统一助手 0.9.7" --notes "我的风格新增「从我的帖子里挑例句」（按浏览、点赞、回复挑表现最好的原创和回复）；我的风格不再藏在 API 直连设置里。详见 0.9.7验证报告.md。"
```

注意：不要上传任何 API Key；扩展的密钥只存在浏览器本机存储里，本机连接器的设置在 ~/Library/Application Support/XSuiteAI，都不在这个文件夹中。
