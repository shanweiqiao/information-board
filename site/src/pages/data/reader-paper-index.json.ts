import citationIndex from '../../../../data/reader-paper-index.json';
import { chineseTitle } from '../../data/reader';

export function GET() {
  const topics = Object.fromEntries(Object.entries(citationIndex.topics).map(([key, topic]) => [
    key, { ...topic, papers: topic.papers.map((paper) => ({ ...paper, titleZh: chineseTitle(paper.title) })) },
  ]));
  return Response.json({ ...citationIndex, topics });
}
