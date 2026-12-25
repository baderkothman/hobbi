'use client';

import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Row, useUrlFilters } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = ['action', 'targetType', 'targetId', 'actorUserId'] as const;
type Key = (typeof FIELDS)[number];

/**
 * AD15: the audit log (BR-ADM-2), newest first, filtered by exact action, target or actor. AD03 and
 * AD05 open it for one record. Ids that are not UUIDs are left out rather than sent and refused.
 */
export default function AdminAuditLogs() {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const filters = useUrlFilters();
  const current = Object.fromEntries(FIELDS.map((k) => [k, filters.get(k) ?? ''])) as Record<Key, string>;
  const query = Object.fromEntries(
    FIELDS.filter((k) => current[k] && ((k !== 'targetId' && k !== 'actorUserId') || UUID.test(current[k]))).map((k) => [k, current[k]]),
  ) as Partial<Record<Key, string>>;
  const logs = useInfiniteQuery({
    queryKey: apiKey('/v1/admin/audit-logs', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/admin/audit-logs', { params: { query: { ...query, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const [draft, setDraft] = useState(current);
  const labels: Record<Key, string> = { action: m.admin.action, targetType: m.admin.targetType, targetId: m.admin.targetId, actorUserId: m.admin.actorId };
  const list = flattenPages(logs.data?.pages);
  return (
    <Page wide>
      <PageHeader title={m.admin.auditTitle} lead={m.admin.auditLead} />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          filters.set(Object.fromEntries(FIELDS.map((k) => [k, draft[k].trim() || undefined])));
        }}
      >
        {FIELDS.map((k) => (
          <Field key={k} className="w-60">
            <FieldLabel htmlFor={`audit-${k}`}>{labels[k]}</FieldLabel>
            <Input id={`audit-${k}`} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} dir="ltr" data-testid={`audit-${k}`} />
          </Field>
        ))}
        <Button type="submit" data-testid="audit-apply">
          {m.admin.apply}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setDraft({ action: '', targetType: '', targetId: '', actorUserId: '' });
            filters.set(Object.fromEntries(FIELDS.map((k) => [k, undefined])));
          }}
        >
          {m.admin.reset}
        </Button>
      </form>
      {logs.isPending ? (
        <ListSkeleton />
      ) : logs.isError ? (
        <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.admin.auditEmpty} />
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((e) => (
            <Row key={e.id} testId="audit-entry">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-semibold" data-testid="audit-action">
                    {e.action}
                  </code>
                  <span className="text-sm text-muted-foreground">
                    {e.targetType} · <code dir="ltr">{e.targetId}</code>
                  </span>
                  <span className="ms-auto text-sm text-muted-foreground">{fmt.date(e.createdAt)}</span>
                </div>
                <span className="text-sm text-muted-foreground">
                  {e.actor.userId ? (
                    <>
                      {f(m.admin.actor, { role: e.actor.role })} · <code dir="ltr">{e.actor.userId}</code>
                    </>
                  ) : (
                    m.admin.system
                  )}
                  {e.requestId ? ` · ${f(m.admin.request, { id: e.requestId })}` : ''}
                </span>
                {e.metadata && Object.keys(e.metadata).length > 0 ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">{m.admin.details}</summary>
                    <pre className="mt-2 overflow-x-auto rounded-[var(--hb-radius-m)] bg-muted p-3 text-xs" dir="ltr" data-testid="audit-metadata">
                      {JSON.stringify(e.metadata, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </div>
            </Row>
          ))}
        </ul>
      )}
      <LoadMore query={logs} />
    </Page>
  );
}
