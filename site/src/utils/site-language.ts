const base = import.meta.env.BASE_URL.replace(/\/$/, '');
const localizedPages = /^\/(?:projects(?:\/[^/]+)?|academic-events|conference-deadlines|reading|perspectives|bookshelf|ai-watch|model-access|favorites)(?:\/)?$/;

export function sitePath(pathname: string) {
  return base && (pathname === base || pathname.startsWith(`${base}/`))
    ? pathname.slice(base.length) || '/'
    : pathname;
}

export function isEnglish(pathname: string) {
  return /^\/en(?:\/|$)/.test(sitePath(pathname));
}

export function siteLink(path: string, english = false) {
  return `${base}${english ? '/en' : ''}${path.startsWith('/') ? path : `/${path}`}`;
}

export function languageLink(pathname: string) {
  const english = isEnglish(pathname);
  const path = sitePath(pathname).replace(/^\/en(?=\/|$)/, '') || '/';
  return siteLink(path === '/' || localizedPages.test(path) ? path : '/', !english);
}

export function languageText(pathname: string) {
  return isEnglish(pathname) ? (_zh: string, en: string) => en : (zh: string, _en: string) => zh;
}
