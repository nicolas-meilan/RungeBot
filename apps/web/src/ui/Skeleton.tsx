import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from './Card';
import { cn } from './cn';

/** A gray block that pulses where content is about to show up. */
export const Skeleton = ({ className }: { className?: string }) => (
  <span className={cn('block animate-pulse rounded-md bg-active', className)} aria-hidden />
);

/** Says "Loading" to screen readers only: the shapes inside are hidden from them. */
const LoadingStatus = ({ className, children }: { className?: string; children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <div role="status" className={className}>
      <span className="sr-only">{t('common.loading')}</span>
      {children}
    </div>
  );
};

const SkeletonRows = ({ rows }: { rows: number }) => (
  <div className="flex flex-col gap-3">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex items-center gap-4 rounded-xl border border-line bg-bg/40 p-3.5">
        <Skeleton className="h-5 w-24 shrink-0" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 w-20 shrink-0 max-sm:hidden" />
        <Skeleton className="size-7 shrink-0" />
      </div>
    ))}
  </div>
);

/** The rows of a table or list that is loading. */
export const TableSkeleton = ({ rows = 4 }: { rows?: number }) => (
  <LoadingStatus><SkeletonRows rows={rows} /></LoadingStatus>
);

/** The fields of a form that is loading. */
export const FormSkeleton = ({ fields = 3 }: { fields?: number }) => (
  <LoadingStatus className="flex flex-col gap-5">
    {Array.from({ length: fields }, (_, index) => (
      <div key={index} className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-10 w-full" />
      </div>
    ))}
    <Skeleton className="h-10 w-32" />
  </LoadingStatus>
);

/** A page whose code is still loading: its header and a card, while the menu stays. */
export const PageSkeleton = () => (
  <LoadingStatus>
    <div className="mb-6 flex flex-col gap-3">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-full max-w-md" />
    </div>
    <Card><SkeletonRows rows={4} /></Card>
  </LoadingStatus>
);
