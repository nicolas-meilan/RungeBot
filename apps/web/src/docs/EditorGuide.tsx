import { BookOpen, ChefHat, ExternalLink, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../ui/cn';
import type { DocsPageId, TemplateContext } from './model';
import type { ReferenceEntry } from './reference';
import { TemplateHelp, type TemplateTarget } from './TemplateHelp';

export type EditorGuideKind = 'command' | 'event' | 'timer' | 'expiration' | 'overlay';

const GUIDE_PAGE: Record<EditorGuideKind, { page: DocsPageId; section?: string }> = {
  command: { page: 'commands', section: 'create' },
  event: { page: 'events' },
  timer: { page: 'timers', section: 'create' },
  expiration: { page: 'lists', section: 'expiration' },
  overlay: { page: 'overlay', section: 'elements' },
};

const linkClass = 'inline-flex items-center gap-1.5 text-xs font-medium text-accent no-underline hover:underline';

const GuideLinks = ({ kind }: { kind: EditorGuideKind }) => {
  const { t } = useTranslation();
  const { page, section } = GUIDE_PAGE[kind];
  return (
    <>
      <a className={linkClass} href={`/docs/${page}${section ? `#${section}` : ''}`} target="_blank" rel="noreferrer">
        <BookOpen className="size-3.5" aria-hidden />{t('editorGuide.guide')}<ExternalLink className="size-3" aria-hidden />
      </a>
      <a className={linkClass} href="/docs/recipes" target="_blank" rel="noreferrer">
        <ChefHat className="size-3.5" aria-hidden />{t('editorGuide.recipes')}<ExternalLink className="size-3" aria-hidden />
      </a>
    </>
  );
};

/**
 * Passive reference panel for an editor: explains the template syntax with a read-only example,
 * opens the variables/functions picker (only `variables` when given, like the overlay's), and links to the docs.
 * `compact` shows only the links.
 */
export const EditorGuide = ({ kind, contexts, variables, target, compact = false, className }: {
  kind: EditorGuideKind;
  contexts?: TemplateContext[];
  /** Only these variables, without functions. */
  variables?: ReferenceEntry[];
  target?: TemplateTarget;
  compact?: boolean;
  className?: string;
}) => {
  const { t } = useTranslation();
  const helpLabel = t(variables ? 'editorGuide.variablesButton' : 'editorGuide.helpButton');
  if (compact) {
    return (
      <aside aria-label={t('editorGuide.label')} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed border-line-strong bg-nav/50 px-4 py-2.5', className)}>
        <span className="inline-flex items-center gap-2 text-xs font-medium text-fg-muted"><Lightbulb className="size-3.5 text-accent" aria-hidden />{t('editorGuide.needHelp')}</span>
        <TemplateHelp contexts={contexts} variables={variables} target={target} label={helpLabel} linkStyle />
        <GuideLinks kind={kind} />
      </aside>
    );
  }
  return (
    <aside aria-label={t('editorGuide.label')} className={cn('flex flex-col gap-3.5 rounded-xl border border-dashed border-line-strong bg-nav/50 p-4 text-fg-muted', className)}>
      <div className="flex items-start gap-2.5">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-sm font-semibold text-fg-soft">{t(`editorGuide.${kind}.title`)}</h2>
          <p className="m-0 text-[13px] leading-relaxed text-fg-muted">{t(`editorGuide.${kind}.text`)}</p>
        </div>
      </div>
      <div className="border-l-2 border-accent/40 pl-3">
        <span className="block text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{t('editorGuide.example')}</span>
        <code className="mt-0.5 block font-mono text-xs leading-relaxed [overflow-wrap:anywhere] text-fg-soft select-all">
          {t(`editorGuide.${kind}.example`)}
        </code>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-line pt-3">
        <TemplateHelp
          contexts={contexts}
          variables={variables}
          target={target}
          label={helpLabel}
          linkStyle
          className={linkClass}
        />
        <GuideLinks kind={kind} />
      </div>
    </aside>
  );
};
