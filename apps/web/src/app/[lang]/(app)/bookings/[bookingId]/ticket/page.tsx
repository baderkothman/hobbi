'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Page, PageHeader, QueryView, useFormat } from '@/components/kit';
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
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="size-64 rounded-[var(--hb-radius-m)]" shapeRendering="crispEdges" data-testid="ticket-qr">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

/**
 * E09: opaque material and full contrast so the code scans in sunlight (FD-05). The QR always renders
 * black on white, whatever the theme.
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
          <div data-material="opaque" className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 rounded-[var(--hb-radius-xl)] border border-border bg-background p-6 text-center">
            <p className="text-xl font-semibold">
              <bdi>{t.activity.title}</bdi>
            </p>
            <p className="text-sm">
              <bdi>{t.club.name}</bdi>
            </p>
            <p className="font-semibold">{fmt.sessionTime(t.session.startsAt, t.session.timezone)}</p>
            <QrCode value={t.ticketCode} label={m.ticket.code} />
            <div className="flex flex-col gap-1">
              <span className="text-sm">{m.ticket.code}</span>
              <span className="font-mono text-2xl font-bold tracking-widest" dir="ltr" data-testid="ticket-code">
                {t.ticketCode}
              </span>
            </div>
            <p className="text-sm">
              {m.ticket.holder}: <bdi>{t.holderName}</bdi>
            </p>
            <p className="text-sm">{m.ticket.show}</p>
          </div>
        )}
      </QueryView>
    </Page>
  );
}
