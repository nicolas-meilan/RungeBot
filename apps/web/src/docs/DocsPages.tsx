import { Link, Navigate, Outlet, useLocation, useParams, useRouterState } from '@tanstack/react-router';
import { BookOpen, Check, ChevronDown, Download, Heart, Languages, LogIn, PanelsTopLeft, Sparkles } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DonateButton } from '../about/PanelDialogs';
import { ABOUT } from '../about/aboutInfo';
import { LANGUAGE_NAMES } from '../i18n';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { twitchPreset } from '../content/commands/twitchPresets';
import { useSession } from '../session/session';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { Backdrop } from '../ui/AuthLayout';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { BackIcon, backLinkClass } from '../ui/layout';
import { LOGO_URL } from '../ui/logo';
import { BlockView, ChatTranscript, StepsView } from './blocks';
import { COMPARISON_PAGE_IDS, GUIDE_PAGE_IDS, isDocsPageId, pageNameOf, RECIPE_GROUPS, type Block, type DocsLanguage, type DocsPageId } from './model';
import { DOCS_PAGES } from './pages';
import { findRecipe, RECIPES } from './recipes';
import { InlineText, useDocsLanguage } from './shared';
import { DOCS_SITE_LANGUAGES, useDocsSite, type DocsSite } from './site/site';
import { DESKTOP_PANEL_HISTORY_INDEX } from './DocsLink';

const navLinkClass = 'block rounded-lg px-3 py-1.5 text-sm text-fg-muted no-underline transition-colors hover:bg-raised hover:text-fg';
const activeNavLinkClass = cn(navLinkClass, 'bg-active font-medium text-fg hover:bg-active');

type Heading = Extract<Block, { type: 'heading' }>;

const headingsOf = (blocks: Block[]): Heading[] => blocks.filter((block): block is Heading => block.type === 'heading');

const sectionLinkClass = 'block rounded-md px-2 py-1 text-[13px] text-fg-muted no-underline transition-colors hover:bg-raised hover:text-fg';

/** The sections of the open page, the parts (level 3) under their section. */
const SectionLinks = ({ page, headings, onNavigate }: { page: DocsPageId; headings: Heading[]; onNavigate?: () => void }) => (
  <ul className="m-0 mt-0.5 ml-3 flex list-none flex-col gap-0.5 border-l border-line p-0 pl-2">
    {headings.map(({ id, text, level }) => (
      <li key={id} className={cn(level === 3 && 'pl-3')}>
        <Link to="/docs/$page" params={{ page }} hash={id} className={cn(sectionLinkClass, level === 3 && 'text-xs')} onClick={onNavigate}>
          <InlineText text={text} />
        </Link>
      </li>
    ))}
  </ul>
);

/** The recipes by group, under the recipes page. */
const RecipeLinks = ({ language, onNavigate }: { language: DocsLanguage; onNavigate?: () => void }) => {
  const groups = new Map(headingsOf(DOCS_PAGES[language].recipes.blocks).map(({ id, text }) => [id, text]));
  return (
    <ul className="m-0 mt-0.5 ml-3 flex list-none flex-col gap-1.5 border-l border-line p-0 pl-2">
      {RECIPE_GROUPS.map((group) => (
        <li key={group}>
          <Link to="/docs/$page" params={{ page: 'recipes' }} hash={group} className={cn(sectionLinkClass, 'font-semibold text-fg-soft')} onClick={onNavigate}>
            {groups.get(group)}
          </Link>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 pl-3">
            {RECIPES.filter((recipe) => recipe.group === group).map(({ id, content }) => (
              <li key={id}>
                <Link
                  to="/docs/recipes/$recipeId"
                  params={{ recipeId: id }}
                  className={cn(sectionLinkClass, 'text-xs')}
                  activeProps={{ className: cn(sectionLinkClass, 'bg-active text-xs font-medium text-fg'), 'aria-current': 'page' }}
                  onClick={onNavigate}
                >
                  {content[language].title}
                </Link>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
};

/** Links to pages of the documentation; the open one shows its sections, and the recipes page its recipes. */
const PageLinks = ({ pages, onNavigate }: { pages: readonly DocsPageId[]; onNavigate?: () => void }) => {
  const language = useDocsLanguage();
  const { page: current, recipeId } = useParams({ strict: false });
  const open = recipeId ? 'recipes' : current;
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {pages.map((page) => (
        <li key={page}>
          <Link
            to="/docs/$page"
            params={{ page }}
            className={navLinkClass}
            activeProps={{ className: activeNavLinkClass, 'aria-current': 'page' }}
            activeOptions={{ includeHash: false }}
            onClick={onNavigate}
          >
            {pageNameOf(DOCS_PAGES[language][page])}
          </Link>
          {page === open && page !== 'recipes' && <SectionLinks page={page} headings={headingsOf(DOCS_PAGES[language][page].blocks)} onNavigate={onNavigate} />}
          {page === 'recipes' && open === 'recipes' && <RecipeLinks language={language} onNavigate={onNavigate} />}
        </li>
      ))}
    </ul>
  );
};

/** The index: the guide and, on the public site, the comparisons with other bots. */
const DocsNav = ({ onNavigate }: { onNavigate?: () => void }) => {
  const { t } = useTranslation();
  const site = useDocsSite();
  return (
    <>
      <PageLinks pages={GUIDE_PAGE_IDS} onNavigate={onNavigate} />
      {site && (
        <>
          <p className="m-0 mt-4 mb-1 px-3 text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{t('docs.comparisons')}</p>
          <PageLinks pages={COMPARISON_PAGE_IDS} onNavigate={onNavigate} />
        </>
      )}
    </>
  );
};

/** The way into the panel: open it with a session, or log in. */
const PanelButton = () => {
  const { t } = useTranslation();
  const session = useSession();
  if (getDesktopBridge()) {
    return (
      <Button size="sm" variant="primary" className="max-sm:size-8 max-sm:px-0" onClick={() => {
        const panelIndex = Number(window.sessionStorage.getItem(DESKTOP_PANEL_HISTORY_INDEX));
        const currentIndex = window.history.state?.__TSR_index;
        if (Number.isInteger(panelIndex) && typeof currentIndex === 'number' && panelIndex < currentIndex) {
          window.history.go(panelIndex - currentIndex);
        } else {
          window.history.back();
        }
      }}>
        <BackIcon aria-hidden /><span className="max-sm:sr-only">{t('docs.backToPanel')}</span>
      </Button>
    );
  }
  if (session.data) {
    return (
      <Button asChild size="sm" variant="primary" className="max-sm:size-8 max-sm:px-0">
        <Link to="/"><PanelsTopLeft aria-hidden /><span className="max-sm:sr-only">{t('docs.openPanel')}</span></Link>
      </Button>
    );
  }
  return (
    <Button asChild size="sm" variant="primary" className="max-sm:size-8 max-sm:px-0">
      <Link to="/"><LogIn aria-hidden /><span className="max-sm:sr-only">{t('docs.logIn')}</span></Link>
    </Button>
  );
};

/**
 * The public site's language menu, the landing's own (Header.astro): a <details> that works before
 * hydration, with a link to the same page in each language. A click outside, Escape, or a link closes it.
 */
const SiteLanguageMenu = ({ site, page }: { site: DocsSite; page: string }) => {
  const { t } = useTranslation();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      const node = menu.current;
      const target = event.target instanceof Node ? event.target : null;
      if (node?.open && (!target || !node.contains(target) || (target instanceof Element && target.closest('a')))) node.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      const node = menu.current;
      if (event.key !== 'Escape' || !node?.open) return;
      node.open = false;
      node.querySelector('summary')?.focus();
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  return (
    <details ref={menu} className="group relative">
      <summary
        aria-label={t('language.label')}
        className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-[10px] border border-line-strong bg-surface/80 px-2.5 text-[13px] font-medium text-fg transition-colors hover:border-accent/60 max-sm:px-2 [&::-webkit-details-marker]:hidden"
      >
        <Languages className="size-4 text-fg-muted" aria-hidden />
        <span className="max-md:sr-only">{LANGUAGE_NAMES[site.language]}</span>
        <ChevronDown className="size-3.5 text-fg-muted transition-transform group-open:rotate-180 max-sm:hidden" aria-hidden />
      </summary>
      <ul className="absolute top-[calc(100%+8px)] right-0 z-30 m-0 w-44 list-none rounded-xl border border-line-strong bg-raised p-1 shadow-pop">
        {DOCS_SITE_LANGUAGES.map((language) => (
          <li key={language}>
            <a
              href={`${site.basepaths[language].replace(/\/$/, '')}${page}`}
              hrefLang={language}
              data-site-language={language}
              lang={language}
              aria-current={language === site.language ? 'true' : undefined}
              className={cn(
                'flex min-h-10 items-center justify-between gap-3 rounded-lg px-3 text-sm font-medium no-underline hover:bg-active hover:text-fg',
                language === site.language ? 'bg-active text-fg' : 'text-fg-soft',
              )}
            >
              {LANGUAGE_NAMES[language]}
              {language === site.language && <Check className="size-[15px] text-accent" aria-hidden />}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
};

/**
 * The header's actions on the public site: the same page in the other language, the landing's
 * download, and its donations.
 */
const SiteActions = ({ site }: { site: DocsSite }) => {
  const { t } = useTranslation();
  const pathname = useLocation({ select: (location) => location.pathname });
  const current = site.basepaths[site.language].replace(/\/$/, '');
  const page = pathname.startsWith(`${current}/`) ? pathname.slice(current.length) : pathname;
  return (
    <>
      <Button asChild size="sm" variant="secondary" className="max-lg:size-8 max-lg:px-0">
        <a href={`${ABOUT.homeUrl}docs/ai.md`} target="_blank" rel="noreferrer" title={t('docs.aiGuide')}>
          <Sparkles aria-hidden /><span className="max-lg:sr-only">{t('docs.aiGuide')}</span>
        </a>
      </Button>
      <SiteLanguageMenu site={site} page={page} />
      <Button asChild size="sm" variant="primary" className="max-md:size-8 max-md:px-0">
        <a href={site.homes[site.language]}><Download aria-hidden /><span className="max-md:sr-only">{t('docs.download')}</span></a>
      </Button>
      <Button
        asChild
        size="sm"
        variant="secondary"
        className="border-red-500/40 bg-red-500/10 text-red-500 max-md:size-8 max-md:px-0 hover:border-red-500/70 hover:bg-red-500/20 hover:text-red-500"
      >
        <a href={`${site.homes[site.language]}#donate`}>
          <Heart className="fill-current" aria-hidden /><span className="max-md:sr-only">{t('donations.open')}</span>
        </a>
      </Button>
    </>
  );
};

/**
 * The public documentation (/docs): no session needed. A header with the language and the way into
 * the panel (on the public site, the landing's download instead), the index on the side (a
 * disclosure on small screens), and the page.
 */
export const DocsLayout = () => {
  const { t } = useTranslation();
  const site = useDocsSite();
  const index = useRef<HTMLDetailsElement>(null);
  const brand = (
    <>
      <img className="size-11 object-contain" src={LOGO_URL} alt="" />
      <span className="text-base font-bold tracking-tight text-fg sm:text-lg">RungeBot</span>
      <span className="text-xs text-fg-muted sm:text-sm">{t('docs.title')}</span>
    </>
  );
  return (
    <div className="relative min-h-dvh bg-bg">
      <Backdrop className="fixed" />
      <header className="sticky top-0 z-30 border-b border-line bg-nav/90 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-[1400px] max-[440px]:flex-wrap items-center gap-2 px-3 py-2 sm:h-16 sm:flex-nowrap sm:px-3 sm:py-0 md:px-6">
          {site
            ? <a href={site.homes[site.language]} className="flex shrink-0 items-center gap-2 no-underline" aria-label={t('docs.siteHome')}>{brand}</a>
            : <Link to="/docs/$page" params={{ page: 'start' }} className="flex shrink-0 items-center gap-2 no-underline">{brand}</Link>}
          <div className="ml-auto flex shrink-0 items-center gap-2 max-[440px]:ml-0 max-[440px]:w-full max-[440px]:justify-end">
            {site ? <SiteActions site={site} /> : (
              <>
                <Button asChild size="sm" variant="secondary" className="max-lg:size-8 max-lg:px-0">
                  <a href={`${ABOUT.homeUrl}docs/ai.md`} target="_blank" rel="noreferrer" title={t('docs.aiGuide')}>
                    <Sparkles aria-hidden /><span className="max-lg:sr-only">{t('docs.aiGuide')}</span>
                  </a>
                </Button>
                <LanguageSelect className="w-36 max-sm:w-9" iconOnlyOnSmall />
                <PanelButton />
                <DonateButton size="sm" />
              </>
            )}
          </div>
        </div>
      </header>
      <div className="relative mx-auto grid max-w-[1400px] gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:py-10">
        <nav aria-label={t('docs.menu')} className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pr-1">
            <DocsNav />
          </div>
        </nav>
        <div className="min-w-0">
          <details ref={index} className="mb-6 rounded-xl border border-line bg-surface lg:hidden">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-semibold">
              {t('docs.index')}
              <ChevronDown className="size-4 text-fg-muted" aria-hidden />
            </summary>
            <nav aria-label={t('docs.menu')} className="max-h-[70dvh] overflow-y-auto border-t border-line p-2">
              <DocsNav onNavigate={() => { if (index.current) index.current.open = false; }} />
            </nav>
          </details>
          <Outlet />
        </div>
      </div>
    </div>
  );
};

/** The headings of a page, for "On this page": the parts (level 3) under their section. */
const OnThisPage = ({ blocks }: { blocks: Block[] }) => {
  const { t } = useTranslation();
  const headings = headingsOf(blocks);
  if (headings.length === 0) return null;
  return (
    <nav aria-label={t('docs.onThisPage')} className="hidden xl:block">
      <div className="sticky top-24 flex flex-col gap-2">
        <span className="text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{t('docs.onThisPage')}</span>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {headings.map(({ id, text, level }) => (
            <li key={id} className={cn(level === 3 && 'pl-3')}>
              <a href={`#${id}`} className={cn('text-fg-muted no-underline hover:text-fg', level === 3 ? 'text-xs' : 'text-[13px]')}><InlineText text={text} /></a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
};

/** Scrolls to the #section of the address once the page is on screen, and to the top without one. */
const useScrollToHash = (key: string) => {
  const hash = useRouterState({ select: (state) => state.location.hash });
  // On the public site, the page a visitor landed on: the browser placed it before it hydrated, and they may have scrolled.
  const landed = useRef<string | null>(useDocsSite() ? `${key}${hash}` : null);
  useEffect(() => {
    if (landed.current === `${key}${hash}`) return;
    landed.current = null;
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (id) document.getElementById(id)?.scrollIntoView();
    else window.scrollTo?.(0, 0);
  }, [key, hash]);
};

/** The day a page's facts about others were checked: they may have changed since. */
const CheckedOn = ({ date }: { date: string }) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  const shown = new Intl.DateTimeFormat(language === 'es' ? 'es-AR' : 'en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
  return <p className="m-0 text-sm text-fg-muted"><time dateTime={date}>{t('docs.checkedOn', { date: shown })}</time></p>;
};

const PageTitle = ({ title, summary, checked, back }: { title: string; summary: string; checked?: string; back?: ReactNode }) => (
  <header className="flex flex-col gap-2">
    {back}
    <h1 className="m-0 text-3xl font-bold tracking-tight text-fg sm:text-4xl">{title}</h1>
    <p className="m-0 max-w-3xl text-base text-fg-muted">{summary}</p>
    {checked && <CheckedOn date={checked} />}
  </header>
);

const NotFoundPage = () => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="m-0 text-fg-soft">{t('docs.pageNotFound')}</p>
      <Link to="/docs/$page" params={{ page: 'start' }}><BookOpen className="mr-1 inline size-4" aria-hidden />{pageNameOf(DOCS_PAGES.en.start)}</Link>
    </div>
  );
};

export const DocsPageRoute = () => {
  const { page } = useParams({ strict: false });
  const language = useDocsLanguage();
  useScrollToHash(`${page}`);
  if (!page || !isDocsPageId(page)) return <NotFoundPage />;
  const { title, summary, checked, blocks } = DOCS_PAGES[language][page];
  return (
    <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_200px]">
      <article className="flex min-w-0 max-w-4xl flex-col gap-4">
        <PageTitle title={title} summary={summary} checked={checked} />
        {blocks.map((block, index) => <BlockView key={`${page}-${index}`} block={block} page={page as DocsPageId} />)}
      </article>
      <OnThisPage blocks={blocks} />
    </div>
  );
};

/** On the public site, a recipe is often the first page someone sees: what it is for, before what to create. */
const RecipeIntro = ({ site }: { site: DocsSite }) => {
  const { t } = useTranslation();
  return (
    <p className="m-0 max-w-3xl text-[15px] leading-relaxed text-fg-soft">
      {t('docs.recipeIntro')} <a href={site.homes[site.language]}>{t('docs.recipeIntroLink')}</a> {t('docs.recipeIntroEnd')}
    </p>
  );
};

/** On the public site, the way to use the recipe: install RungeBot, and how it starts. */
const RecipeDownload = ({ site }: { site: DocsSite }) => {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="recipe-download" className="flex flex-col items-start gap-3 rounded-xl border border-accent/30 bg-accent-soft/40 p-5">
      <h2 id="recipe-download" className="m-0 text-xl font-bold tracking-tight">{t('docs.recipeDownload.title')}</h2>
      <p className="m-0 text-[15px] leading-relaxed text-fg-soft">{t('docs.recipeDownload.text')}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="primary">
          <a href={site.homes[site.language]}><Download aria-hidden />{t('docs.recipeDownload.button')}</a>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/docs/$page" params={{ page: 'start' }}><BookOpen aria-hidden />{t('docs.recipeDownload.start')}</Link>
        </Button>
      </div>
    </section>
  );
};

export const RecipeRoute = () => {
  const { t } = useTranslation();
  const { recipeId } = useParams({ strict: false });
  const language = useDocsLanguage();
  const site = useDocsSite();
  useScrollToHash(`recipe-${recipeId}`);
  const recipe = recipeId ? findRecipe(recipeId) : undefined;
  if (!recipe) return <NotFoundPage />;
  const { title, summary, steps, conversation, notes } = recipe.content[language];
  const presetNames = recipe.presets?.map((id) => `\`!${twitchPreset(language, id).command.aliases[0]}\``).join(', ');
  return (
    <article className="flex max-w-4xl min-w-0 flex-col gap-5">
      <PageTitle
        title={title}
        summary={summary}
        back={(
          <Link className={backLinkClass} to="/docs/$page" params={{ page: 'recipes' }}>
            <BackIcon aria-hidden />{t('docs.allRecipes')}
          </Link>
        )}
      />
      {site && <RecipeIntro site={site} />}
      <section aria-labelledby="recipe-steps" className="flex flex-col gap-3">
        <h2 id="recipe-steps" className="m-0 text-xl font-bold tracking-tight">{t('docs.whatToCreate')}</h2>
        {presetNames && <BlockView block={{ type: 'note', tone: 'tip', text: t('docs.readyInPresets', { names: presetNames }) }} page="recipes" />}
        <StepsView steps={steps} />
      </section>
      <section aria-labelledby="recipe-chat" className="flex flex-col gap-3">
        <h2 id="recipe-chat" className="m-0 text-xl font-bold tracking-tight">{t('docs.inChat')}</h2>
        <ChatTranscript turns={conversation} />
      </section>
      <section aria-labelledby="recipe-notes" className="flex flex-col gap-3">
        <h2 id="recipe-notes" className="m-0 text-xl font-bold tracking-tight">{t('docs.howItWorks')}</h2>
        <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-fg-soft">
          {notes.map((note, index) => <li key={index}><InlineText text={note} /></li>)}
        </ul>
        <p className="m-0 flex flex-wrap gap-2 text-sm text-fg-muted">
          {recipe.topics.map((topic) => (
            <Link key={topic} to="/docs/$page" params={{ page: topic }} className="rounded-full border border-line px-3 py-1 no-underline hover:border-accent/50">
              {pageNameOf(DOCS_PAGES[language][topic])}
            </Link>
          ))}
        </p>
      </section>
      {site && <RecipeDownload site={site} />}
    </article>
  );
};

/** /docs opens the first page. */
export const DocsIndexRoute = () => <Navigate to="/docs/$page" params={{ page: 'start' }} replace />;
