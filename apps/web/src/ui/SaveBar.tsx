import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The button that saves an editor, always in view: it stays at the bottom of the page while its form is on screen,
 * on a bar of its own so it is not lost among the fields behind it. Goes last in the `<form>`, outside any card.
 */
export const SaveBar = ({ dirty, children }: { dirty: boolean; children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    // Where the AI helper's button would cover it, it makes room for it.
    <div data-save-bar className="sticky bottom-3 z-10 flex items-center justify-end gap-3 rounded-xl border border-line-strong bg-raised px-3 py-2.5 shadow-pop max-[1760px]:mr-(--helper-space,0px)">
      {dirty && (
        <span role="status" className="mr-auto flex items-center gap-2 pl-1 text-sm text-fg-soft">
          <span className="size-2 shrink-0 rounded-full bg-warn" aria-hidden />
          {t('common.unsaved')}
        </span>
      )}
      {children}
    </div>
  );
};
