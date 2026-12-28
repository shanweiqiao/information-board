import { initClassics } from './classic-controls.mjs';
import { initPaperSearch } from './papers.mjs';
import { initArticleDetails } from './article-details.mjs';
import { initArticleChat } from './article-chat.mjs';
import { initOverseasRecommendations } from './overseas-recommendations.mjs';

const week = 7 * 24 * 60 * 60 * 1000;
const initialized = new WeakSet();

function initSocialList(section, pageSize = 20, platformParam = 'platform', recommendations) {
  const items = [...section.querySelectorAll('[data-social-item]')];
  const filters = section.querySelector('[data-social-filters]');
  const platforms = [...filters.querySelectorAll('button[data-value]')];
  const topics = [...filters.querySelectorAll('button[data-social-topic]')];
  const empty = section.querySelector('[data-no-updates]');
  const defaultEmpty = empty.textContent;
  const more = section.querySelector('[data-more]');
  const search = new URLSearchParams(location.search);
  let selection = platforms.find((button) => button.dataset.value === search.get(platformParam))?.dataset.value ?? 'all';
  const selectedTopics = new Set(search.getAll('topic').filter((topic) =>
    topics.some((button) => button.dataset.socialTopic === topic)));
  const topicSelect = recommendations?.topic;
  if (topicSelect && [...topicSelect.options].some(({ value }) => value === search.get('overseas-topic'))) {
    topicSelect.value = search.get('overseas-topic');
  }
  let limit = pageSize;

  function render() {
    const now = Date.now();
    const matches = items.filter((item) => {
      const active = Date.parse(item.dataset.firstSeen) + week > now;
      const platformMatch = selection === 'all' || item.dataset.platform.split(' ').includes(selection);
      const articleTopics = item.dataset.topics.split(' ');
      const topicMatch = [...selectedTopics].every((topic) => articleTopics.includes(topic))
        && (!topicSelect?.value || articleTopics.includes(topicSelect.value));
      return active && platformMatch && topicMatch;
    });
    const ranked = recommendations ? recommendations.rank(matches, now) : matches;
    const shown = ranked.slice(0, limit);
    const visible = new Set(shown);
    for (const item of items) item.hidden = !visible.has(item);
    if (recommendations && shown.length) {
      const list = shown[0].parentElement;
      const focused = document.activeElement;
      let current = list.firstElementChild;
      for (const item of shown) {
        if (item === current) current = current.nextElementSibling;
        else list.insertBefore(item, current);
      }
      if (list.contains(focused) && focused !== document.activeElement && !focused.closest('[hidden]')) {
        focused.focus({ preventScroll: true });
      }
    }
    const count = matches.length;
    empty.hidden = count > 0;
    if (!count) empty.textContent = selection === 'xiaohongshu' && !selectedTopics.size ? empty.dataset.xhsEmpty : defaultEmpty;
    more.hidden = count <= limit;
  }

  function syncFilters() {
    for (const button of platforms) button.setAttribute('aria-pressed', String(button.dataset.value === selection));
    for (const button of topics) button.setAttribute('aria-pressed', String(selectedTopics.has(button.dataset.socialTopic)));
  }
  filters.hidden = false;
  syncFilters();
  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (topics.includes(button)) {
      const topic = button.dataset.socialTopic;
      if (selectedTopics.has(topic)) selectedTopics.delete(topic);
      else selectedTopics.add(topic);
    } else if (platforms.includes(button)) selection = button.dataset.value;
    else return;
    limit = pageSize;
    syncFilters();
    render();
  });
  more.addEventListener('click', () => {
    limit += pageSize;
    render();
  });
  topicSelect?.addEventListener('change', () => {
    limit = pageSize;
    render();
  });
  recommendations?.start(render);
  render();
  return render;
}

function initReader() {
  const root = document.querySelector('[data-reader]');
  if (!root || initialized.has(root)) return;
  initialized.add(root);
  initArticleDetails(root);
  initArticleChat(root);
  initClassics(root.querySelector('[data-classics]'));
  const paperList = root.querySelector('[data-paper-list]');
  const socialList = root.querySelector('[data-social-list]');
  const papers = paperList?.matches('[data-topic-patterns]') ? initPaperSearch(paperList) : null;
  const renderSocial = socialList && initSocialList(socialList);
  const overseas = root.querySelector('[data-overseas-list]');
  const renderOverseas = overseas && initSocialList(overseas, 12, 'overseas', initOverseasRecommendations(overseas));
  const timer = setInterval(() => {
    papers?.render();
    renderSocial?.();
    renderOverseas?.();
  }, 60_000);
  document.addEventListener('astro:before-swap', () => {
    clearInterval(timer);
    papers?.dispose();
  }, { once: true });
}

initReader();
document.addEventListener('astro:page-load', initReader);

document.addEventListener('board:private-content', initReader);
