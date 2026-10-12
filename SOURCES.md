# 来源与修改边界

此包用于用户请求的本地功能整合，没有上传商店、推送仓库或向他人分发。未将许可未知的原扩展声明为本项目 MIT 开源。

| 来源 | 版本与本次用途 |
|---|---|
| 用户提供的 `blue-friends-0.2.35` | 关系管理、IndexedDB、检测、操作、历史、备份、分享；复制后适配统一入口和内嵌页面的可信消息校验。原策略服务、保护规则、执行门保留。 |
| 用户提供的 `chrome-mv3-prod` | 一键分发 0.1.0：保留 X 页内高级卡片编辑和目标平台适配；增加任务来源校验、每任务发布确认及 MV3 兼容修复。 |
| 用户提供的 `x-follow-status-0.1.0` | 双向关系解析与页面标签；扩展响应类型、限制缓存、按请求发起时的账号隔离。 |
| 用户提供的 `xfollow-0.6.35` | 作为功能参照，重叠检测与账号动作交给统一关系模块，没有并行运行第二个执行器。 |
| [XHunt 官方公开源码](https://github.com/AlphaHunt3/tweet-hunt-extension) | 作为非 Web3 功能与交互参照；没有复制其占位 API 或使用其私有服务，没有宣称复现其内部数据和评分。 |
| [X Viral Monitor](https://github.com/Icy-Cat/x-viral-monitor) | 0.8.0 参考免费流速徽章的平均值公式、数值格式及默认阈值；来源 commit `5788d9c529e91a309d1d08d2efc30174353d1f36`（1.18.14），MIT 许可保存在 `extension/vendor/x-viral-monitor/LICENSE`。自行实现主帖 DOM 归属、数值校验、动态更新及窄屏布局；未复制付费模块、网络请求、AI、自动更新器或用户数据。 |
| [NewsNow](https://github.com/newsnext/newsnow) | 0.4.0 国内热点使用公开部署的 `/api/s?id=weibo/zhihu/baidu/douyin` JSON 接口；独立编写适配、校验和缓存，没有复制其抓取实现、Cookie 或安装服务。 |
| [X榜单公开资料](https://github.com/jedeeai/xbangdan) / [网站](https://xbangdan.com/posts/) | 0.4.0 独立编写只读适配，使用网页公开引用的 `hot.json`；0.6.0 增加 X 右侧栏和 3 分钟可见轮询，频率依据官方 `llms.txt` 与 posts 页内联代码。署明第三方来源，保留排名和时间；未复制抓取后端或使用个人凭证。仓库公开资料不等于开源后端/数据再分发许可证，本包仅本地使用。 |
| 新增 `suite/` 与 `native/` | 统一导航、阅读数据、过滤、素材、AI 连接、创作入口及连接器，由本次任务编写。 |

输入四个扩展的路径是 `/Users/canghai/Documents/项目/X脚本/`，原件保持不变；摘要保存在 `SOURCE_BASELINE.json`。未复制任何个人扩展存储或模型认证数据。

原件内已有的作者署名和 Lucide 等许可文件保留。未在原蓝朋友、xfollow 和一键分发输入中确认完整的项目级许可证；后续对外再发布时需另行确认各来源授权。此次公开项目调研提到的 Extcom AI、twscrape、Twikit、MuteTheWeb、CLIProxyAPI、social-auto-upload、Postiz 没有被安装或作为依赖加入本包。
