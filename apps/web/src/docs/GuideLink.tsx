import { BookOpen, ChefHat, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import type { DocsPageId } from './model';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import { DocsLink } from './DocsLink';

/** "Guide": the documentation's page (and section) about what this screen does, in a new tab. */
export const GuideLink = ({ page, section }: { page: DocsPageId; section?: string }) => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="secondary">
      <DocsLink href={`/docs/${page}${section ? `#${section}` : ''}`}>
        <BookOpen aria-hidden />{t('docs.guide')}<ExternalLink className="size-3!" aria-hidden />
      </DocsLink>
    </Button>
  );
};

/** Opens recipes at the group most relevant to the current section. */
export const RecipeLink = ({ group, recipeId, label }: {
  group: 'basics' | 'events' | 'lists' | 'overlay';
  recipeId?: string;
  label?: string;
}) => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="secondary">
      <DocsLink href={recipeId ? `/docs/recipes/${recipeId}` : `/docs/recipes#${group}`} onClick={() => trackPanelEvent('recipe_opened', { ...(recipeId ? { recipe: recipeId } : { group }), entry_point: 'context_link' })}>
        <ChefHat aria-hidden />{label ?? t('editorGuide.recipes')}<ExternalLink className="size-3!" aria-hidden />
      </DocsLink>
    </Button>
  );
};
