import { useSearch } from '@tanstack/react-router';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { Input } from '../ui/form';

const useSearchParam = (): string => {
  const search: Record<string, unknown> = useSearch({ strict: false });
  return typeof search.search === 'string' ? search.search : '';
};

/** Keeps the list search input synced with the route's `?search=` parameter when navigating back to the list. */
export const useSearchFilter = () => {
  const urlSearch = useSearchParam();
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  const [search, setSearch] = useState(urlSearch);
  if (urlSearch !== prevUrlSearch) {
    setPrevUrlSearch(urlSearch);
    setSearch(urlSearch);
  }
  return [search, setSearch] as const;
};

/** Shared search input with a large-hitbox clear button instead of the tiny native browser X. */
export const SearchField = ({ id, label, placeholder, value, onChange, className }: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) => {
  const { t } = useTranslation();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label className="text-[13px] font-medium text-fg-soft" htmlFor={id}>{label}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted" aria-hidden />
        <Input
          id={id}
          className={cn(
            'pl-9 [&::-webkit-search-cancel-button]:appearance-none',
            value && 'pr-11',
          )}
          type="search"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {value && (
          <button
            type="button"
            aria-label={t('common.clearSearch')}
            title={t('common.clearSearch')}
            onClick={() => onChange('')}
            className="absolute inset-y-1 right-1 flex w-9 cursor-pointer items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-raised hover:text-fg [&_svg]:size-4"
          >
            <X aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
};

/** Search input paired with a "Clear filters" button when active. */
export const SearchBar = ({ id, label, placeholder, value, onChange }: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <SearchField
        id={id}
        className="min-w-56 flex-1 sm:max-w-md"
        label={label}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
      />
      {value && (
        <Button variant="ghost" onClick={() => onChange('')}>
          <X aria-hidden />
          {t('common.clearFilters')}
        </Button>
      )}
    </div>
  );
};
