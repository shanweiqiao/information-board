# shanweiqiao 的个人主页

使用 [Navfolio](https://github.com/dodolalorc/astro-navfolio) 的绿色主题，由 GitHub Pages 托管。

- [个人主页](https://shanweiqiao.github.io/information-board/)
- [AI 研究与模型动态](https://shanweiqiao.github.io/information-board/projects/ai-watch/)

额度区只发布经过 X 官方嵌入接口核验的机构账号和团队负责人原帖。公开索引用于发现新帖，页面会标明自动重置、预告和可兑换的重置次数。网页首屏使用已核验快照，打开后异步检查。

[Actions 工作流](.github/workflows/publish-ai-watch.yml) 每五分钟检查一次额度公告。OpenAI 和 Anthropic 的科研与模型消息在美国太平洋时间每天 00:00 采集。GitHub 可能延迟调度。账号私有额度在服务商的账户页面查看。

GitHub Actions 使用仓库自带的短期 `GITHUB_TOKEN` 写入数据和部署，无需个人访问令牌。失败的来源保留上次收录记录。页面上的研究列表链接到两家公司的官网。

## 本地构建

1. 在仓库根目录运行 `python -m pip install beautifulsoup4==4.13.5`，然后运行 `python scripts/update_ai_news.py` 和 `node scripts/update_ai_quota.mjs` 更新快照。
2. 在 `site/` 运行 `bun install --frozen-lockfile --ignore-scripts` 和 `node node_modules/.bin/astro build`。Node 需满足 Navfolio 的版本要求。

Navfolio 的许可证保存在 [site/LICENSE](site/LICENSE)，主题组件的许可证保存在 [site/LICENSE-theme-default](site/LICENSE-theme-default)。

项目使用 Navfolio 的原始色盘和版式。圆体字形取自 ChillRoundM 的精简字集，并以 Board Rounded UI 为名分发。参见[字体许可证](site/public/fonts/OFL-Board-Rounded.txt)。
