type Copy = readonly [chinese: string, english: string];

interface Figure {
  file: string;
  width: number;
  height: number;
  caption: Copy;
  source: string;
}

interface ProjectDossier {
  method: Copy;
  setup: Copy[];
  results: Copy[];
  sources: { label: Copy; url: string }[];
  figures?: Figure[];
  flow?: Copy[];
}

export const projectDossiers: Record<string, ProjectDossier> = {
  spri: {
    method: ['将稠密 FFN 保留为共享专家，再用下投影矩阵的奇异谱分量初始化路由专家。两阶段训练先学习路由和谱残差，再联合适配全部路由专家参数。', 'Keep the dense FFN as a shared expert, and initialize routed experts with spectral components of the down-projection matrix. Two-stage training first adapts routing and spectral residuals, then updates all routed expert parameters.'],
    setup: [
      ['以 Qwen3-ASR-0.6B 为稠密起点，每隔 4 个解码器层替换一个 FFN。每个 MoE 层有 1 个共享专家、8 个路由专家，每个 token 激活前 2 个路由专家。', 'Start from Qwen3-ASR-0.6B and replace every fourth decoder FFN. Each MoE layer has one shared expert and eight routed experts, with two routed experts active per token.'],
      ['CoVoST 2 英语到 15 种目标语言。训练使用 8 张 80 GB H800、BF16、AdamW 和 1 个 epoch。', 'Evaluate English-to-15-language speech translation on CoVoST 2. Training uses eight 80 GB H800 GPUs, BF16, AdamW, and one epoch.'],
    ],
    results: [
      ['两阶段 SPRI 在 15 个方向上平均为 78.42 COMET、22.24 sacreBLEU。', 'Two-stage SPRI averages 78.42 COMET and 22.24 sacreBLEU over 15 directions.'],
      ['相对全量微调的稠密模型，平均提高 3.32 COMET、2.58 BLEU。', 'Against full dense fine-tuning, the average gains are 3.32 COMET and 2.58 BLEU.'],
    ],
    figures: [{ file: 'spri', width: 1700, height: 1015, caption: ['原论文图 2，谱分区残差 Upcycling 流程。', 'Paper Figure 2. The spectral-partitioned residual upcycling pipeline.'], source: 'https://aclanthology.org/2026.emnlp-main.2047.pdf#page=3' }],
    sources: [{ label: ['论文 §3–4 与表 2', 'Paper §§3–4 and Table 2'], url: 'https://aclanthology.org/2026.emnlp-main.2047/' }],
  },
  pam: {
    method: ['先将三路编码器输出对齐，再由任务提示驱动路由，对编码器和层输出加权融合。统一模型可以按任务侧重语义、说话人或声学环境信息。', 'Align representations from three encoders, then use the task prompt to route and weight encoder layers. The same model can emphasize semantic, speaker, or acoustic information as needed.'],
    setup: [
      ['主实验使用 Whisper-Small、WavLM-Base-Plus 和 Wav2Vec2-Base-960h，主干为 Qwen2.5-3B。', 'The main experiments use Whisper-Small, WavLM-Base-Plus, and Wav2Vec2-Base-960h with a Qwen2.5-3B backbone.'],
      ['约 450 小时音频数据，涵盖语音识别、说话人数验证和音频描述。', 'About 450 hours of audio cover speech recognition, speaker-number verification, and audio captioning.'],
    ],
    results: [
      ['LibriSpeech test-clean / test-other 的 WER 为 3.65% / 7.07%，AMI 的 WER 为 12.79%。', 'WER is 3.65% and 7.07% on LibriSpeech test-clean and test-other, and 12.79% on AMI.'],
      ['AudioCaps 的 METEOR 为 35.47，说话人数验证准确率为 42.8%。', 'AudioCaps METEOR is 35.47 and speaker-number verification accuracy is 42.8%.'],
    ],
    figures: [{ file: 'pam', width: 1700, height: 559, caption: ['原论文图 2，提示感知路由与多编码器融合。', 'Paper Figure 2. Prompt-aware routing and encoder fusion.'], source: 'https://aclanthology.org/2025.emnlp-main.974.pdf#page=3' }],
    sources: [{ label: ['论文 §3–4 与表 1', 'Paper §§3–4 and Table 1'], url: 'https://aclanthology.org/2025.emnlp-main.974/' }],
  },
  gsgn: {
    method: ['在频谱 FBanks 和离散 HuBERT 单元之间使用梯度敏感门控。分阶段 dropout 调整训练期间各视图的使用方式，缓解梯度冲突和单一视图依赖。', 'Use gradient-sensitive gating between filter-bank features and discrete HuBERT units. Staged dropout varies which views the model uses during training to address gradient conflicts and over-reliance on one view.'],
    setup: [
      ['评测 MuST-C 英译德、法、西三种任务。声学编码器 12 层，文本编码器和解码器各 6 层，隐藏维度 512。', 'Evaluate English-to-German, French, and Spanish on MuST-C. The acoustic encoder has 12 layers, the text encoder and decoder have six each, and the hidden dimension is 512.'],
      ['HuBERT 单元采用 500 个 k-means 聚类中心。推理平均最好的 10 个检查点，beam size 为 5。', 'HuBERT units use 500 k-means clusters. Inference averages the 10 best checkpoints and uses a beam size of five.'],
    ],
    results: [
      ['预训练英译德实验中，GSGN 加分阶段 dropout 达到 28.19 sacreBLEU，FBanks 单视图基线为 27.98，报告的检查点轮次分别为 27 和 33。', 'In the pretrained English–German experiment, GSGN with staged dropout reaches 28.19 sacreBLEU versus 27.98 for FBanks alone. The paper reports checkpoint epochs of 27 and 33, respectively.'],
    ],
    figures: [{ file: 'gsgn', width: 1700, height: 1003, caption: ['项目仓库的 GSGN 架构图。', 'GSGN architecture figure from the project repository.'], source: 'https://github.com/shanweiqiao/GSGN/blob/main/Figures/arch.png' }],
    sources: [{ label: ['预印本 §III–IV 与表 IV', 'Preprint §§III–IV and Table IV'], url: 'https://arxiv.org/abs/2501.08057' }],
  },
  'early-exit': {
    method: ['用模型原有的最终输出层读取中间层预测，比较逐层预测与最终结果，再分析有无联合优化对退出位置、性能和门控判断的影响。', 'Read intermediate predictions with the model’s existing output head. Compare them with the final prediction and study how joint optimization affects exit depth, quality, and gating.'],
    setup: [
      ['覆盖 BERT、RoBERTa、Transformer-base 和 Llama-2-Chat，实验包括 GLUE、WMT14、WMT22、CNN/DailyMail 和 NarrativeQA。', 'Covers BERT, RoBERTa, Transformer-base, and Llama-2-Chat on GLUE, WMT14, WMT22, CNN/DailyMail, and NarrativeQA.'],
      ['代码使用 Transformers 和 Fairseq。常规实验用 8 张 RTX 3090，Llama 微调用 4 张 80 GB A800。', 'Experiments use Transformers and Fairseq. The paper reports eight RTX 3090 GPUs for general experiments and four 80 GB A800 GPUs for Llama fine-tuning.'],
    ],
    results: [
      ['在 WMT22 上，Llama-2-Chat-7B 无联合优化时，理想门控下 88.23% 的 token 可提前退出，平均最优退出层为 23.49 / 32。', 'For Llama-2-Chat-7B on WMT22 without joint optimization, oracle gating lets 88.23% of tokens exit early, with a mean optimal exit layer of 23.49 out of 32.'],
      ['同一实验的 COMET-22 为 79.68，对应全层解码为 79.71。结果衡量理想退出能力。', 'COMET-22 is 79.68 versus 79.71 for full-depth decoding in that experiment. These scores measure the oracle early-exit case.'],
    ],
    figures: [{ file: 'early-exit', width: 1700, height: 671, caption: ['预印本图 2，Llama-2-Chat-13B 的逐层预测与提前退出示例。', 'Preprint Figure 2. Intermediate predictions and an early-exit example for Llama-2-Chat-13B.'], source: 'https://arxiv.org/pdf/2412.01455#page=3' }],
    sources: [{ label: ['预印本 §3–4 与表 1', 'Preprint §§3–4 and Table 1'], url: 'https://arxiv.org/abs/2412.01455' }],
  },
  partialformer: {
    method: ['将一层大的 FFN 分为多组小型前馈网络，由注意力头和动态门控进行部分特征建模，并用注意力头扩展协调精度与参数量。', 'Use groups of smaller feed-forward networks with attention heads and dynamic gates to model parts of a representation. Head scaling balances quality against parameter count.'],
    setup: [
      ['Fairseq 实现，RTX 3090 训练。WMT14 英译德报告 6–6 层和 24–6 层等配置。', 'Implemented in Fairseq and trained on RTX 3090 GPUs. The WMT14 English–German experiments include 6–6 and 24–6 encoder–decoder configurations.'],
      ['英译德解码 beam size 为 4，长度惩罚为 0.6，平均最后 10 个检查点。', 'English–German decoding uses a beam size of four, a length penalty of 0.6, and the last 10 checkpoints.'],
    ],
    results: [
      ['WMT14 英译德的 24–6 层设置中，61M 参数的 PartialFormer 得到 29.23 BLEU。62M 参数的 Transformer 为 28.00。', 'In the 24–6 WMT14 English–German configuration, the 61M-parameter PartialFormer scores 29.23 BLEU versus 28.00 for the 62M-parameter Transformer.'],
      ['同一任务的 68M 参数配置达到 29.56 BLEU 和 83.94 COMET。', 'The 68M-parameter configuration reaches 29.56 BLEU and 83.94 COMET on the same task.'],
    ],
    figures: [{ file: 'partialformer', width: 1700, height: 484, caption: ['原论文图 2，对比 Transformer、PartialFormer 与 Self-AFFN。', 'Paper Figure 2. Transformer, PartialFormer, and the Self-AFFN block.'], source: 'https://aclanthology.org/2024.findings-acl.434.pdf#page=3' }],
    sources: [{ label: ['论文 §4–5 与表 1', 'Paper §§4–5 and Table 1'], url: 'https://aclanthology.org/2024.findings-acl.434/' }],
  },
  'wmt-systems': {
    method: ['WMT22 将分词、训练数据筛选、回译、迭代蒸馏和集成用于机器翻译。WMT24 面向质量评估，训练多个预训练评估器并集成打分，比较文本编辑和大模型生成伪数据。', 'WMT22 combines tokenization, data filtering, back-translation, iterative distillation, and ensembles for translation. WMT24 trains and ensembles quality estimators and compares pseudo data from text editing and language models.'],
    setup: [
      ['WMT22 基于 Fairseq。中译英使用 8 张 RTX 2080 Ti，其余方向使用 4 张 RTX 3090。', 'WMT22 uses Fairseq. Chinese–English trains on eight RTX 2080 Ti GPUs, and the other directions train on four RTX 3090 GPUs.'],
      ['WMT24 基于 COMET，微调 XLM-R、InfoXLM、RemBERT 和 CometKiWi。报告配置为单张 Tesla V100、batch size 4、梯度累积 8。', 'WMT24 uses COMET with XLM-R, InfoXLM, RemBERT, and CometKiWi, with a single Tesla V100, batch size four, and eight gradient accumulation steps.'],
    ],
    results: [
      ['WMT22 表 5 中，英译利沃尼亚语和利沃尼亚语译英的最终提交分别为 12.3、13.0。', 'WMT22 Table 5 reports final submission scores of 12.3 and 13.0 for English–Livonian and Livonian–English.'],
      ['WMT24 表 3 中，句级质量评估最终集成的平均测试集 Spearman 相关系数为 0.643。', 'WMT24 Table 3 reports a mean test-set Spearman correlation of 0.643 for the final sentence-level quality estimation ensemble.'],
    ],
    figures: [{ file: 'wmt22', width: 1700, height: 1104, caption: ['WMT22 报告图 1，系统训练、数据处理与译文后处理。', 'WMT22 report Figure 1. System training, data processing, and translation post-processing.'], source: 'https://aclanthology.org/2022.wmt-1.32.pdf#page=3' }],
    flow: [['WMT24 文本编辑与模型生成伪数据', 'WMT24 text editing and LLM pseudo data'], ['分别微调质量评估模型', 'Fine-tune separate quality estimators'], ['集成输出句级质量分数', 'Ensemble sentence-level quality scores']],
    sources: [
      { label: ['WMT22 表 5', 'WMT22 Table 5'], url: 'https://aclanthology.org/2022.wmt-1.32/' },
      { label: ['WMT24 §4 与表 3', 'WMT24 §4 and Table 3'], url: 'https://aclanthology.org/2024.wmt-1.39/' },
    ],
  },
  'ming-audio': {
    method: ['音频编码器与投影模块连接到 MoE 文本主干，可输出文本或由可选的 Talker 合成语音。我的公开可描述工作包括语音理解的预训练任务和结构化音频描述数据。', 'An audio encoder and projector feed a Mixture-of-Experts text backbone, with optional speech synthesis through a Talker. My work covered speech-understanding pretraining tasks and structured audio-description data.'],
    setup: [
      ['官方 Flash 模型卡标注 126B 总参数、单步激活 6.5B。可分别取得 Flash 与 Tiny 权重。', 'The official Flash card lists 126B total parameters and 6.5B active per step. Flash and Tiny checkpoints are available separately.'],
      ['官方 Flash 128K 参考部署使用 4 张 80 GB H800 做张量并行，长音频也提供 8 卡配置。', 'The official Flash 128K reference profile uses tensor parallelism across four 80 GB H800 GPUs, with an eight-GPU profile for long audio.'],
    ],
    results: [
      ['公开评测覆盖语音识别、音频理解与推理。下方对照图出自官方 Flash 模型卡。', 'Public evaluations cover speech recognition, audio understanding, and reasoning. The comparison below is from the official Flash model card.'],
    ],
    figures: [
      { file: 'ming-audio', width: 1120, height: 1300, caption: ['官方 Flash 模型卡的音频编码器、MoE 主干和 Talker。', 'Audio encoder, MoE backbone, and Talker from the official Flash model card.'], source: 'https://huggingface.co/inclusionAI/Ming-3.0-audio-flash#architecture' },
      { file: 'ming-benchmark', width: 1700, height: 531, caption: ['官方 Flash 模型卡的音频理解与推理评测对照。', 'Audio-understanding and reasoning benchmarks from the official Flash model card.'], source: 'https://huggingface.co/inclusionAI/Ming-3.0-audio-flash' },
    ],
    sources: [
      { label: ['Ming-3.0-audio-flash 模型卡与部署配置', 'Ming-3.0-audio-flash model card and deployment profiles'], url: 'https://huggingface.co/inclusionAI/Ming-3.0-audio-flash' },
      { label: ['Ming-3.0-audio-tiny 模型卡', 'Ming-3.0-audio-tiny model card'], url: 'https://huggingface.co/inclusionAI/Ming-3.0-audio-tiny' },
    ],
  },
  'information-board': {
    method: ['采集、快照和页面展示分开运行。GitHub Actions 更新公开来源并生成 JSON，Astro 使用这些快照重建静态页面。', 'Collection, snapshots, and rendering run separately. GitHub Actions refreshes public sources into JSON, and Astro uses the snapshots to rebuild the static site.'],
    setup: [
      ['GitHub Pages 提供静态托管。Python 和 JavaScript 采集脚本核对文章来源和发布时间。', 'GitHub Pages provides static hosting. Python and JavaScript collectors check sources and publication dates.'],
      ['读取订阅数据时按来源当地日期检查，页面保留近一周收录。额度动态可在打开页面后异步检查。', 'Reading sources are checked by local calendar date, and the feed retains a week of entries. Usage notices can refresh asynchronously after page load.'],
    ],
    results: [
      ['首屏使用静态快照，点开文章才请求部分配图。备忘录、地点和收藏保存在浏览器。', 'The initial view uses static snapshots, while some article images load only when expanded. Notes, locations, and favorites are stored in the browser.'],
    ],
    flow: [['公开订阅、模型目录与 arXiv', 'Public feeds, model indexes, and arXiv'], ['GitHub Actions 采集与核验', 'GitHub Actions collection and checks'], ['JSON 快照与 Astro 构建', 'JSON snapshots and Astro build'], ['GitHub Pages 静态发布', 'GitHub Pages publishing']],
    sources: [{ label: ['代码、定时任务及数据快照', 'Code, schedules, and snapshots'], url: 'https://github.com/shanweiqiao/information-board' }],
  },
};
