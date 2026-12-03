import config from '../../../data/reader-sources.json';
import overseasConfig from '../../../data/reader-overseas-sources.json';
import overseasBriefs from '../../../data/reader-overseas-briefs.json';
import snapshot from '../../../data/reader.json';

type OverseasBrief = {
  sourceTitle: string;
  scope: string;
  titleZh: string;
  summaryEn: string;
  summaryZh: string;
};

export const paperSources = config.stream;
export const socialSources = new Map(config.social.map((source) => [source.id, source]));
export const overseasSources = new Map(overseasConfig.map((source) => [source.id, source]));
export const paperSourceById = new Map(paperSources.map((source) => [source.id, source]));
export const readerChecks: Record<string, { checkedAt: string }> = snapshot.checks;
const briefs: Record<string, OverseasBrief> = overseasBriefs.items;

export function overseasBrief(item: { url: string; title: string }) {
  const brief = briefs[item.url];
  return brief?.sourceTitle === item.title ? brief : undefined;
}

export function recentReaderEntries(now = Date.now()) {
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  return {
    papers: snapshot.stream.filter((item) =>
      paperSourceById.has(item.source) && Date.parse(item.publishedAt) > cutoff && Date.parse(item.firstSeenAt) > cutoff),
    social: (snapshot.social ?? []).filter((item) =>
      socialSources.has(item.source) && Date.parse(item.firstSeenAt) > cutoff),
    overseas: (snapshot.overseas ?? []).filter((item) =>
      overseasSources.has(item.source) && Date.parse(item.firstSeenAt) > cutoff),
  };
}
