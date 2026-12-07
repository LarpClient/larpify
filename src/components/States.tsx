import { AlertTriangle, RotateCw } from 'lucide-react';
import { errorKey, useT } from '@/i18n';
import { cn } from '@/lib/utils';

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block h-5 w-5 animate-spin rounded-full border-2 border-[var(--fg-subtle)] border-t-[var(--accent)]', className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-[var(--surface-2)]', className)} />;
}

export function ShelfSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-6 w-48" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="w-40 shrink-0 space-y-2">
            <Skeleton className="aspect-square w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-2 py-1.5">
          <Skeleton className="h-10 w-10" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

function errorDetail(err: unknown): string | null {
  const parts: string[] = [];
  let cur: unknown = err;
  for (let i = 0; cur && i < 4; i++) {
    const e = cur as { message?: string; cause?: unknown };
    if (e.message) parts.push(e.message);
    cur = e.cause;
  }
  return parts.length ? parts.join(' ← ') : null;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <AlertTriangle className="h-10 w-10 text-[var(--fg-subtle)]" />
      <p className="max-w-md text-[var(--fg-muted)]">{t(errorKey(error))}</p>
      {errorDetail(error) && (
        <details className="max-w-lg text-xs text-[var(--fg-subtle)]">
          <summary className="cursor-pointer">Szczegóły / details</summary>
          <code className="mt-1 block break-all text-left">{errorDetail(error)}</code>
        </details>
      )}
      {onRetry && (
        <button onClick={onRetry} className="chip inline-flex items-center gap-2">
          <RotateCw className="h-4 w-4" /> {t('common.retry')}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon, text, action }: { icon: React.ComponentType<{ className?: string }>; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
      <div className="rounded-full bg-[var(--surface-2)] p-5">
        <Icon className="h-8 w-8 text-[var(--fg-subtle)]" />
      </div>
      <p className="max-w-sm text-[var(--fg-muted)]">{text}</p>
      {action}
    </div>
  );
}
