const labels: Record<string, string> = {
  '研究项目': 'Research', '个人工具': 'Personal tool', '公开模型': 'Public model', '评测系统': 'Evaluation system',
  '条件计算': 'Conditional computation', '特征融合': 'Feature fusion', '高效推理': 'Efficient inference',
  '定时采集': 'Scheduled collection', '语音理解': 'Speech understanding', '预训练': 'Pretraining',
  '音频数据': 'Audio data', '语音大模型': 'Speech language models', '动态路由': 'Dynamic routing',
  '机器翻译': 'Machine translation', '语音翻译': 'Speech translation', '质量评估': 'Quality estimation',
  '论文': 'Paper', '代码': 'Code', '阅读与订阅': 'Reading',
  '多编码器': 'Multiple encoders', '音频理解': 'Audio understanding', '联合优化': 'Joint optimization',
  '参数效率': 'Parameter efficiency', '低资源翻译': 'Low-resource translation', '中英文': 'Bilingual',
  '单韦乔 · 第一作者': 'Weiqiao Shan · First author', '单韦乔 · 合作作者': 'Weiqiao Shan · Co-author',
  '单韦乔 · 两篇报告第一作者': 'Weiqiao Shan · First author on both reports',
  '单韦乔 · 维护': 'Weiqiao Shan · Maintainer', '单韦乔 · 参与': 'Weiqiao Shan · Contributor',
};

export const projectText = (value: string, english: boolean) => english ? labels[value] ?? value : value;
