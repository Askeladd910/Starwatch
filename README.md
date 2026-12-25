# 巡星 Starwatch

> **此 Fork 修改了 X 同步。** 下方下载链接仍指向上游原版。要获取本分支的便携版，请在 Actions → Windows portable 中手动运行构建并下载产物。修改 Windows 手动 HTTP 代理设置后，请按 Ctrl + Q 完全退出巡星再启动。详见[联网说明](docs/PRIVACY.md)。

**Windows 上的个人 AI 行业阅读器** · v3.3.3 · Windows 10 / 11 x64 · Tauri 2 + Rust

早上用一份简报了解 AI 行业，白天追踪官方发布和关注的 X 账号。遇到英文长文，可以在同一个窗口离线翻译全文，按段落对照阅读。

[使用说明](docs/使用说明.txt) · [更新记录](CHANGELOG.md) · [隐私与数据](docs/PRIVACY.md) · [开发指南](docs/开发指南.md) · [版本管理](docs/版本管理教程.md) · [发布到 GitHub](docs/发布到GitHub.md)

**[下载安装版](https://github.com/1770968327/Starwatch/releases/latest/download/Starwatch-Setup.exe)** · [下载免安装版](https://github.com/1770968327/Starwatch/releases/latest/download/Starwatch.exe) · [发行说明与校验文件](https://github.com/1770968327/Starwatch/releases/latest) · [GPL-3.0-only](LICENSE)

![巡星每日早报，包含今日重点、来源原文与分组目录](docs/images/overview.png)

*每日早报界面示例。图中的新闻和回复为测试数据。*

## 下载与运行

无需登录 GitHub。两个版本使用同一份应用程序，均包含中英文字体和离线翻译模型。

| 版本 | 下载文件 | 使用方式 |
| --- | --- | --- |
| 安装版 · 约 84 MiB | [Starwatch-Setup.exe](https://github.com/1770968327/Starwatch/releases/latest/download/Starwatch-Setup.exe) | 选择安装目录和快捷方式，点击「立即安装」。可从 Windows 设置中卸载。 |
| 免安装版 · 约 95 MiB | [Starwatch.exe](https://github.com/1770968327/Starwatch/releases/latest/download/Starwatch.exe) | 保存到固定文件夹后双击启动。 |

<details>
<summary>预览安装器</summary>

![巡星安装器，含安装目录、桌面快捷方式和开始菜单选项](docs/images/setup.png)

</details>

两种版本均需 [Microsoft WebView2 运行时](https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/)。安装版使用 Windows 自带的 .NET Framework 4.x 显示向导，默认安装到当前账号的 %LOCALAPPDATA%\Programs\Starwatch。卸载保留订阅、收藏和设置。阅读和离线翻译无需 Node.js、Rust 或模型密钥。

打开「X 关注」管理账号，在「我的关注」添加关键词。需要手机提醒时，到「推送设置」配置企业微信群机器人或 Server 酱，先发送测试消息。

> v3.3.3 的 Windows 程序尚未进行代码签名。若出现[系统提示](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)，请先确认仓库和发布者可信，再按[校验步骤](docs/发布到GitHub.md)核对 SHA-256。

**换电脑**　程序与个人数据分开保存。只下载 EXE 时，收藏、订阅和设置不会从另一台电脑自动同步。需要在线摘要、手机推送或 Codex CLI 时，在新电脑上重新配置相应服务。详见[备份与隐私说明](docs/PRIVACY.md)。

**同机更新**　按 `Ctrl + Q` 完全退出，备份数据后，安装版重新运行新版安装器，便携版直接替换 EXE。首次从 1.x 或 2.x 升级到 3.x 会复制并校验旧数据库，旧库继续保留。避免同时运行两个版本，以免重复推送。

## 日常使用

| 入口 | 用法 |
| --- | --- |
| 新闻简报 | 默认启动页。中文概括搭配来源原文，展开「本期来源」查看占比，点账号跳到报道，多篇时可用方向键选择。支持导出整期 PNG 长图、Markdown 和每周回顾。 |
| X 关注 | 内置 28 个公开账号，支持搜索。优先查看官方账号与核心人物的本人答复，社区评论独立标注。首次同步不补发。 |
| 今日速览 | 查看关注的 X 原帖和产品官方动态。相似事件合并展示。新闻列表的「筛选 → 领域」可按分类查看。 |
| 订阅源 | 管理内置来源，添加公开 RSS 或 Atom 订阅，调整相关度和推广过滤，屏蔽特定发布方。 |
| 阅读页 | 在应用窗口内查看正文和目录。用「离线全文」翻译英文文章，切换中文、原文或双语对照，保留表格和代码。 |
| GitHub 项目 | 按 UI、功能、SEO、GEO 等用途筛选项目，查看近 14 天净增至少 2,000 星的飙升项目和经典工具。 |
| 设置 | 分别调整中英文字体、界面字号、标题和正文大小。可选 Codex CLI 或兼容 API，切换模型、测试延迟、查看用量。 |

按 `Ctrl + K` 搜索，`Esc` 返回列表，`Ctrl + ,` 打开设置。点击右上角双下箭头可收起到托盘。自动同步和提醒需要程序保持运行，休眠、断网或来源限流会影响时效。

在设置中选择已登录的 Codex CLI 和模型后，巡星默认在每天的早报时间整理一次。可在早报页单独关闭自动整理。应用需要保持运行或在当天稍后启动。自动整理遵守 Codex 用量保护，手动重新整理会额外调用一次。未配置或服务不可用时显示本地选编。早报的来源卡由原文摘录与可用配图排版生成。

每日早报和每周回顾把 Tibo（@thsottiaux）本人的额度重置预告，以及 DeepSeek、Gemini、Claude、GPT、Codex 发布新模型的消息放在最前面，同级按发布时间从新到旧排列。程序从原始标题和帖文识别发布事件，可能漏掉含蓄的说法。已屏蔽的内容仍会过滤。当日已生成的精编早报会在同步后补入遗漏的重点，标注「本地补充」，不会为此再次调用 Codex。

早报从最近 24 小时选取最多 72 条候选，每期最多展示 30 条。优先消息先占位，剩余名额按 X 官方与核心人物 50%、官网 30%、媒体 15%、社区和未证实线索 5% 的目标比例补足。普通消息优先保留重要回复，单个媒体订阅通常最多 3 条。原文取自订阅内容，中文来源保留中文。

内置产品更新包含 Cursor、Windsurf / Devin Desktop、Claude Code 和 Copilot。模型、开发者工具与创作工具覆盖 Grok、Kimi、GLM、Qwen、MiniMax、Mistral、MCP、Skills、LangChain、Runway、Figma 等。社区订阅包括 Hacker News 与 Reddit，访问受限时保留上次成功的内容。可在「订阅源」中管理来源。

公开 X 主页可能缺帖，受登录或付费限制的文章可能只有节选。相关度、去重和推广识别可能误判。GitHub 星数按页面显示的统计日期计算，遇到「今天的星数快照尚未发布」时可先看上一期数据。

当前源码中，X 主页只返回加载页，或请求超时、接收中断后重试仍失败时，内置账号默认使用第三方公开 RSS 索引查找帖文编号，再通过 X 读取预览。可在「X 关注 → 重要回复」关闭。极客公园拒绝直接访问时尝试 Google 新闻，两个 Reddit 社区展示 Hacker News 收录的原帖。索引会有延迟或遗漏，详见[联网说明](docs/PRIVACY.md)。

<details>
<summary>查看文章双语对照和字体设置</summary>

![同一窗口内的文章目录、英文原文和中文译文](docs/images/reading.png)

![中英文字体和三个字号的实时预览](docs/images/typography.png)

</details>

<details>
<summary>查看 GitHub 项目筛选和 Codex 用量</summary>

![GitHub 项目发现、搜索与组合筛选](docs/images/projects.png)

![按时间和模型查看 Codex 用量，使用隔离测试数据](docs/images/usage.png)

</details>

## 从源码构建

在 Windows x64 上准备 Node.js 24、npm、Git for Windows、Rust stable MSVC、Visual Studio C++ 桌面生成工具、Windows SDK、WebView2、.NET Framework 4.x 和 NSIS 3。首次构建需要联网。检查脚本后，在仓库根目录的 PowerShell 中依次运行。

```powershell
npm.cmd ci
npm.cmd run model:prepare
npm.cmd run fonts:prepare
npm.cmd run check
npm.cmd run test:engine
npm.cmd run pack
npm.cmd run test:setup
npm.cmd run test:ui
```

生成的安装版、便携版和两份 SHA-256 校验文件位于 `release/`。构建只写入本机。开发、专项测试和本地交付见[开发指南](docs/开发指南.md)。

| 目录 | 内容 |
| --- | --- |
| `src/` | React 界面、共享类型、内容筛选与排序规则 |
| `engine/` | Rust 核心引擎，负责 SQLite、同步、调度、翻译与凭据管理 |
| `src-tauri/` | Tauri 2 桌面窗口、托盘、通知和系统集成 |
| `assets/` | 界面素材、公开样例、许可文本和模型校验清单 |
| `scripts/`、`.githooks/` | 构建、测试、版本管理与提交前检查 |
| `docs/` | 使用、开发、隐私和发布文档，以及经过审核的截图 |

**维护仓库**　在可信的 Git 克隆中运行 `npm.cmd run repo:setup` 启用本地检查，再双击根目录的 `版本管理.cmd`。菜单可保存进度、检查隐私、备份历史和导出源码。发布 Windows 程序时请按[发布指南](docs/发布到GitHub.md)单独添加 Release 附件。

## 数据与许可

个人数据保存在 `%APPDATA%\Starwatch`，部分界面偏好由 WebView2 在本机保存。离线翻译在本机运行。启用在线翻译、Codex CLI 或第三方推送后，相关内容会发送给所选服务，可能产生费用。请先了解[数据去向](docs/PRIVACY.md)。

界面使用 [React](https://github.com/facebook/react)、[shadcn/ui](https://github.com/shadcn-ui/ui)、[Tailwind CSS 4](https://github.com/tailwindlabs/tailwindcss)、[Motion](https://github.com/motiondivision/motion) 和 [Lucide](https://github.com/lucide-icons/lucide)。内置[霞鹜 975 圆体](https://github.com/lxgw/975Yuan)、[Nunito](https://fontsource.org/fonts/nunito) 与 [OPUS-MT 英译中模型](https://huggingface.co/Xenova/opus-mt-en-zh)。另见[封面生成记录](assets/生成记录.md)。

自 v3.3.3 起，巡星自有代码按 [GNU 通用公共许可证第三版](LICENSE)（`GPL-3.0-only`）发布，不提供任何担保。分发修改后的程序时，请遵守 GPL 第三版并提供相应源码。可下载 [v3.3.3 对应源码](https://github.com/1770968327/Starwatch/archive/refs/tags/v3.3.3.zip)，或在各发行版的 **Assets** 中选择 **Source code**。

第三方软件、字体、模型和媒体内容遵循各自条款。随包许可见「设置 → 关于 → 许可清单」。旧版保留原发布内容及历史记录。
