'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { CalendarIcon, MapPinIcon, UserIcon } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** Draws the QR as one SVG path from the module grid, so no generated markup is injected. */
function QrCode({ value, label }: { value: string; label: string }) {
  const { size, d } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let path = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { size: n + 4, d: path };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="size-56" shapeRendering="crispEdges" data-testid="ticket-qr">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

/**
 * E09: a solid surface at full contrast so the code scans in sunlight (FD-05). The QR always renders
 * black on white, whatever the theme. Layout from the prototype (FD-16): the details, a tear line, then
 * the code, shown exactly as issued so it can be read out or typed at check-in.
 */
export default function TicketPage() {
  const { bookingId } = useParams<{ bookingId: string }>();
  const { m, locale } = useI18n();
  const fmt = useFormat();
  const params = { path: { bookingId } };
  const ticket = useQuery({
    queryKey: apiKey('/v1/bookings/{bookingId}/ticket', params),
    queryFn: () => unwrap(api().GET('/v1/bookings/{bookingId}/ticket', { params })),
  });
  return (
    <Page>
      <PageHeader title={m.ticket.title} backHref={`/${locale}/bookings/${bookingId}`} />
      <QueryView query={ticket}>
        {(t) => (
          <div className="mx-auto w-full max-w-sm overflow-hidden rounded-[var(--hb-radius-xl)] border border-border bg-surface">
            <div className="flex flex-col gap-4 p-6 pb-3">
              <StatusBadge domain="booking" status="approved" />
              <div className="flex flex-col gap-0.5">
                <p className="font-heading text-2xl font-bold leading-tight">
                  <bdi>{t.activity.title}</bdi>
                </p>
                <p className="text-muted-foreground">
                  <bdi>{t.club.name}</bdi>
                </p>
              </div>
              <ul className="flex flex-col gap-2.5">
                <li className="flex items-center gap-3">
                  <CalendarIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="font-semibold">{fmt.sessionRange(t.session.startsAt, t.session.endsAt, t.session.timezone)}</span>
                </li>
                {t.session.location ? (
                  <li className="flex items-center gap-3">
                    <MapPinIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                    <bdi>{[t.session.location.name, t.session.location.city].join(', ')}</bdi>
                  </li>
                ) : null}
                <li className="flex items-center gap-3">
                  <UserIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <span>
                    <span className="sr-only">{m.ticket.holder}: </span>
                    <bdi>{t.holderName}</bdi>
                  </span>
                </li>
              </ul>
            </div>
            {/* The tear line: a dashed rule between two notches. */}
            <div className="relative h-6" aria-hidden>
              <span className="absolute top-0 -start-3 size-6 rounded-full border border-border bg-background" />
              <span className="absolute inset-x-6 top-1/2 border-t-2 border-dashed border-line-strong" />
              <span className="absolute top-0 -end-3 size-6 rounded-full border border-border bg-background" />
            </div>
            <div className="flex flex-col items-center gap-3 p-6 pt-3 text-center">
              <div className="rounded-[var(--hb-radius-l)] border border-border bg-white p-3">
                <QrCode value={t.ticketCode} label={m.ticket.code} />
              </div>
              <span className="sr-only">{m.ticket.code}</span>
              <span className="font-mono text-3xl font-semibold tracking-[0.2em]" dir="ltr" data-testid="ticket-code">
                {t.ticketCode}
              </span>
              <p className="text-sm text-muted-foreground">{m.ticket.show}</p>
            </div>
          </div>
        )}
      </QueryView>
    </Page>
  );
}
