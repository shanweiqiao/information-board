# shanweiqiao 的个人主页

使用 [Navfolio](https://github.com/dodolalorc/astro-navfolio) 的绿色主题，由 GitHub Pages 托管。

- [个人主页](https://shanweiqiao.github.io/information-board/)
- [AI 动态](https://shanweiqiao.github.io/information-board/ai-watch/)
- [阅读与订阅](https://shanweiqiao.github.io/information-board/reading/)
- [人物近况](https://shanweiqiao.github.io/information-board/perspectives/)
- [大模型接入](https://shanweiqiao.github.io/information-board/model-access/)
- [爱好](https://shanweiqiao.github.io/information-board/bookshelf/)

[经典高引论文](https://shanweiqiao.github.io/information-board/reading/#reader-classics-heading)与最新 arXiv 论文、动态引用榜分别维护。首次打开以 Transformer 为中心，显示 2016–2018 年的代表作。每篇的「看同期论文」切换中心，可按年代、研究方向、方法、第一作者和引用数浏览。中文和英文共用 [精选目录](data/reader-classics.json)。年份对应原文链接的版本，arXiv 采用首次提交年。每篇选择一个 OpenAlex ID，不累加不同版本的引用。

每篇都有「背景、工作、贡献、效果」四段摘要。首批 64 篇精选和 16 篇检索补充的论文均已核对原文。「最近收录」按入库日期显示后续补充的论文，日期相同时优先显示引用量高的论文。

每天按 UTC 日期轮换方向和年代，从 OpenAlex 检索 2010 年以来、距当年至少三年、被引至少 2,000 次的论文，要求有可读的原文摘要和 arXiv 或 ACL Anthology 原文链接。按记录、链接、标题去重，优先为 2016–2018 年留一个名额。每天最多尝试三篇。Qwen 基于原始摘要撰写英文四段摘要，Hy-MT3 翻译成中文。字段缺失、数字不一致或结果缺乏对应信息时跳过。自动摘要会标明来源与生成方式，具体结论以原论文为准。

日常采集会在距上次核验满七天后检查引用数。也可运行 `node scripts/update_classic_citations.mjs --force` 重新核对。只有 ID、标题与计数全部通过检查才会更新快照。

Codex、Claude Code 和 Google Antigravity 的额度卡片展示已核验的公告和近期记录。X 原帖通过官方嵌入接口核对作者。Claude 还读取[官方帮助中心](https://support.claude.com/en/)的用量活动说明。预告按发帖地日期及 PST、PDT 或 PT 解析，页面统一显示北京时间。Codex 预告只给日期时，页面按美西当地日期和最近三轮预告时刻的中位数显示「本站估算」倒计时。缺少历史样本时以美西 16 时为参考。没有日期时，若有至少三个历史日期，就按近期预告间隔估算。估算到点后等待新消息，不会自动标为重置成功。用户到账反馈单独标注，具体额度以账户为准。统一重置、赠送重置使用截止、双倍用量结束分别计时，个人常规刷新时间请在各自账户中查看。

[额度采集](.github/workflows/refresh-ai-quota.yml)在 GitHub 后台运行，关掉页面也会更新。每小时第 2 分钟起每 5 分钟安排一次，整站任务创建和完成时补查。临近预告时间或本站估算时间，自动任务每 2 分钟复查一次，单轮最长 30 分钟。复查窗口从目标前 1 小时开始，持续到目标后 1 小时，本站估算延长到目标后 150 分钟。手动执行和代码推送只查一次。

有变化时先保存核验结果，再调用[静态发布流程](.github/workflows/publish-snapshot.yml)构建最新快照，无需等候整站内容采集。页面可见时每分钟同步，后台状态约每 5 分钟读取一次[任务记录](https://github.com/shanweiqiao/information-board/actions/workflows/refresh-ai-quota.yml)。任务成功时间和浏览器同步时间分别显示。GitHub 调度可能延迟，超过 15 分钟没有成功记录且没有任务运行时会提示。

公开索引仅用于发现原帖，来源异常时保留之前的核验结果。新英文公告先提供中文概要和原文，后续由[定时构建](.github/workflows/conference-deadlines.yml)复用 Hy-MT3 翻译并按原文缓存。计时只使用原始公告的时间信息。

GitHub Actions 使用仓库自带的短期 `GITHUB_TOKEN` 写入数据和部署，无需个人访问令牌。失败的来源保留上次收录记录。页面上的研究列表链接到两家公司的官网。

### 模型价格与官方更新

[使用成本](https://shanweiqiao.github.io/information-board/ai-watch/#usage-costs-heading) 与 [性能对比](https://shanweiqiao.github.io/information-board/ai-watch/#model-comparison-heading) 由 Pages 工作流按 UTC 日期复核。OpenAI 读取模型目录的旗舰标记和对应型号页，Claude 读取官方最新模型表首列，Gemini 读取官方标注的最强推理模型。另列 LiveBench 当前综合或编程领先且能匹配官方价格的型号。每家独立保存最近核验日期，无法解析时沿用该厂商的已核验数据。示例累计多次短上下文标准文本 API 用量，订阅费另表列出。可用 `python scripts/update_ai_briefing.py --force` 立即复核。

[产品与功能](https://shanweiqiao.github.io/information-board/ai-watch/?news=product#research-heading) 随每小时的 Pages 工作流检查 OpenAI 官方 RSS 的 Product 分类、Anthropic 新闻发布和 Claude 官方文章。科研和模型另行分类，重复链接优先标为模型。中文版优先复用阅读页中原文链接和标题都匹配的译名，暂无译名时保留原题。各来源保留最近最多 14 条，打开网页后约每五分钟检查快照。可用 `python scripts/update_ai_news.py` 重采。调度可能延迟，单一来源失败时保留其上一份快照。

## 共享边栏

登录后，备忘录、收藏和文件夹、论文词条、推荐反馈、导入的文章摘要、天气城市、主题和视频资料草稿随账号同步。匿名访客可临时切换主题、查看公开信息和筛选文章。通过「复制地点链接」可以把已选城市带到另一台设备，打开链接后确认导入。允许设备定位后，天气查询会把保留两位小数的经纬度发给 Open-Meteo。设备定位仅在当前页面会话使用，不写入账号。右侧显示设备时间和所选地点的当地时间与天气。天气默认展示沈阳和杭州，地点可通过城市搜索或主动定位修改。 [Open-Meteo](https://open-meteo.com/)

### 账号与同步

个人数据由 Supabase 按账号保存。在项目中运行 [数据库配置](supabase/memo-sync.sql)，并在 Authentication 中创建自己的邮箱用户、关闭开放注册。在项目的 URL Configuration 中添加 `https://shanweiqiao.github.io/information-board/auth/confirm/` 到 Redirect URLs。Magic Link 邮件使用 Supabase 的 `{{ .ConfirmationURL }}`。网页配置只填写项目 URL 和 Publishable Key。[Supabase 免密码登录](https://supabase.com/docs/guides/auth/auth-email-passwordless)

在「备忘录 → 账号与同步」填写已开通的邮箱，在发起请求的浏览器中打开邮件里的登录链接。升级后请刷新已打开的旧标签页。在每个存有旧数据的浏览器里确认「导入此浏览器的旧数据」，仅导入自己的资料。已有收藏按链接合并。旧资料中与账号冲突的同一份草稿优先采用账号版本。未同步的修改进入当前账号的离线队列，恢复连接后上传。在显示「已同步」前请保留该设备上的浏览器数据。

网站源码与静态内容公开。账号数据使用 [行级权限](supabase/memo-sync.sql) 隔离，使用原来的每用户一行的表和版本检查。JSONB 数组内的普通条目是备忘录，带有 `information-board:profile:1` 标记的条目独立保存偏好等内容。客户端在同一次版本检查下更新两者，备忘录编辑发生冲突时保留两个版本。账号同步没有端到端加密。浏览器保存登录会话、账号缓存和待同步队列，请只在可信设备使用。

## 爱好页视频

点击视频卡片的「编辑标题与说明」可编辑和预览。草稿随账号同步，保存草稿不会修改公开作品。要公开发布，可以复制此条 JSON，在 GitHub 修改同一视频的资料并提交。视频说明使用作者填写的内容，英文说明留空时显示中文原文。 [作品资料](site/src/data/hobby-video-credits.json)

## 阅读与订阅

阅读页与侧栏最新动态由公开来源快照静态生成，访问无需登录。[GitHub Actions](.github/workflows/conference-deadlines.yml) 在每小时第 23 分钟安排公众号、官方发布和海外动态的采集与部署。论文与阅读目录按来源当地日期检查。发布网站改动时也会补查到期的来源。公众号使用 [Wechat-Scholar](https://github.com/osnsyc/Wechat-Scholar) 的公开索引，按研究主题、智能体、多模态及 AI 相关词筛选。GitHub 调度和索引同步都可能延迟。阅读页单独显示公众号索引检查时间和每篇原文的发布时间。备忘录跨设备同步仍使用 Supabase 登录。

「海外研究动态」通过公开 RSS 收录独立技术通讯，包括 [Deep (Learning) Focus](https://cameronrwolfe.substack.com/)。如果 GitHub Actions 无法访问某个来源，可在能访问该 RSS 的本机运行 `python scripts/update_reader.py --overseas-feed cameron-wolfe-blog`，只刷新该来源的快照，再提交 `data/reader.json` 发布。

[海外动态处理脚本](scripts/update_overseas_briefs.py) 先用 Qwen3-1.7B 根据公开摘录生成英文摘要，再用 [Hy-MT3-7B](https://huggingface.co/tencent/Hy-MT3-7B-GGUF) 翻译标题和摘要。脚本按原文匹配 AI 术语表。只有标题时会标明“仅据标题”。已核对的译文会保留，翻译失败的条目保留原文链接，下次刷新重试。

两个模型通过 llama.cpp 在 Linux x64 的 CPU 上依次运行。Actions 分开缓存权重并校验 SHA-256，无需翻译 API 密钥。运行 `python scripts/update_overseas_briefs.py --plan` 可查看待处理数量，运行 `python scripts/update_overseas_briefs.py --check` 可检查覆盖情况。这两个命令均不下载模型。

## 人物近况

[中文](https://shanweiqiao.github.io/information-board/perspectives/)和[英文](https://shanweiqiao.github.io/information-board/en/perspectives/)默认展示日常短帖。旅行、读书、运动、自然观察和没做完的小实验都可收录。本人分享的系列记录可以从头读。长文保留在「文章与访谈」，按北京时间轮换今日选读。收藏沿用账号同步。

- [短帖和公开账号](site/src/data/field-notes.json)按 Bluesky 账号 DID 和原帖记录键确定出处。加入账号前核对公开身份和发言。人工整理的中英文短帖以具体经历为主，保留疑问和未完成的过程。系列记录使用同一 series 标识。
- 每天北京时间 07:23 安排自动收集，手动运行和代码发布也会检查。脚本只从选定账号的近 90 天公开英文原创帖中筛选，排除回复、转发、引用帖、含标签警示的内容和技术类关键词。每人最多保留两条自动节选。规则筛选可能漏收或误选，原帖可直接查看。图片与视频保留在原站。
- [自动节选](data/people-updates.json)只收录有中文译文的片段。使用阅读页的 Hy-MT3 缓存，机器翻译带标注。正常更新会移出已从近期来源消失的自动节选。单个账号访问失败时保留该账号上次的结果。已提交的公开节选在 Git 历史中仍可见。
- 「热门发现」单独按内容筛选，不限制作者，也不推断作者的身份。和短帖同时检查近 30 天的 Hacker News、DEV 和 V2EX。首批写有双语转述，之后新入选的标题和评论节选由 Hy-MT3 翻译。内容不变时复用译文并更新统计，翻译失败的新增条目延后收录。单个平台取数失败时保留窗口内的旧记录。见[采集逻辑](scripts/update_popular.py)及[公开快照](data/people-popular.json)。
- Hacker News 从 Algolia 返回的高分内容筛选至少 150 分且 20 条回复的主题。DEV 从 watercooler 话题筛选至少 35 次正向反应的帖子，在其中按评论自身的点赞数筛选至少 8 赞的公开顶层评论。V2EX 从生活、旅行等节点筛选至少 30 条回复的主题，并在有 20 条以上回复的主题中选取至少收到 4 次感谢的公开评论。列表优先显示符合标准的评论和原帖入口，合并同一讨论的重复结果，跨平台交替展示。关键词筛选可能误收和漏收，数字代表采集时的社区反应。
- [文章与访谈](site/src/data/perspectives.json)记录出处、发表日期及中英文转述。原文只标月份时，日期保留到月。

```bash
python3.12 -m unittest discover -s scripts/tests -p 'test_people.py'
python3.12 -m unittest discover -s scripts/tests -p 'test_popular.py'
node --test scripts/tests/perspectives.test.mjs
```

## 会议投稿

[会议投稿](https://shanweiqiao.github.io/information-board/conference-deadlines/) 收录 CCF Deadlines 的 AI 分类，按会议届次、名称和 CCF 分级筛选。摘要和正文的截止时间按北京时间显示，ARR 阶段保留原始备注。未知时间的记录在上游公布明确时刻后纳入。

[更新工作流](.github/workflows/conference-deadlines.yml) 每天北京时间 07:23 抓取截止时间，保留上一次成功快照供页面使用。可从 GitHub Actions 手动运行，自动部署需要在 Settings → Pages 将 Source 设为 GitHub Actions。奖项资料按年度核对会议官方名单后维护于 [conference-awards.json](data/conference-awards.json)。投稿数据来自 [CCF Deadlines](https://github.com/ccfddl/ccf-deadlines)，适用 [MIT 许可](data/ccf-deadlines.LICENSE)。

## 学术活动

「学术活动」先列进行中的场次，再按开始时间从近到远列出即将举行的活动。已结束的场次放在最后，最近结束的排在该组最前。页面打开期间会自动更新分组，结束后只保留原文和回放入口。普通场次保留 30 天，有回放的场次保留 180 天。

在顶栏「学术活动」查看讲座、研讨会、会议、线上报名及主办方公布的回放。MLNLP、ELLIS、Stanford HAI 的公开日程按各来源当地日期刷新，复用信息板现有 GitHub Actions。ACL 的已核验会期和其他组织的活动主页也在这一页。具体时刻换算为北京时间，只公布日期的活动使用主办方日期。

[来源配置](data/academic-event-sources.json)记录活动目录与已核验的会议。要立即更新快照，在仓库根目录运行 `python scripts/update_academic_events.py --force`。

## 大模型接入

[模型接口目录](data/model-providers.json)每日通过同一工作流核验官方来源，并从 OpenRouter 的公开模型接口收录零费率的免费文本模型。

阅读页的「聊这篇」可复制文章与提问指令。ChatGPT 在官方网页使用，Codex CLI 由用户从官方渠道安装并自行登录。

## 本地构建

1. 在仓库根目录运行 `python -m pip install beautifulsoup4==4.13.5`，然后运行 `python scripts/update_ai_briefing.py --force`、`python scripts/update_ai_news.py`、`node scripts/update_ai_quota.mjs` 和 `python scripts/update_models.py --force` 更新快照。
2. 在 `site/` 运行 `bun install --frozen-lockfile --ignore-scripts` 和 `node node_modules/.bin/astro build`。Node 需满足 Navfolio 的版本要求。

## 同步精简版个人主页

[个人主页](https://shanweiqiao.github.io/)沿用信息板的 Navfolio 风格，导航为「主页、项目、爱好」。沈阳、杭州只在只读天气侧栏显示。中英文切换和深浅色主题沿用个人主页配置。

[同步脚本](scripts/sync_personal_homepage.mjs)按需迁移主页简介及代表论文、项目资料和爱好书架。爱好同步使用当前信息板快照中的书架目录，也会带上视频资料及其封面文件。个人主页的导航、天气、主题与布局由精简版维护。项目列表中的「个人信息板」卡片在精简版维护，以保留它的项目说明和代码入口。

### 手动一键发布

在信息板仓库根目录运行以下命令。终端需要 Node.js 22.12 或以上版本、Bun，以及能推送个人主页仓库的 Git 凭证。

```sh
node scripts/sync_personal_homepage.mjs --publish
```

只更新爱好时，追加 `--sections interests`。脚本读取当前信息板检出中的内容，在临时目录同步并构建个人主页，验证通过后一次推送 `homepage-source` 和 `master`。GitHub Pages 随后发布个人主页。运行信息板日常构建或定时采集时，个人主页发布流程不会启动。

### 分步预览与发布

从信息板仓库根目录执行。首次准备时，将 [个人主页仓库](https://github.com/shanweiqiao/shanweiqiao.github.io) 的 `homepage-source` 与 `master` 分支分别检出到两个目录。使用 Node.js 22.12 或以上版本，先安装信息板 `site/` 的依赖。

```sh
homepage=../shanweiqiao-homepage-source
publish=../shanweiqiao-academic-homepage

git -C "$homepage" pull --ff-only origin homepage-source
node scripts/sync_personal_homepage.mjs --homepage "$homepage" --sections home,projects,interests
```

先看预览，按需改 `--sections`。例如只更新爱好时，填 `interests`。确认后给同一条命令加 `--apply`，在个人主页源码中核对差异，再构建和验证。

```sh
(
  cd "$homepage" &&
  bun install --frozen-lockfile --ignore-scripts &&
  SITE_URL=https://shanweiqiao.github.io/ SITE_BASE=/ node node_modules/.bin/astro build
) &&
node scripts/sync_personal_homepage.mjs --verify "$homepage/dist"
```

验证通过后，在专用于部署的 `master` 检出目录更新静态文件。发布分支包含完整的生成结果，因此下面的同步也会清理上个版本已退役的页面。

```sh
node scripts/sync_personal_homepage.mjs --verify "$homepage/dist" &&
git -C "$publish" pull --ff-only origin master &&
test "$(git -C "$publish" rev-parse --abbrev-ref HEAD)" = master &&
test -z "$(git -C "$publish" status --porcelain)" &&
test -f "$homepage/dist/.nojekyll" &&
rsync -a --delete --exclude='/.git' "$homepage/dist/" "$publish/"
```

分别检查两个分支的 `git status` 和差异，在 `homepage-source` 提交源码、在 `master` 提交静态文件，再推送对应分支。GitHub Pages 使用 `master` 发布，发布后核对根地址，以及桌面和手机上的导航与天气侧栏。若此次更新涉及共同样式或精简版布局，先在 `homepage-source` 按需移植改动，再执行同一构建和验证流程。

Navfolio 的许可证保存在 [site/LICENSE](site/LICENSE)，主题组件的许可证保存在 [site/LICENSE-theme-default](site/LICENSE-theme-default)。

项目使用 Navfolio 的原始色盘和版式。圆体字形取自 ChillRoundM 的精简字集，并以 Board Rounded UI 为名分发。参见[字体许可证](site/public/fonts/OFL-Board-Rounded.txt)。
