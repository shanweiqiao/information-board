import { isEnglish } from './language.mjs';

const chinese = /[\u3400-\u9fff]{3}/u;
let translator;

function showTranslation(link, original, translation) {
  const subtitle = document.createElement('span');
  subtitle.className = 'title-original';
  subtitle.dataset.originalTitle = '';
  subtitle.textContent = original;
  link.replaceChildren(translation, subtitle);
}

export function paperTitle(paper) {
  const link = document.createElement('a');
  link.className = 'update-title';
  link.href = paper.url;
  link.textContent = paper.title;

  if (isEnglish()) return link;
  if (paper.titleZh && paper.titleZh !== paper.title) {
    showTranslation(link, paper.title, paper.titleZh);
    return link;
  }
  if (chinese.test(paper.title) || !globalThis.Translator?.create) return link;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'article-chat';
  button.textContent = '翻译标题';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = '正在翻译…';
    try {
      translator ??= globalThis.Translator.create({ sourceLanguage: 'en', targetLanguage: 'zh' });
      const translation = (await (await translator).translate(paper.title)).trim();
      if (!translation || translation === paper.title) throw new Error('No translated title');
      showTranslation(link, paper.title, translation);
      button.remove();
    } catch {
      translator = undefined;
      button.textContent = '重试翻译标题';
      button.disabled = false;
    }
  });
  const heading = document.createDocumentFragment();
  heading.append(link, ' ', button);
  return heading;
}
