# 推送 X 统一助手到 GitHub（给 Codex 的说明）

目标仓库：https://github.com/bljping1/x-unified-assistant （私有，已建好，空仓库）
本地目录：就是这个文件夹（X统一助手），当前版本 0.9.2。`.gitignore` 已写好：backups/、dist/、verification/、界面预览.png 不上传。

请在本文件夹执行：

```sh
git init -b main
git add -A
git status --short | head -50        # 确认没有 backups/ dist/ verification/
git commit -m "X 统一助手 0.9.2：发帖助手、AI回复（一键直连 + 我的风格）、版本策略修复"
git remote add origin https://github.com/bljping1/x-unified-assistant.git
git push -u origin main
```

推送成功后发布安装包（需要 gh 已登录；没有 gh 就在网页 Releases 里手动上传）：

```sh
gh release create v0.9.2 "dist/X-unified-assistant-0.9.2.zip" --repo bljping1/x-unified-assistant \
  --title "X 统一助手 0.9.2" --notes "见 0.9.2验证报告.md。解压后在 chrome://extensions 加载 extension 文件夹。"
```

注意：不要上传任何 API Key；扩展的密钥只存在浏览器本机存储里，不在这个文件夹中。
