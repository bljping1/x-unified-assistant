# 推送 X 统一助手到 GitHub（给 Codex 的说明）

目标仓库：https://github.com/bljping1/x-unified-assistant （私有，已有提交）
本地目录：就是这个文件夹（X统一助手），当前版本 0.9.4。`.gitignore` 已写好：backups/、dist/、verification/ 不上传。

请在本文件夹执行（.git 已存在就跳过 init 和 remote add）：

```sh
git status --short | head -60        # 确认没有 backups/ dist/ verification/
git add -A
git commit -m "X 统一助手 0.9.4：成长看板、圈内榜、发帖助手接入 AI热点（aihot.news）"
git push origin main
```

推送成功后发布安装包（需要 gh 已登录；没有 gh 就在网页 Releases 里手动上传）：

```sh
gh release create v0.9.4 "dist/X-unified-assistant-0.9.4.zip" --repo bljping1/x-unified-assistant \
  --title "X 统一助手 0.9.4" --notes "见 0.9.4验证报告.md。解压后在 chrome://extensions 加载 extension 文件夹。"
```

注意：不要上传任何 API Key；扩展的密钥只存在浏览器本机存储里，不在这个文件夹中。
