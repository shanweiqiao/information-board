---
title: "SPRI · 语音翻译的 MoE Upcycling"
description: "用谱分区残差初始化，将稠密语音模型转为混合专家结构，面向数据受限的语音到文本翻译。"
date: "2026-10-01"
datePrecision: month
icon: "layers-3"
categories: ["研究项目"]
tags: ["EMNLP 2026", "MoE Upcycling", "语音翻译", "SVD", "CoVoST 2"]
authors: [{"name": "单韦乔 · 第一作者"}]
links: [{"label": "论文", "href": "https://aclanthology.org/2026.emnlp-main.2047/", "kind": "website"}, {"label": "代码", "href": "https://github.com/shanweiqiao/SPRI", "kind": "github"}]
---

SPRI 保留原稠密前馈网络作为共享专家，对下投影矩阵进行奇异值分解，并把不同谱分量用于初始化路由专家。实验使用 Qwen3-ASR 进行语音到文本翻译，检验数据受限时的转换效果。

我是论文第一作者。工作发表于 EMNLP 2026 主会。公开仓库提供了训练和评估代码。

## 公开资料

- [论文](https://aclanthology.org/2026.emnlp-main.2047/)
- [代码](https://github.com/shanweiqiao/SPRI)
