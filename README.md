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

## 阅读与订阅

[来源目录](data/reader-sources.json)包含博客、课程、arXiv 和公众号的订阅来源。小红书可登记已核验的公开原帖，填写 `url`、`title`、`publishedAt`，并可补充 `excerpt`。文章从首次收录起保留七天，重复发现时保留首次收录时间。

海外研究动态按厂商、研究者与实验室、技术博客、X 原帖筛选。[海外来源目录](data/reader-overseas-sources.json)使用公开 RSS、新闻页和指定 X 账号的公开主页。X 主页不可用时，从公开 RSS 索引发现候选原帖，再通过 X 官方嵌入接口核对原文及作者。

论文筛选对多个主题取交集。添加自定义词条会即时检索 arXiv 向 DataCite 登记的论文标题和摘要，优先返回过去七天登记的论文。词条和已选条件仅保存在当前浏览器。

阅读采集复用仓库的 GitHub Actions 定时任务。任务在每个来源跨过当地午夜后的首次运行中刷新该来源。采集失败的来源在下次轮询重试，成功的来源当天跳过。手动运行工作流时会立即采集。网页使用静态快照。

文章条目提供公开正文、论文摘要或订阅索引的短摘。可取得的配图和相关链接随快照保存，图片在展开条目后加载。原文链接始终保留。

## 大模型接入

[模型接口目录](data/model-providers.json)每日通过同一工作流核验官方来源，并从 OpenRouter 的公开模型接口收录零费率的免费文本模型。

阅读页支持导出条目，配合[本机脚本](site/public/tools/reading-codex.py)生成摘要并导回该条目。每次运行在独立临时目录使用 Codex CLI 的官方设备授权。授权文件会随临时目录清理，公开站点及工作流无需 Codex 凭证。

## 本地构建

1. 在仓库根目录运行 `python -m pip install beautifulsoup4==4.13.5`，然后运行 `python scripts/update_ai_news.py`、`node scripts/update_ai_quota.mjs`、`python scripts/update_reader.py --force` 和 `python scripts/update_models.py --force` 更新快照。
2. 在 `site/` 运行 `bun install --frozen-lockfile --ignore-scripts` 和 `node node_modules/.bin/astro build`。Node 需满足 Navfolio 的版本要求。

Navfolio 的许可证保存在 [site/LICENSE](site/LICENSE)，主题组件的许可证保存在 [site/LICENSE-theme-default](site/LICENSE-theme-default)。

项目使用 Navfolio 的原始色盘和版式。圆体字形取自 ChillRoundM 的精简字集，并以 Board Rounded UI 为名分发。参见[字体许可证](site/public/fonts/OFL-Board-Rounded.txt)。
