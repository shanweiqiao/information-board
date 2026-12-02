# 信息看板

当前公开网页由 `docs/index.html` 的数据快照发布。定时任务需要上传部署包中的工作流文件，并将 Pages 来源切换为 GitHub Actions。

用 GitHub Pages 发布静态网页，通过 GitHub Actions 每小时抓取公开数据。页面按照配置中的分类展示内容，支持筛选、原文链接和北京时间。默认样例包含 Codex 额度公告、相关服务状态和 CLI 正式版本。

## 添加来源

在 `sources.json` 的 `categories` 中定义分类，在 `sources` 中加入数据源。多个来源可使用同一个分类，添加来源无需调整网页或定时任务。`id` 用于保存来源的历史，请为不同来源选用不同 ID。

以下是一个 RSS 来源配置，其中 `category` 对应 `categories` 中已定义的 `id`。

```json
{
  "id": "research-feed",
  "label": "研究动态",
  "category": "research",
  "type": "rss",
  "url": "https://example.org/feed.xml"
}
```

`type` 支持 `rss`、`atom` 和 `json`。JSON 来源默认从根数组读取，对象中嵌套的数组可用 `items` 指定路径，比如 `data.articles`。记录字段默认采用 `id`、`title`、`url`、`date`、`summary`，可用 `fields` 映射，比如 `{"date":"published_at","url":"links.web"}`。日期支持带时区的 ISO 8601、RSS 日期或 Unix 秒。每条记录需要标题、链接和日期。

- 可用 `filter` 对 `title`、`url` 等字段应用正则筛选，例如 `{"field":"title","pattern":"release"}`。
- 每个来源默认保留最近 16 条，可用 `max_items` 调整。某个来源抓取失败时，页面标记该来源并保留它之前的记录，其他来源继续更新。
- 可用 `featured_category` 选择首页焦点分类，省略它时显示最新一条动态。`links` 可配置页面顶部的快捷链接。
- 公共网页如果没有 RSS、Atom 或 JSON，可以在 `scripts/sources.py` 中添加相应的数据源适配。Codex 额度和状态样例也使用各自的适配。

## 发布到 GitHub Pages

1. 新建一个 GitHub 公开仓库，将本目录的文件推送到默认分支，包含 `.github/workflows/pages.yml`。
2. 在仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 在 **Actions → Update and publish information board → Run workflow** 执行一次，完成后在 **Settings → Pages** 查看网址。

GitHub Free 公开仓库提供 Pages 托管和免费的标准 GitHub 托管运行器。定时任务在每小时第 23 分钟排队，GitHub 可能延迟执行。公开仓库连续 60 天无活动时，GitHub 可能禁用定时任务，可在 Actions 页面重新启用。

流程会将数据快照 `data/feed.json` 的变动写回公开仓库的默认分支，以便遇到数据源故障时保留之前的记录。如果目标仓库保护规则禁止这种写入，可使用独立的看板仓库。配置中应使用适合公开的数据地址。

## 本地预览

运行 `python3 scripts/update.py` 抓取数据并生成 `dist/index.html`，用浏览器直接打开该文件。离线用已有数据生成时，使用 `python3 scripts/update.py --offline`。脚本使用 Python 3.10 或更新版本的标准库。

## 样例来源

- [Codex Reset 公开数据](https://codex-reset.com/api/feed) 用于发现 Tibo 的额度相关公开帖，页面链接到 X 原帖。
- [OpenAI Status](https://status.openai.com/) 提供 Codex 相关事件。
- [OpenAI Codex Releases](https://github.com/openai/codex/releases) 提供 CLI 正式版本。
