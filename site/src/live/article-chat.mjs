import { t } from './language.mjs';

const arxiv = /^https:\/\/arxiv\.org\/(?:abs|html|pdf)\/(\d{4}\.\d{4,5}(?:v\d+)?)(?:$|[?#])/;

export function articleChatButton(url, title) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'article-chat';
  button.dataset.articleChat = '';
  button.dataset.chatUrl = url;
  button.dataset.chatTitle = title;
  button.textContent = t('聊这篇', 'Discuss');
  return button;
}

function readingPrompt({ chatUrl, chatTitle, chatPaper }) {
  const id = arxiv.exec(chatPaper ?? chatUrl)?.[1];
  const links = [t(`原文：${chatUrl}`, `Original: ${chatUrl}`)];
  if (id) links.push(`arXiv HTML: https://arxiv.org/html/${id}`, `PDF: https://arxiv.org/pdf/${id}`);
  return [t(`我想和你讨论《${chatTitle}》。`, `I'd like to discuss “${chatTitle}”.`), ...links, '', t(
    '请先打开原文并读取可获得的全文。若是论文，请查阅正文、方法、实验、局限和附录。按需要联网查作者机构、项目代码及相关工作，并给出可核查的章节、页码或链接。说明实际读到了哪些材料，原文打不开时不要把公开摘要当作全文。先简要解释它解决的问题、关键设计和证据，再等我追问。',
    'Open the original and read the accessible full text first. For papers, check the methods, experiments, limitations, and appendices. Search the web as needed for author affiliations, code, and related work. Cite checkable sections, pages, or links. Say which materials you actually read and flag inaccessible full text. Start with the problem, key design, and evidence, then wait for my follow-up.',
  )].join('\n');
}

export function initArticleChat(root) {
  const dialog = root.querySelector('[data-chat-dialog]');
  if (!dialog) return;
  const title = dialog.querySelector('[data-chat-heading]');
  const prompt = dialog.querySelector('[data-chat-prompt]');
  const status = dialog.querySelector('[data-chat-status]');
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-article-chat]');
    if (!button) return;
    const article = button.closest('li')?.querySelector('[data-article-details]')?.dataset;
    const classic = button.closest('[data-id]')?.querySelector('h3 a');
    const chatTitle = button.dataset.chatTitle ?? article?.articleTitle ?? classic?.textContent;
    const chatUrl = button.dataset.chatUrl ?? article?.articleUrl ?? classic?.href;
    if (!chatTitle || !chatUrl) return;
    title.textContent = chatTitle;
    prompt.value = readingPrompt({ chatTitle, chatUrl, chatPaper: button.dataset.chatPaper });
    status.textContent = '';
    if (!dialog.open) dialog.show();
  });
  async function copyPrompt(message) {
    const value = prompt.value;
    try {
      await navigator.clipboard.writeText(value);
      if (dialog.open && prompt.value === value) status.textContent = message;
    } catch {
      if (!dialog.open || prompt.value !== value) return;
      prompt.focus();
      prompt.select();
      status.textContent = t('已选中指令，可长按或用键盘复制。', 'Prompt selected. Touch and hold or use your keyboard to copy.');
    }
  }
  dialog.querySelector('[data-chat-copy]').addEventListener('click', () => copyPrompt(
    t('已复制，可在官方页面粘贴。', 'Copied. Paste it on the official site.'),
  ));
  dialog.querySelectorAll('[data-chat-split-link]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      const touch = matchMedia('(pointer: coarse)').matches;
      copyPrompt(t(
        touch ? '已复制。长按链接可选择浏览器的打开方式。' : '已复制。右键链接并选择「在拆分视图中打开链接」。',
        touch ? 'Copied. Touch and hold the link to choose how to open it.' : 'Copied. Right-click the link and choose “Open link in split view.”',
      ));
    });
    link.addEventListener('auxclick', (event) => {
      if (event.button === 1) event.preventDefault();
    });
  });
  dialog.addEventListener('close', () => { prompt.value = ''; });
}
