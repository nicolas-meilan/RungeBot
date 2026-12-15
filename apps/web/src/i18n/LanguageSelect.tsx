import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../session/session';
import { cn } from '../ui/cn';
import { Select } from '../ui/Select';
import { chooseLanguage, currentLanguage, isLanguage, LANGUAGE_NAMES, LANGUAGES, type Language } from '.';

/** Picks the panel's language; with a session, it is saved for that account. */
export const LanguageSelect = ({ className, iconOnlyOnSmall = false, value, onValueChange, ariaLabel }: {
  className?: string;
  iconOnlyOnSmall?: boolean;
  /** Optional controlled selection for content whose language differs from the panel language. */
  value?: Language;
  onValueChange?: (language: Language) => void;
  ariaLabel?: string;
}) => {
  const { t } = useTranslation();
  const session = useSession();
  const userId = session.data?.user.id;
  return (
    <div className={cn('relative', className)}>
      <Languages className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-fg-muted" aria-hidden />
      <Select
        aria-label={ariaLabel ?? t('language.label')}
        className={cn(
          'h-9 bg-surface/80 pl-9 text-[13px]',
          iconOnlyOnSmall && 'max-sm:pl-0 max-sm:[&>span:first-child]:sr-only max-sm:[&_svg]:hidden',
        )}
        value={value ?? currentLanguage()}
        onValueChange={(language) => {
          if (!isLanguage(language)) return;
          if (onValueChange) onValueChange(language);
          else chooseLanguage(language, userId);
        }}
        options={LANGUAGES.map((language) => ({ value: language, label: LANGUAGE_NAMES[language] }))}
      />
    </div>
  );
};
