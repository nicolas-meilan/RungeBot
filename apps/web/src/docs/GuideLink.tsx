import { BookOpen, ChefHat, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import type { DocsPageId } from './model';
import { trackPanelEvent } from '../telemetry/telemetryClient';

/** "Guide": the documentation's page (and section) about what this screen does, in a new tab. */
export const GuideLink = ({ page, section }: { page: DocsPageId; section?: string }) => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="secondary">
      <a href={`/docs/${page}${section ? `#${section}` : ''}`} target="_blank" rel="noreferrer">
        <BookOpen aria-hidden />{t('docs.guide')}<ExternalLink className="size-3!" aria-hidden />
      </a>
    </Button>
  );
};

/** Opens recipes at the group most relevant to the current section. */
export const RecipeLink = ({ group }: { group: 'basics' | 'events' | 'lists' | 'overlay' }) => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="secondary">
      <a href={`/docs/recipes#${group}`} target="_blank" rel="noreferrer" onClick={() => trackPanelEvent('recipe_opened', { group, entry_point: 'context_link' })}>
        <ChefHat aria-hidden />{t('editorGuide.recipes')}<ExternalLink className="size-3!" aria-hidden />
      </a>
    </Button>
  );
};
