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
    title.textContent = button.dataset.chatTitle;
    prompt.value = readingPrompt(button.dataset);
    status.textContent = '';
    dialog.showModal();
  });
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt.value);
      if (dialog.open) status.textContent = t('已复制，可在官方页面粘贴。', 'Copied. Paste it on the official site.');
    } catch {
      if (!dialog.open) return;
      prompt.focus();
      prompt.select();
      status.textContent = t('已选中指令，可长按或用键盘复制。', 'Prompt selected. Touch and hold or use your keyboard to copy.');
    }
  }
  dialog.querySelector('[data-chat-copy]').addEventListener('click', copyPrompt);
  dialog.querySelectorAll('[data-chat-open]').forEach((link) => {
    link.addEventListener('click', (event) => {
      void copyPrompt();
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || matchMedia('(pointer: coarse)').matches) return;
      event.preventDefault();
      window.open(link.href, '_blank', 'popup,width=720,height=800,noopener,noreferrer');
    });
  });
  dialog.addEventListener('close', () => { prompt.value = ''; });
}
