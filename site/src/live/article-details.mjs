import { personalValue, requireAccount, savePersonal, watchPersonal } from '../utils/personal.mjs';
import { summaryPrefix } from '../utils/personal-state.mjs';
import { t } from './language.mjs';

const MAX_RESULT_BYTES = 16_384;
const OPEN_ARTICLE = '[data-article-details][open]';

function loadImages(panel) {
  for (const picture of panel.querySelectorAll('img[data-reading-image]:not([src])')) {
    picture.addEventListener('error', () => {
      picture.hidden = true;
      picture.nextElementSibling.hidden = false;
    }, { once: true });
    picture.src = picture.dataset.readingImage;
  }
}

export function setReadingPoints(panel, points, origin) {
  if (!points.length) return;
  const list = panel.querySelector('[data-reading-points]');
  if (list.matches('p')) list.textContent = points.join(' ');
  else {
    list.replaceChildren(...points.map((point) => {
      const item = document.createElement('li');
      item.textContent = point;
      return item;
    }));
  }
  list.hidden = false;
  panel.querySelector('[data-reading-origin]').textContent = origin;
  const button = panel.querySelector('[data-codex-export]');
  if (button) button.disabled = false;
}

export function initArticleDetails(root) {
  const actions = root.querySelector('template[data-article-actions]');
  function onOpen(panel) {
    loadImages(panel);
    if (!actions || panel.querySelector('[data-codex-export]')) return;
    const controls = actions.content.cloneNode(true);
    const points = panel.querySelector('[data-reading-points]');
    controls.querySelector('[data-codex-export]').disabled = !points.textContent.trim();
    panel.querySelector('.article-body').append(controls);
    const key = summaryPrefix + panel.dataset.articleUrl;
    const result = panel.querySelector('[data-codex-result]');
    const status = panel.querySelector('[data-codex-status]');
    const clear = panel.querySelector('[data-codex-clear]');
    function restore() {
      const summary = personalValue(key);
      result.textContent = summary ?? '';
      result.hidden = clear.hidden = !summary;
      status.textContent = '';
      status.hidden = true;
    }
    watchPersonal(panel, key, restore);
    clear.addEventListener('click', () => savePersonal(key, null));
    restore();
  }
  root.addEventListener('toggle', (event) => {
    if (event.target.matches(OPEN_ARTICLE)) onOpen(event.target);
  }, true);
  root.querySelectorAll(OPEN_ARTICLE).forEach(onOpen);
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-codex-export]');
    if (!button) return;
    const panel = button.closest('[data-article-details]');
    const summary = panel.querySelector('[data-reading-points]');
    const points = summary.matches('p')
      ? summary.textContent.trim().match(/[\s\S]{1,600}/gu)?.slice(0, 5) ?? []
      : [...summary.querySelectorAll('li')].map((item) => item.textContent);
    if (!points.length) return;
    const request = {
      version: 1,
      url: panel.dataset.articleUrl,
      title: panel.dataset.articleTitle,
      origin: panel.querySelector('[data-reading-origin]').textContent,
      points,
    };
    const blob = new Blob([JSON.stringify(request, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'reading-codex-request.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  root.addEventListener('change', async (event) => {
    const input = event.target.closest('[data-codex-import]');
    const file = input?.files[0];
    if (!file) return;
    input.value = '';
    if (!requireAccount()) return;
    const panel = input.closest('[data-article-details]');
    const status = panel.querySelector('[data-codex-status]');
    status.hidden = false;
    try {
      if (file.size > MAX_RESULT_BYTES) throw new Error('size');
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || data.url !== panel.dataset.articleUrl
          || typeof data.summary !== 'string' || !data.summary.trim() || data.summary.length > 6000) {
        throw new Error('result');
      }
      if (!savePersonal(summaryPrefix + data.url, data.summary.trim())) {
        status.textContent = t('未能保存摘要。', 'Could not save summary.');
      }
    } catch {
      status.textContent = t('无法导入。请选择为这篇文章生成的 Codex 摘要文件。', 'Import failed. Choose the Codex summary file generated for this article.');
    }
  });
  root.dataset.readerReady = '';
}
