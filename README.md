# shanweiqiao 的个人主页

使用 [Navfolio](https://github.com/dodolalorc/astro-navfolio) 的绿色主题，由 GitHub Pages 托管。

- [个人主页](https://shanweiqiao.github.io/information-board/)
- [AI 动态](https://shanweiqiao.github.io/information-board/ai-watch/)
- [阅读与订阅](https://shanweiqiao.github.io/information-board/reading/)
- [大模型接入](https://shanweiqiao.github.io/information-board/model-access/)
- [爱好](https://shanweiqiao.github.io/information-board/bookshelf/)

额度区只发布经过 X 官方嵌入接口核验的机构账号和团队负责人原帖。公开索引用于发现新帖，页面会标明自动重置、预告和可兑换的重置次数。网页首屏使用已核验快照，打开后异步检查。

[Actions 工作流](.github/workflows/publish-ai-watch.yml) 每五分钟检查一次额度公告。OpenAI 和 Anthropic 的科研与模型消息在美国太平洋时间每天 00:00 采集。GitHub 可能延迟调度。账号私有额度在服务商的账户页面查看。

GitHub Actions 使用仓库自带的短期 `GITHUB_TOKEN` 写入数据和部署，无需个人访问令牌。失败的来源保留上次收录记录。页面上的研究列表链接到两家公司的官网。

## 共享边栏

备忘录和天气地点保存在当前浏览器，并在各页面共用。通过「复制地点链接」可以把已选城市带到另一台设备，打开链接后确认导入。设备定位保留在设备本地。右侧显示设备时间和所选地点的当地时间与天气。天气默认展示沈阳和杭州，地点可通过城市搜索或主动定位修改。 [Open-Meteo](https://open-meteo.com/)

## 爱好页视频

在「我的视频与主页」的视频卡片上点击「编辑标题与说明」，可以填写编舞者、歌曲、歌手及中英文说明。用仅限本仓库并具有 `Contents: Read and write` 权限的 GitHub 细粒度令牌，点「保存并同步」，页面会将该条修改提交到 `main`。令牌只用于当次请求，不写入浏览器存储。页面会立即更新这张卡片，其他设备在 Pages 部署完成后看到新内容。视频只使用本人填写的说明，英文说明留空时显示中文原文。 [作品资料](site/src/data/hobby-video-credits.json)

## 阅读与订阅

[来源目录](data/reader-sources.json)包含博客、课程、arXiv 和公众号的订阅来源。小红书可登记已核验的公开原帖，填写 `url`、`title`、`publishedAt`，并可补充 `excerpt`。文章从首次收录起保留七天，重复发现时保留首次收录时间。

海外研究动态按厂商、研究者与实验室、技术博客、X 原帖筛选。[海外来源目录](data/reader-overseas-sources.json)使用公开 RSS、新闻页和指定 X 账号的公开主页。X 主页不可用时，从公开 RSS 索引发现候选原帖，再通过 X 官方嵌入接口核对原文及作者。

论文筛选对多个主题取交集。添加自定义词条会即时检索 arXiv 向 DataCite 登记的论文标题和摘要，优先返回过去七天登记的论文。词条和已选条件仅保存在当前浏览器。

论文署名取自 arXiv 正文和 DataCite 登记。卡片列出第一作者、通讯作者和末位作者的论文署名机构。未核实的署名或机构会注明。自定义检索结果在展开摘要时核对 arXiv 正文中的署名。

阅读页的「聊这篇」提供带原文和论文全文链接的指令。点击 ChatGPT 或 Codex 链接会在当前页面复制指令。电脑端 Chrome 右键链接，选择「在拆分视图中打开链接」，然后在右侧粘贴提问。登录和对话在官方页面进行。

阅读采集复用仓库的 GitHub Actions 定时任务。任务在每个来源跨过当地午夜后的首次运行中刷新该来源。采集失败的来源在下次轮询重试，成功的来源当天跳过。手动运行工作流时会立即采集。网页使用静态快照。

文章条目提供公开正文、论文摘要或订阅索引的短摘。可取得的配图和相关链接随快照保存，图片在展开条目后加载。原文链接始终保留。

## 学术活动

在「项目 → 学术活动」查看讲座、研讨会、会议、线上报名及主办方公布的回放。MLNLP、ELLIS、Stanford HAI 的公开日程按各来源当地日期刷新，复用信息板现有 GitHub Actions。ACL 的已核验会期和其他组织的活动主页也在这一页。具体时刻换算为北京时间，只公布日期的活动使用主办方日期。

[来源配置](data/academic-event-sources.json)记录活动目录与已核验的会议。要立即更新快照，在仓库根目录运行 `python scripts/update_academic_events.py --force`。

## 大模型接入

[模型接口目录](data/model-providers.json)每日通过同一工作流核验官方来源，并从 OpenRouter 的公开模型接口收录零费率的免费文本模型。

阅读页支持导出条目，配合[本机脚本](site/public/tools/reading-codex.py)生成摘要并导回该条目。每次运行在独立临时目录使用 Codex CLI 的官方设备授权。授权文件会随临时目录清理，公开站点及工作流无需 Codex 凭证。

## 本地构建

1. 在仓库根目录运行 `python -m pip install beautifulsoup4==4.13.5`，然后运行 `python scripts/update_ai_news.py`、`node scripts/update_ai_quota.mjs`、`python scripts/update_reader.py --force` 和 `python scripts/update_models.py --force` 更新快照。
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
