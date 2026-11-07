# 推送 X 统一助手到 GitHub（给 Codex 的说明）

目标仓库：https://github.com/bljping1/x-unified-assistant （私有，main 分支最新提交 7d7440a = 0.9.4）
本地目录：就是这个文件夹（X统一助手），当前版本 0.9.6。`.gitignore` 已写好：backups/、dist/、verification/、本机AI检测结果.txt 不上传。

请在本文件夹执行：

```sh
git status --short | head -60        # 确认没有 backups/ dist/ verification/ 本机AI检测结果.txt
git add -A
git commit -m "X 统一助手 0.9.6：本机 ChatGPT / Claude 可切换、发帖框审稿、网页版"
git push origin main
```

推送成功后发布安装包（需要 gh 已登录；没有 gh 就在网页 Releases 里手动上传）：

```sh
gh release create v0.9.6 "dist/X-unified-assistant-0.9.6.zip" --repo bljping1/x-unified-assistant \
  --title "X 统一助手 0.9.6" --notes "本机 ChatGPT / Claude 可切换（双击 连接本机AI.command 接好），X 发帖框新增「审稿」，附网页版代码。详见 0.9.5验证报告.md、0.9.6验证报告.md。解压后在 chrome://extensions 加载 extension 文件夹。"
```

注意：不要上传任何 API Key；扩展的密钥只存在浏览器本机存储里，本机连接器的设置在 ~/Library/Application Support/XSuiteAI，都不在这个文件夹中。
