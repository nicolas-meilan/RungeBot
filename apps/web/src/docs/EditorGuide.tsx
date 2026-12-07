import { BookOpen, ExternalLink, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { buttonVariants } from '../ui/Button';
import { cn } from '../ui/cn';
import type { DocsPageId, TemplateContext } from './model';
import { CodeValue } from './shared';
import { TemplateHelp, type TemplateTarget } from './TemplateHelp';

export type EditorGuideKind = 'command' | 'event' | 'timer' | 'expiration';

const GUIDE_PAGE: Record<EditorGuideKind, { page: DocsPageId; section?: string }> = {
  command: { page: 'commands', section: 'create' },
  event: { page: 'events' },
  timer: { page: 'timers', section: 'create' },
  expiration: { page: 'lists', section: 'expiration' },
};

const linkClass = 'inline-flex items-center gap-1.5 text-sm font-medium text-accent no-underline hover:underline';

const GuideLinks = ({ kind }: { kind: EditorGuideKind }) => {
  const { t } = useTranslation();
  const { page, section } = GUIDE_PAGE[kind];
  return (
    <>
      <a className={linkClass} href={`/docs/${page}${section ? `#${section}` : ''}`} target="_blank" rel="noreferrer">
        <BookOpen className="size-4" aria-hidden />{t('editorGuide.guide')}<ExternalLink className="size-3" aria-hidden />
      </a>
      <a className={linkClass} href="/docs/recipes" target="_blank" rel="noreferrer">
        {t('editorGuide.recipes')}<ExternalLink className="size-3" aria-hidden />
      </a>
    </>
  );
};

/**
 * The help at the top of an editor: what its template is, an example, the variables and functions it
 * can use, and its page of the guide. `compact` (something that already exists) shows only the links.
 */
export const EditorGuide = ({ kind, contexts, target, compact = false }: {
  kind: EditorGuideKind;
  contexts: TemplateContext[];
  target?: TemplateTarget;
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  if (compact) {
    return (
      <aside aria-label={t('editorGuide.label')} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-accent/25 bg-accent-soft/40 px-4 py-2.5">
        <span className="inline-flex items-center gap-2 text-sm text-fg-soft"><Lightbulb className="size-4 text-accent" aria-hidden />{t('editorGuide.needHelp')}</span>
        <TemplateHelp contexts={contexts} target={target} label={t('editorGuide.helpButton')} />
        <GuideLinks kind={kind} />
      </aside>
    );
  }
  return (
    <aside aria-label={t('editorGuide.label')} className="flex flex-col gap-3 rounded-2xl border border-accent/30 bg-accent-soft/40 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden><Lightbulb className="size-5" /></span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-base font-semibold text-fg">{t(`editorGuide.${kind}.title`)}</h2>
          <p className="m-0 text-sm leading-relaxed text-fg-soft">{t(`editorGuide.${kind}.text`)}</p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold tracking-wide text-fg-muted uppercase">{t('editorGuide.example')}</span>
        <CodeValue code={t(`editorGuide.${kind}.example`)} />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <TemplateHelp
          contexts={contexts}
          target={target}
          label={t('editorGuide.helpButton')}
          className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'h-10 border-0 px-4 text-on-accent hover:bg-accent-strong hover:text-on-accent')}
        />
        <GuideLinks kind={kind} />
      </div>
    </aside>
  );
};
