import { getEntry } from 'astro:content';
import navfolioConfig from '../../navfolio.config';
import {
  getConfiguredPageModules,
  getResolvedPageModule,
  getResolvedPageModules,
  normalizeModuleRoute,
} from '../plugins/config';
import type { NavfolioPageModuleId } from '@navfolio/pages';
import type { NavfolioConfig } from '../plugins/types';
import { isEnglish } from '../utils/site-language';

export async function getSiteConfig(pathname = '/') {
  const entry = await getEntry('siteConfig', 'config');

  if (!entry) {
    throw new Error('Missing site config entry in src/config/site.toml');
  }

  const config = entry.data;
  if (!isEnglish(pathname)) return config;
  return {
    ...config,
    theme: { ...config.theme, lang: 'en' as const },
    site: {
      ...config.site, title: 'Weiqiao Shan', pageTitle: 'Weiqiao Shan',
      description: 'Weiqiao Shan’s research on speech language models, conditional computation and machine translation.',
      pageDescription: 'Research experience, selected publications and public projects by Weiqiao Shan.',
      footerNote: 'Built with Navfolio',
    },
    pages: {
      ...config.pages, projects: {
        ...config.pages.projects, title: 'Projects',
        subtitle: 'Speech language models, conditional computation, machine translation and personal tools.',
      },
    },
    profile: {
      ...config.profile, name: 'Weiqiao Shan', handle: '单韦乔',
      role: 'PhD candidate in Computer Science and Technology, Northeastern University',
    },
    home: {
      ...config.home,
      quote: { ...config.home.quote, text: ['Do the work well. Take life seriously.'] },
      intro: {
        ...config.home.intro, title: 'I’m Weiqiao Shan', name: 'Weiqiao Shan',
        body: [
          'I am a PhD candidate in Computer Science and Technology at Northeastern University, China, with expected graduation in January 2027. My research focuses on speech language models, conditional computation, and multilingual machine translation.',
          'My recent work covers data-constrained MoE upcycling, audio encoder fusion, and early exit in Transformers. I have contributed to public speech foundation models and WMT systems.',
        ],
      },
      navigation: config.home.navigation.map((item) => item.href === '/ai-watch/' ? ({
        ...item, title: 'AI Research & Models', subtitle: 'Public updates from OpenAI and Anthropic',
      }) : item),
      links: config.home.links.map((item) => ({ ...item, label: item.label === '电子邮件' ? 'Email' : item.label })),
    },
  } satisfies typeof config;
}

export async function getThemePalette() {
  const { theme } = await getSiteConfig();

  return theme.palette;
}

const defaultModuleRoutes: Record<string, string> = {
  projects: '/projects',
  vibe: '/vibe',
};

interface TopNavLinkConfig {
  label: string;
  href?: string;
  module?: string;
  disabled?: boolean;
}

export interface ResolvedTopNavLink {
  label: string;
  href: string;
}

function linkMatchesModule(href: string, moduleId: NavfolioPageModuleId, moduleRoute: string) {
  if (href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('#')) {
    return false;
  }

  const normalizedHref = normalizeModuleRoute(href);

  return normalizedHref === defaultModuleRoutes[moduleId] || normalizedHref === moduleRoute;
}

const englishNavigation: Record<string, string> = {
  '/': 'Home', '/projects/': 'Projects', '/ai-watch/': 'AI Research & Models',
  '/reading/': 'Reading', '/bookshelf/': 'Bookshelf', '/favorites/': 'Favorites',
  '/model-access/': 'Model Access',
};

export async function getTopNavLinks(pathname = '/') {
  const { topNav } = await getSiteConfig();
  const resolved = resolveTopNavLinks(topNav.links, navfolioConfig);
  if (!isEnglish(pathname)) return resolved;
  return resolved.map((link) => {
    const label = englishNavigation[`${link.href.replace(/\/$/, '')}/`];
    return label ? { label, href: `/en${link.href}` } : link;
  });
}

export function resolveTopNavLinks(
  links: TopNavLinkConfig[],
  config: NavfolioConfig,
): ResolvedTopNavLink[] {
  const configuredModules = getConfiguredPageModules(config);

  return links.flatMap((link) => {
    if (link.disabled) return [];

    if (link.module) {
      const resolvedModule = getResolvedPageModule(config, link.module);

      if (!resolvedModule) return [];

      return [
        {
          label: link.label || resolvedModule.nav.label,
          href: resolvedModule.route,
        },
      ];
    }

    const href = link.href;

    if (!href) return [];

    const matchedModule = configuredModules.find((module) =>
      linkMatchesModule(href, module.id, normalizeModuleRoute(module.route)),
    );

    if (!matchedModule) {
      return [
        {
          label: link.label,
          href,
        },
      ];
    }

    const resolvedModule = getResolvedPageModule(config, matchedModule.id);

    if (!resolvedModule) return [];

    return [
      {
        label: link.label,
        href: resolvedModule.route,
      },
    ];
  });
}

export function getRouteLabels(): Record<string, string> {
  const routeLabels: Record<string, string> = {
    '/blog': 'blog',
    '/archive': 'archive',
    '/about': 'about',
  };

  for (const module of getResolvedPageModules(navfolioConfig)) {
    routeLabels[module.route] = module.id;
  }

  return routeLabels;
}

export type SiteConfig = Awaited<ReturnType<typeof getSiteConfig>>;
export type ThemePalette = SiteConfig['theme']['palette'];
export type SiteProfile = SiteConfig['profile'];
export type SiteTheme = SiteConfig['theme'];
export type SiteLink = SiteConfig['topNav']['links'][number];
export type SiteSearch = SiteConfig['search'];
export type SiteMath = SiteConfig['math'];
export type SiteFonts = SiteConfig['fonts'];
export type SitePages = SiteConfig['pages'];
export type HomeNavigationItem = SiteConfig['home']['navigation'][number];
export type HomeLinkItem = SiteConfig['home']['links'][number];
export type HomeDoingItem = SiteConfig['home']['doing'][number];
export type HomeIntro = SiteConfig['home']['intro'];
export type HomeQuote = SiteConfig['home']['quote'];
export type HomeLatest = SiteConfig['home']['latest'];
