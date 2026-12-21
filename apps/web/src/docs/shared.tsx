import { Link } from '@tanstack/react-router';
import { Check, Copy } from 'lucide-react';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isLanguage } from '../i18n';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { isDocsPageId, type DocsLanguage, type Localized, type TemplateContext } from './model';
import type { ReferenceEntry } from './reference';

/** The language of the documentation: the panel's. */
export const useDocsLanguage = (): DocsLanguage => {
  const { i18n } = useTranslation();
  return isLanguage(i18n.resolvedLanguage) ? i18n.resolvedLanguage : 'en';
};

export const pick = <T,>(value: T | Localized<T>, language: DocsLanguage): T => (
  value && typeof value === 'object' && 'en' in value && 'es' in value ? (value as Localized<T>)[language] : value as T
);

/** A link inside the documentation (/docs/<page>[/<recipe>][#anchor], or #anchor of this page) or out of it (https://...). */
export const DocsLink = ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => {
  const match = /^\/docs\/([a-z-]+)(?:\/([a-z0-9-]+))?(?:#([a-z0-9-]+))?$/.exec(href);
  if (match && isDocsPageId(match[1])) {
    const [, page, recipe, hash] = match;
    if (page === 'recipes' && recipe) {
      return <Link className={className} to="/docs/recipes/$recipeId" params={{ recipeId: recipe }} hash={hash}>{children}</Link>;
    }
    return <Link className={className} to="/docs/$page" params={{ page }} hash={hash}>{children}</Link>;
  }
  if (href.startsWith('#')) return <a className={className} href={href}>{children}</a>;
  return <a className={className} href={href} target="_blank" rel="noreferrer">{children}</a>;
};

export const inlineCodeClass = 'rounded-md border border-line bg-bg px-1.5 py-px font-mono text-[0.88em] text-fg [overflow-wrap:anywhere]';

const INLINE_PATTERN = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;

/** Text with `code`, **bold**, and [links](/docs/page#anchor). */
export const InlineText = ({ text }: { text: string }) => (
  <>
    {text.split(INLINE_PATTERN).map((part, index) => {
      if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={index} className={inlineCodeClass}>{part.slice(1, -1)}</code>;
      if (part.startsWith('**') && part.endsWith('**')) return <strong key={index} className="font-semibold text-fg">{part.slice(2, -2)}</strong>;
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (link) return <DocsLink key={index} href={link[2]}><InlineText text={link[1]} /></DocsLink>;
      return <Fragment key={index}>{part}</Fragment>;
    })}
  </>
);

/** How a variable or function is written, with the name of each of its parts. */
export const usageOf = ({ usage, insert, name }: ReferenceEntry, language: DocsLanguage): string => (
  usage ? pick(usage, language) : insert.startsWith('{') ? insert : name
);

/** The example of a variable or function and what it shows. */
export const EntryExample = ({ entry, className }: { entry: ReferenceEntry; className?: string }) => {
  const language = useDocsLanguage();
  if (!entry.example) return null;
  return (
    <code className={cn(inlineCodeClass, className)}>
      {pick(entry.example, language)}
      {entry.result && <span className="text-fg-muted"> → <span className="text-ok">{pick(entry.result, language)}</span></span>}
    </code>
  );
};

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/** Copies a text; says so for a moment. */
export const CopyButton = ({ text, what, className, showLabel = false }: { text: string; what?: string; className?: string; showLabel?: boolean }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timeout = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timeout);
  }, [copied]);
  const label = copied ? t('docs.copied') : what ? t('docs.copyLabel', { what }) : t('docs.copy');
  return (
    <Button
      variant="ghost"
      size={showLabel ? 'sm' : 'iconSm'}
      className={cn('text-fg-muted', className, copied && 'text-ok hover:text-ok')}
      aria-label={label}
      title={label}
      onClick={() => { void copyText(text).then(setCopied); }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {showLabel && (copied ? t('docs.copied') : t('docs.copy'))}
    </Button>
  );
};

/** A template or any value as code, with a copy button. */
export const CodeValue = ({ code, what, className }: { code: string; what?: string; className?: string }) => (
  <div className={cn('group relative min-w-0 rounded-lg border border-line bg-bg', className)}>
    <pre className="m-0 overflow-x-auto py-2 pr-10 pl-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg [overflow-wrap:anywhere]">{code}</pre>
    <CopyButton text={code} what={what} className="absolute top-1 right-1" />
  </div>
);

const EVERYWHERE: TemplateContext[] = ['command', 'request', 'response', 'error', 'reaction', 'event', 'timer', 'expiration'];
const COMMAND_PARTS: TemplateContext[] = ['request', 'response', 'error'];

/** Where a variable or function can be used, in a few words. */
export const useContextLabels = () => {
  const { t } = useTranslation();
  return (contexts: TemplateContext[]): string[] => {
    if (EVERYWHERE.every((context) => contexts.includes(context))) return [t('docs.contextsEverywhere')];
    const shown = contexts.includes('command') ? contexts.filter((context) => !COMMAND_PARTS.includes(context)) : contexts;
    return shown.map((context) => t(`docs.contexts.${context}`));
  };
};
