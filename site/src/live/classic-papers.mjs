export const transformer = 'W2626778328';
export const pageSize = 10;

const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');

// Keep word boundaries in Latin names (e.g. BERT must not match Collobert).
// Join hyphenated terms for searches such as GPT3, retaining Chinese substring search.
function matches(text, query) {
  if (!query) return true;
  if (/[^a-z0-9]/.test(query)) return fold(text).includes(query);
  const words = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((_, i) => words.slice(i).join('').startsWith(query));
}

const nlpTopics = new Set(['language', 'attention', 'sequence', 'pretrain', 'llm']);
const nlpArchitectures = new Set(['Sparse MoE', 'Switch Transformer']);
const basics = new Set(['train', 'architecture', 'generative']);

export function selectClassics(papers, { center, range, topic, query, sort }) {
  const search = fold(query);
  const near = range === 'near' || range === 'same';
  const [first, last] = range.split('-').map(Number);
  const results = papers.filter(paper => {
    if (near && Math.abs(paper.year - center.year) > (range === 'near' ? 1 : 0)) return false;
    if (range === 'new' && !paper.addedAt) return false;
    if (Number.isFinite(last) && (paper.year < first || paper.year > last)) return false;
    if (topic === 'nlp') {
      if (!nlpTopics.has(paper.topic) && !nlpArchitectures.has(paper.alias)) return false;
    } else if (topic === 'basics') {
      if (!basics.has(paper.topic)) return false;
    } else if (topic !== 'all' && paper.topic !== topic) return false;
    return matches(paper.search, search);
  });
  return results.sort((a, b) => {
    if (sort === 'recommended' && range === 'new' && a.addedAt !== b.addedAt) {
      return b.addedAt.localeCompare(a.addedAt);
    }
    if (sort === 'recommended' && near) {
      const focus = Number(b.id === center.id) - Number(a.id === center.id);
      const distance = Math.abs(a.year - center.year) - Math.abs(b.year - center.year);
      if (focus || distance) return focus || distance;
      const related = paper => paper.topic === center.topic ? 2
        : Number(nlpTopics.has(center.topic) && (nlpTopics.has(paper.topic) || nlpArchitectures.has(paper.alias)));
      if (related(a) !== related(b)) return related(b) - related(a);
    }
    if (sort === 'early' && a.year !== b.year) return a.year - b.year;
    if (sort === 'late' && a.year !== b.year) return b.year - a.year;
    return b.citations - a.citations || a.title.localeCompare(b.title, 'en');
  });
}
