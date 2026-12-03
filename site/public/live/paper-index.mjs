const endpoint = 'https://api.openalex.org/works';
const fields = 'id,ids,title,publication_date,cited_by_count,authorships';
const paperTypes = 'type:article|preprint|conference-paper';
const day = 86_400_000;
const date = (time) => new Date(time).toISOString().slice(0, 10);
const quote = (value) => `"${value.replace(/[\\"]/g, ' ').trim()}"`;
const openAlexId = (url, kind) => new RegExp(`^https://openalex\\.org/(${kind}\\d+)$`).exec(url)?.[1];

async function lookup(params, signal) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(params);
  const request = () => {
    const timeout = AbortSignal.timeout(10_000);
    return fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  };
  let response = await request();
  if (response.status === 429) {
    const detail = await response.json().catch(() => ({}));
    const retryAfter = Number(response.headers.get('retry-after') ?? 1);
    if (detail.reason !== 'daily_budget' && retryAfter >= 0 && retryAfter <= 3) {
      await new Promise((resolve) => setTimeout(resolve, (retryAfter + .15) * 1000));
      response = await request();
    }
  }
  if (!response.ok) throw new Error(`OpenAlex returned ${response.status}`);
  return response.json();
}

function paperLink(record) {
  const arxiv = /^(?:https:\/\/arxiv\.org\/abs\/)?(\d{4}\.\d{4,5})(?:v\d+)?$/.exec(record.ids?.arxiv ?? '');
  if (arxiv) return `https://arxiv.org/abs/${arxiv[1]}`;
  const doi = record.ids?.doi;
  return /^https:\/\/doi\.org\/10\.\d+\//i.test(doi ?? '') ? doi : record.id;
}

function workFrom(record) {
  const id = openAlexId(record.id, 'W');
  if (!id || typeof record.title !== 'string' || !record.title.trim() || !/^\d{4}-\d\d-\d\d$/.test(record.publication_date)) return null;
  const first = record.authorships?.[0];
  const author = first?.author;
  const institutions = (first?.institutions ?? []).filter((entry) => entry.display_name).map((entry) => ({
    name: entry.display_name,
    url: openAlexId(entry.id, 'I') ? entry.id : undefined,
    country: /^[A-Z]{2}$/.test(entry.country_code) ? entry.country_code : undefined,
  }));
  const affiliations = institutions.length ? institutions
    : [...new Set(first?.raw_affiliation_strings ?? [])].map((name) => ({ name }));
  return {
    id, title: record.title, url: paperLink(record), date: record.publication_date,
    citations: record.cited_by_count,
    authors: author?.display_name ? [{
      name: author.display_name, id: openAlexId(author.id, 'A') ?? '',
      institutions: affiliations.slice(0, 3),
    }] : [],
  };
}

async function citationCounts(papers, since, until, signal) {
  if (papers.length === 0) return [];
  const ids = papers.map(({ id }) => id);
  const dates = `from_publication_date:${since},to_publication_date:${until}`;
  const data = await lookup({
    filter: `cites:${ids.join('|')},${dates}`, group_by: 'referenced_works', per_page: '200',
  }, signal);
  const groups = data.group_by;
  const counts = new Map(groups.map(({ key, count }) => [openAlexId(key, 'W'), count]));
  const missing = papers.filter(({ id }) => !counts.has(id));
  if (groups.length === 200) {
    for (const { id } of missing) {
      const exact = await lookup({ filter: `cites:${id},${dates}`, per_page: '1', select: 'id' }, signal);
      counts.set(id, exact.meta.count);
    }
  }
  return papers.map((paper) => ({ ...paper, recentCitations: counts.get(paper.id) ?? 0 }));
}

export async function findCitationPapers(termGroups, { now = Date.now(), signal } = {}) {
  if (!termGroups.length || termGroups.some((terms) => !terms.length)) return [];
  const query = termGroups.map((terms) => `(${terms.map(quote).join(' OR ')})`).join(' AND ');
  const base = {
    'search.title_and_abstract.exact': query, sort: 'cited_by_count:desc', per_page: '25', select: fields,
  };
  const filter = `${paperTypes},cited_by_count:>0`;
  const recentFilter = `${filter},from_publication_date:${date(now - 180 * day)}`;
  function select(data) {
    const fold = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const titleGroups = termGroups.map((terms) => terms.map(fold).filter(Boolean));
    const titlePriority = (paper) => {
      const title = ` ${fold(paper.title)} `;
      return titleGroups.filter((terms) => terms.some((term) => title.includes(` ${term} `))).length;
    };
    return data.results.map(workFrom).filter((paper) => paper && paper.date <= date(now))
      .sort((a, b) => titlePriority(b) - titlePriority(a) || b.citations - a.citations).slice(0, 5);
  }
  const overall = select(await lookup({ ...base, filter }, signal));
  const recent = select(await lookup({ ...base, filter: recentFilter }, signal));
  const papers = [...new Map([...overall, ...recent].map((paper) => [paper.id, paper])).values()];
  return citationCounts(papers, date(now - 29 * day), date(now), signal);
}

export async function getRecentAuthorWorks(author) {
  if (!/^A\d+$/.test(author)) return [];
  const now = Date.now();
  const data = await lookup({
    filter: `authorships.author.id:${author},from_publication_date:${date(now - 365 * day)},to_publication_date:${date(now)},${paperTypes}`,
    sort: 'publication_date:desc', per_page: '8', select: 'id,title,ids,publication_date',
  });
  return data.results.map(workFrom).filter(Boolean).slice(0, 4).map(({ id, title, url, date }) =>
    ({ id, title, url, date }));
}
