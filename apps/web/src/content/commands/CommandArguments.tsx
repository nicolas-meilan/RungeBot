import { CornerDownRight } from 'lucide-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../ui/cn';
import { Checkbox, Hint, Input } from '../../ui/form';
import { Select } from '../../ui/Select';
import { aliasLabel, argumentNames, optionalNames, words, type CommandForm } from './commandForm';

const OTHER = 'other';

/** As tall with the select as without it, so nothing under it moves while the response is written. */
const boxClass = 'flex min-h-[62px] flex-wrap items-center gap-x-6 gap-y-2 rounded-lg px-3.5 py-2.5';

/** How a separator looks between two arguments, as people type it. */
const between = (separator: string): string => (separator === ' ' ? ' ' : separator === ',' ? ', ' : ` ${separator} `);

/**
 * How the command is typed, from the arguments its texts name: nothing to declare. Without any, it says how to ask for one. The separator shows with two or
 * more; which ones are optional, only where it changes something (a request fails without the ones it uses).
 */
export const CommandArguments = ({ form, onChange }: {
  form: CommandForm;
  onChange: (key: 'argumentSeparator' | 'optionalArguments', value: string) => void;
}) => {
  const { t } = useTranslation();
  const names = argumentNames(form);
  const alias = (words(form.aliases)[0] ?? t('commandEditor.arguments.anyCommand')).replace(/^!/, '');
  if (names.length === 0) {
    return (
      <p className={cn(boxClass, 'm-0 bg-bg/40 text-[13px] text-fg-muted')}>
        <span className="flex min-w-0 items-center gap-2"><CornerDownRight className="size-4 shrink-0" aria-hidden />{t('commandEditor.arguments.none', { typed: `${aliasLabel(alias)} ${t('commandEditor.arguments.example', { separator: between(form.argumentSeparator) })}` })}</span>
      </p>
    );
  }
  const optional = optionalNames(form);
  const typed = [...names.filter((name) => !optional.includes(name)), ...optional];
  // The engine does not take an optional argument in the URL.
  const canBeOptional = names.filter((name) => optional.includes(name) || (form.hasRequest && !form.url.includes(`{${name}}`)));
  const { argumentSeparator } = form;
  const separators = [
    { value: '/', label: t('commandEditor.arguments.slash') },
    { value: ',', label: t('commandEditor.arguments.comma') },
    { value: '|', label: t('commandEditor.arguments.bar') },
    { value: ' ', label: t('commandEditor.arguments.space') },
  ];
  const isOther = separators.every(({ value }) => value !== argumentSeparator);

  return (
    <div role="group" aria-label={t('commandEditor.arguments.label')} className={cn(boxClass, 'bg-accent-soft/60')}>
      <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-fg-soft">
        <CornerDownRight className="size-4 shrink-0 text-accent" aria-hidden />
        {t('commandEditor.arguments.typedAs')}
        <code className="min-w-0 font-mono text-[13px] [overflow-wrap:anywhere] whitespace-pre-wrap text-fg">
          {aliasLabel(alias)}{' '}
          {typed.map((name, index) => {
            const isOptional = optional.includes(name);
            return (
              <Fragment key={name}>
                {isOptional && index > 0 && ' '}
                {isOptional && '['}
                {index > 0 && <span className="text-fg-muted">{isOptional ? between(argumentSeparator).trimStart() : between(argumentSeparator)}</span>}
                <span className="text-accent">{name}</span>
                {isOptional && ']'}
              </Fragment>
            );
          })}
        </code>
      </p>
      {names.length > 1 && argumentSeparator === ' ' && <Hint>{t('commandEditor.arguments.spaceHint')}</Hint>}
      <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
        {canBeOptional.map((name) => (
          <Checkbox
            key={name}
            small
            checked={optional.includes(name)}
            onChange={(event) => onChange('optionalArguments', (event.target.checked ? [...optional, name] : optional.filter((each) => each !== name)).join(' '))}
          >
            {t('commandEditor.arguments.optional', { name })}
          </Checkbox>
        ))}
        {names.length > 1 && (
          <div className="flex items-center gap-2 text-[13px] text-fg-soft">
            <span aria-hidden>{t('commandEditor.arguments.separatedBy')}</span>
            <Select
              className="h-8 w-40 px-2.5"
              aria-label={t('commandEditor.arguments.separator')}
              value={isOther ? OTHER : argumentSeparator}
              onValueChange={(value) => onChange('argumentSeparator', value === OTHER ? '' : value)}
              options={[...separators, { value: OTHER, label: t('commandEditor.arguments.other') }]}
            />
            {isOther && (
              <Input
                className="h-8 w-11 px-0 text-center font-mono"
                aria-label={t('commandEditor.arguments.otherSeparator')}
                title={t('commandEditor.arguments.otherHint')}
                maxLength={1}
                required
                value={argumentSeparator}
                onChange={(event) => onChange('argumentSeparator', event.target.value)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
