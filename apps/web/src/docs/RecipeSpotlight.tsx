import { ArrowUpRight, ChefHat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RECIPES } from './recipes';
import type { Recipe } from './model';
import { trackPanelEvent } from '../telemetry/telemetryClient';

type RecipeGroup = Extract<Recipe['group'], 'basics' | 'events' | 'lists' | 'overlay'>;
type RecipeTopic = 'commands' | 'events' | 'lists' | 'overlay' | 'timers';

/** A short, in-context selection from the tested recipe guide. */
export const RecipeSpotlight = ({ group, topic, compact = false }: { group: RecipeGroup; topic: RecipeTopic; compact?: boolean }) => {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith('es') ? 'es' : 'en';
  const recipes = RECIPES.filter((recipe) => recipe.group === group && recipe.topics.includes(topic)).slice(0, 2);
  if (!recipes.length) return null;

  return (
    <section aria-labelledby={`recipes-${topic}-title`} className={`${compact ? 'mb-0' : 'mb-5'} rounded-2xl border border-accent/25 bg-accent-soft/10 p-4 sm:p-5`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent"><ChefHat className="size-4" aria-hidden /></span>
          <div>
            <h2 id={`recipes-${topic}-title`} className="m-0 text-sm font-semibold text-fg">{t('recipesSpotlight.title')}</h2>
            <p className="m-0 text-xs text-fg-muted">{t('recipesSpotlight.description')}</p>
          </div>
        </div>
        <a href={`/docs/recipes#${group}`} target="_blank" rel="noreferrer" onClick={() => trackPanelEvent('recipe_opened', { group, entry_point: topic })} className="text-xs font-medium text-accent no-underline hover:underline">{t('recipesSpotlight.all')}<ArrowUpRight className="ml-1 inline size-3" aria-hidden /></a>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {recipes.map((recipe) => {
          const content = recipe.content[language];
          const minutes = Math.max(2, content.steps.length * 2);
          return (
            <article key={recipe.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface/80 p-3.5">
              <div className="min-w-0">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <h3 className="m-0 truncate text-sm font-semibold text-fg">{content.title}</h3>
                  <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-[11px] text-fg-muted">{t('recipesSpotlight.minutes', { count: minutes })}</span>
                </div>
                <p className="m-0 line-clamp-2 text-xs leading-relaxed text-fg-muted">{content.summary}</p>
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                <a href={`/docs/recipes/${recipe.id}#recipe-chat`} target="_blank" rel="noreferrer" onClick={() => trackPanelEvent('recipe_opened', { recipe: recipe.id, entry_point: topic })} className="rounded-lg border border-line-strong bg-raised px-3 py-1.5 text-xs font-semibold text-fg no-underline hover:bg-active">{t('recipesSpotlight.preview')}</a>
                <a href={`/docs/recipes/${recipe.id}#recipe-steps`} target="_blank" rel="noreferrer" onClick={() => trackPanelEvent('recipe_used', { recipe: recipe.id, entry_point: topic })} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent no-underline hover:bg-accent-strong">{t('recipesSpotlight.use')}</a>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
