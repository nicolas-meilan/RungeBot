import { BookOpen, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DonateButton } from '../about/PanelDialogs';
import { Button } from '../ui/Button';
import type { DocsPageId } from './model';

/** "Guide": the documentation's page (and section) about what this screen does, in a new tab; then the heart that opens the donations. */
export const GuideLink = ({ page, section }: { page: DocsPageId; section?: string }) => {
  const { t } = useTranslation();
  return (
    <>
      <Button asChild variant="secondary">
        <a href={`/docs/${page}${section ? `#${section}` : ''}`} target="_blank" rel="noreferrer">
          <BookOpen aria-hidden />{t('docs.guide')}<ExternalLink className="size-3!" aria-hidden />
        </a>
      </Button>
      <DonateButton />
    </>
  );
};
