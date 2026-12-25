import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVENTSUB_EVENT_KEYS } from '@runge-bot/contracts/channels';
import { getAdminCommands, getInfoCommands, LIST_FUNCTION_NAMES } from '@runge-bot/core/configuration/builtinCommands';
import { BUILTIN_REQUEST_VARIABLES, RUNTIME_VARIABLES } from '@runge-bot/core/configuration/chatCommandVariables';
import { POWER_UP_CLAIM_EVENT_KEY, TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '@runge-bot/core/configuration/chatEvents';
import { renderChatCommandTemplate } from '@runge-bot/core/services/chatCommandExecutor';
import { DOCS_PAGE_IDS, RECIPE_GROUPS, type Block, type DocsLanguage, type DocsPageId } from '../../apps/web/src/docs/model';
import { DOCS_PAGES } from '../../apps/web/src/docs/pages';
import { RECIPES } from '../../apps/web/src/docs/recipes';
import { templateContext } from '../../apps/overlay/src/template';
import {
  ADMIN_BUILTINS, EVENTS, FUNCTIONS, groupEntries, INFO_BUILTINS, OVERLAY_VARIABLES, overlayVariablesFor, REQUEST_VARIABLES, VARIABLES,
} from '../../apps/web/src/docs/reference';

// The documentation keeps up with the bot: whatever the core adds must be documented.

const LANGUAGES: DocsLanguage[] = ['es', 'en'];

/** The template functions the engine knows (chatCommandExecutor's function pattern). */
const ENGINE_FUNCTIONS = ['math', 'random', 'randomunique', 'uppercase', 'lowercase', 'count', 'if', 'join', 'separator', 'split', 'truncate', 'sortlist', 'username', 'compareDate', 'command', 'withevent', 'silent', 'delay', ...LIST_FUNCTION_NAMES];

const headings = (language: DocsLanguage, page: DocsPageId) => DOCS_PAGES[language][page].blocks
  .filter((block): block is Extract<Block, { type: 'heading' }> => block.type === 'heading');

const headingIds = (language: DocsLanguage, page: DocsPageId): string[] => headings(language, page).map(({ id }) => id);

const blockTexts = (block: Block): string[] => {
  switch (block.type) {
  case 'heading': case 'paragraph': case 'note': return [block.text];
  case 'list': return block.items;
  case 'table': return [...block.head, ...block.rows.flat()];
  default: return [];
  }
};

const recipeTexts = (language: DocsLanguage): string[] => RECIPES.flatMap(({ content }) => [content[language].summary, ...content[language].notes]);

describe('documentation reference', () => {
  it('documents every runtime variable', () => {
    for (const variable of Object.keys(RUNTIME_VARIABLES)) {
      expect(VARIABLES.some(({ name }) => name === variable || name.startsWith(`${variable}.`)), variable).toBe(true);
    }
  });

  it('documents every request variable', () => {
    expect(REQUEST_VARIABLES.map(({ name }) => name)).toEqual(expect.arrayContaining(BUILTIN_REQUEST_VARIABLES.map(({ name }) => name)));
    for (const { name, sensitive } of BUILTIN_REQUEST_VARIABLES) {
      expect(Boolean(REQUEST_VARIABLES.find((entry) => entry.name === name)?.secret), name).toBe(sensitive);
    }
  });

  it('documents every template function', () => {
    const documented = FUNCTIONS.map(({ name }) => name);
    // join is documented together with separator.
    expect([...documented, 'join'].sort()).toEqual([...ENGINE_FUNCTIONS].sort());
  });

  it('puts every entry in a group, and names the parts of every function', () => {
    for (const { name, group } of [...VARIABLES, ...REQUEST_VARIABLES, ...FUNCTIONS]) expect(group, name).toBeTruthy();
    for (const { name, usage } of FUNCTIONS) for (const language of LANGUAGES) expect(usage?.[language], name).toMatch(new RegExp(`^\\{${name}=\\(.+\\)\\}$`));
    expect(groupEntries(FUNCTIONS).flatMap(({ entries }) => entries)).toHaveLength(FUNCTIONS.length);
  });

  it('shows what the engine really gives in the examples of functions', async () => {
    const queue = { value: ['Ana', 'Beto', 'Carla'] };
    const LIST = { cola: queue, queue, torneo: { value: ['Ana', 'Beto'], puntos: [3, 7] }, tournament: { value: ['Ana', 'Beto'], points: [3, 7] } };
    const pick = (value: string | Record<DocsLanguage, string>, language: DocsLanguage) => (typeof value === 'string' ? value : value[language]);
    for (const { name, group, example, result } of FUNCTIONS) {
      if (!example || !result || group === 'random') continue;
      for (const language of LANGUAGES) expect(await renderChatCommandTemplate(pick(example, language), { LIST }), `${name} (${language})`).toBe(pick(result, language));
    }
  });

  it('documents every Twitch event with its EventSub type', () => {
    expect(EVENTS.map(({ key }) => key).sort()).toEqual([...EVENTSUB_EVENT_KEYS].sort());
    for (const { key, twitchType } of EVENTS) {
      if (key === POWER_UP_CLAIM_EVENT_KEY) continue;
      expect(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[twitchType], key).toBe(key);
    }
  });

  it('documents every built-in command in its group', () => {
    expect(INFO_BUILTINS.map(({ command }) => command).sort()).toEqual([...getInfoCommands()].sort());
    expect(ADMIN_BUILTINS.map(({ command }) => command).sort()).toEqual([...getAdminCommands()].sort());
  });

  it('documents every variable the overlay fills, and only those', () => {
    const context = templateContext({
      type: 'COMMAND_EXECUTED',
      key: '!clip',
      value: {
        source: 'chat',
        data: {},
        user: { id: '1', username: 'ana', displayName: 'Ana', isBroadcaster: false, isMod: false, isVip: false, isSubscriber: true },
        event: { key: 'onfollow', sourceType: 'eventsub', username: 'ana', message: 'hola' },
        endpointResponse: {},
      },
    }, 'localhost');
    const documented = OVERLAY_VARIABLES.map(({ name }) => name.split('.')[0]!);
    expect([...new Set(documented)].sort()).toEqual(Object.keys(context).sort());
    for (const { name } of OVERLAY_VARIABLES.filter(({ name }) => (name.startsWith('USER.') || name.startsWith('EVENT.')) && !name.includes('<'))) {
      const [root, field] = name.split('.') as [string, string];
      expect(context[root], name).toHaveProperty(field);
    }
  });

  it('writes out the {DATA...} fields of each overlay trigger', () => {
    const names = (entries: { name: string }[]) => entries.map(({ name }) => name).filter((name) => name.startsWith('DATA.') && !name.includes('<'));
    expect(names(overlayVariablesFor({ sourceType: 'eventsub', eventKey: 'onraid' }))).toEqual(EVENTS.find(({ key }) => key === 'onraid')!.fields.map(({ path }) => `DATA.${path}`));
    expect(names(overlayVariablesFor({ sourceType: 'powerup', eventKey: 'my reward' }))).toContain('DATA.reward.title');
    expect(names(overlayVariablesFor({ sourceType: 'command' }, ['texto', 'voz']))).toEqual(['DATA.texto', 'DATA.voz']);
    expect(names(overlayVariablesFor({ sourceType: 'builtin' }))).toEqual(['DATA.input']);
    expect(overlayVariablesFor({ sourceType: 'eventsub', eventKey: 'onfollow' }).map(({ name }) => name)).not.toContain('USER.isMod');
    expect(overlayVariablesFor({ sourceType: 'command' }).map(({ name }) => name)).toContain('DATA.<field>');
    expect(overlayVariablesFor({ sourceType: 'command' }, [], ['data.0.id']).map(({ name }) => name)).toContain('ENDPOINT_RESPONSE.data.0.id');
  });

  it('points every entry to a section of its page, in both languages', () => {
    for (const entry of [...VARIABLES, ...REQUEST_VARIABLES, ...FUNCTIONS, ...OVERLAY_VARIABLES]) {
      for (const language of LANGUAGES) {
        expect(headingIds(language, entry.page), `${entry.name} → ${language}/${entry.page}#${entry.anchor}`).toContain(entry.anchor);
      }
    }
  });
});

describe('documentation pages', () => {
  it('have the same sections in both languages', () => {
    for (const page of DOCS_PAGE_IDS) {
      const outline = (language: DocsLanguage) => headings(language, page).map(({ id, level }) => `${level ?? 2}:${id}`);
      expect(outline('en'), page).toEqual(outline('es'));
      const kinds = (language: DocsLanguage) => DOCS_PAGES[language][page].blocks.map(({ type }) => type);
      expect(kinds('en'), page).toEqual(kinds('es'));
    }
  });

  it('give every section a unique anchor, and every part (level 3) a section above it', () => {
    for (const language of LANGUAGES) {
      for (const page of DOCS_PAGE_IDS) {
        const ids = headingIds(language, page);
        expect(new Set(ids).size, `${language}/${page}`).toBe(ids.length);
        expect(headings(language, page)[0]?.level ?? 2, `${language}/${page}`).toBe(2);
      }
    }
  });

  it('only link to pages, sections, and recipes that exist', () => {
    const recipeIds = new Set(RECIPES.map(({ id }) => id));
    for (const language of LANGUAGES) {
      for (const page of DOCS_PAGE_IDS) {
        const texts = DOCS_PAGES[language][page].blocks.flatMap(blockTexts).join('\n');
        for (const [, anchor] of texts.matchAll(/\]\(#([a-z0-9-]+)\)/g)) expect(headingIds(language, page), `${language}/${page}#${anchor}`).toContain(anchor);
      }
      const texts = [...Object.values(DOCS_PAGES[language]).flatMap(({ blocks }) => blocks.flatMap(blockTexts)), ...recipeTexts(language)];
      for (const [, path, anchor] of texts.join('\n').matchAll(/\]\(\/docs\/([a-z0-9/-]+)(?:#([a-z0-9-]+))?\)/g)) {
        const [page, recipe] = path.split('/');
        expect(DOCS_PAGE_IDS, `${language}: /docs/${path}`).toContain(page);
        if (recipe) expect(page === 'recipes' && recipeIds.has(recipe), `${language}: /docs/${path}`).toBe(true);
        if (anchor) expect(headingIds(language, page as DocsPageId), `${language}: /docs/${path}#${anchor}`).toContain(anchor);
      }
    }
  });

  it('show images that exist, with a text for who cannot see them', () => {
    for (const language of LANGUAGES) {
      for (const block of Object.values(DOCS_PAGES[language]).flatMap(({ blocks }) => blocks)) {
        if (block.type !== 'image') continue;
        expect(existsSync(path.resolve(process.cwd(), 'apps/web/public/docs', block.src)), block.src).toBe(true);
        expect(block.alt, block.src).not.toBe('');
      }
    }
  });

  it('keep the headings of the tables plain, because they are shown as they are written', () => {
    for (const language of LANGUAGES) {
      const heads = Object.values(DOCS_PAGES[language]).flatMap(({ blocks }) => blocks.flatMap((block) => block.type === 'table' ? block.head : []));
      expect(heads.filter((head) => /[`*]|\]\(/.test(head)), language).toEqual([]);
    }
  });

  it('give every recipe a unique id and existing topics', () => {
    expect(new Set(RECIPES.map(({ id }) => id)).size).toBe(RECIPES.length);
    for (const group of RECIPE_GROUPS) {
      expect(RECIPES.some((recipe) => recipe.group === group), group).toBe(true);
      expect(DOCS_PAGES.en.recipes.blocks, group).toContainEqual({ type: 'recipes', group });
      expect(headingIds('en', 'recipes'), group).toContain(group);
    }
    for (const { id, topics } of RECIPES) {
      for (const topic of topics) expect(DOCS_PAGE_IDS, id).toContain(topic);
    }
  });
});
