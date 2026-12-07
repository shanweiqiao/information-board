export const isEnglish = () => document.documentElement.lang.startsWith('en');
export const t = (zh, en) => isEnglish() ? en : zh;
