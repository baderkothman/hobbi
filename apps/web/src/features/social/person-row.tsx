'use client';

import type { components } from '@hobbi/api-client';
import Link from 'next/link';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useI18n } from '@/lib/i18n-context';

type Person = components['schemas']['PersonSummary'];

/** Any avatar shape with a URL (people summaries, `/v1/me`); the initial when there is none. */
export function PersonAvatar({ person, className = 'size-10' }: { person: { displayName: string; avatar?: { url?: string | null } | null }; className?: string }) {
  return (
    <Avatar className={className}>
      {person.avatar?.url ? <AvatarImage src={person.avatar.url} alt="" /> : null}
      <AvatarFallback>{person.displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

/** A person in a list (search, connections), opening E16. */
export function PersonRow({ person, testId }: { person: Person; testId?: string }) {
  const { locale } = useI18n();
  return (
    <li>
      <Link href={`/${locale}/people/${person.id}`} className="flex items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-3 hover:bg-muted/50" data-testid={testId}>
        <PersonAvatar person={person} />
        <span className="flex min-w-0 flex-col">
          <bdi className="truncate font-medium">{person.displayName}</bdi>
          {person.username ? <bdi className="truncate text-sm text-muted-foreground">@{person.username}</bdi> : null}
        </span>
      </Link>
    </li>
  );
}
