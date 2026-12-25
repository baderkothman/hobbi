'use client';

import { SearchIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ALL = 'all';

/**
 * Admin list filters live in the URL (shareable, and kept on back), as in AD11. `set` merges a
 * patch; an empty value or `all` removes the key.
 */
export function useUrlFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const get = (key: string) => search.get(key) ?? undefined;
  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === ALL) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };
  return { get, set };
}

/** Picks a value from an allowed list, or `undefined`. */
export function oneOf<T extends string>(values: readonly T[], value: string | undefined): T | undefined {
  return values.find((v) => v === value);
}

/** Free-text search that writes to the URL once typing pauses. */
export function SearchBox({ value, onChange, placeholder, label, testId }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; testId?: string }) {
  const [text, setText] = useState(value);
  // Follow the URL when it changes elsewhere (back, reset), adjusting state during render.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => latest.current(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text, value]);
  return (
    <div className="relative min-w-56 flex-1">
      <SearchIcon className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={label} className="min-h-10 ps-9" data-testid={testId} />
    </div>
  );
}

/** A select whose first option means "no filter". */
export function FilterSelect<T extends string>({
  value,
  options,
  allLabel,
  label,
  onChange,
  testId,
}: {
  value: T | undefined;
  options: { value: T; label: string }[];
  allLabel: string;
  label: string;
  onChange: (v: string) => void;
  testId?: string;
}) {
  return (
    <Select value={value ?? ALL} onValueChange={onChange}>
      <SelectTrigger className="min-h-10 w-52" aria-label={label} data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Filters({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

/** One number with its label; a link when it opens a queue or list. */
export function Stat({ label, value, href, testId }: { label: string; value: string; href?: string; testId?: string }) {
  const body = (
    <>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
    </>
  );
  const cls = 'flex flex-col gap-1 rounded-[var(--hb-radius-l)] border border-border bg-card p-4';
  return href ? (
    <Link href={href} className={`${cls} hover:bg-muted/50`} data-testid={testId}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-testid={testId}>
      {body}
    </div>
  );
}

/** A label/value pair in a detail card; nothing when the value is empty. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === '') return null;
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="break-words" dir="auto">
        {children}
      </dd>
    </div>
  );
}

export function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid={testId}>
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** A row in an admin list that opens the record. */
export function RowLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <li>
      <Link href={href} className="flex flex-wrap items-center gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 hover:bg-muted/50" data-testid={testId}>
        {children}
      </Link>
    </li>
  );
}

export function Row({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid={testId}>
      {children}
    </li>
  );
}
