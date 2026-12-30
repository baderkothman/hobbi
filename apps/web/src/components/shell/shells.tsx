'use client';

import { unwrap, apiKey, type components } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { MenuIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from 'cn';
import { LogoMark, Wordmark } from '@/components/brand/logo';
import { OfflineBanner, PageSkeleton } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { buttonVariants } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { api, type Me } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { adminNav, clubNav, explorerNav, visibleItems, type NavGroup, type NavItem } from './nav-config';
import { NotificationsBell } from './notifications-bell';
import { UserMenu } from './user-menu';
import { ArchArt } from '@/components/states';

type Club = components['schemas']['ClubView'];

function SkipLink() {
  const { m } = useI18n();
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[var(--hb-z-toast)] focus:rounded-full focus:bg-surface focus:px-4 focus:py-2 focus:shadow-hb-2"
    >
      {m.common.skipToContent}
    </a>
  );
}

function useHref() {
  const { locale } = useI18n();
  return (path: string, clubId?: string) => `/${locale}${clubId ? path.replace('{clubId}', clubId) : path}`;
}

/** `side`: sidebar row; `top`: top-bar link with an underline when active; `bottom`: phone tab. */
function NavLink({ item, clubId, variant = 'side' }: { item: NavItem; clubId?: string; variant?: 'side' | 'top' | 'bottom' }) {
  const { m } = useI18n();
  const pathname = usePathname();
  const href = useHref()(item.path, clubId);
  const active = pathname === href || (!item.exact && pathname.startsWith(`${href}/`));
  const Icon = item.icon;
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        variant === 'side' && [
          'flex min-h-10 items-center gap-3 rounded-[var(--hb-radius-m)] px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted',
          active && 'bg-teal-soft font-semibold text-accent-strong',
        ],
        variant === 'top' && [
          'relative flex h-16 items-center px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
          active && 'font-semibold text-accent-text after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary',
        ],
        variant === 'bottom' && [
          'flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 text-xs font-medium text-muted-foreground',
          active && 'font-semibold text-accent-text',
        ],
      )}
    >
      {/* Icons only on the phone tab bar; sidebar and top-bar rows are text (FD-16). */}
      {variant === 'bottom' ? <Icon className="size-5 shrink-0" aria-hidden /> : null}
      <span>{m.nav[item.label]}</span>
    </Link>
  );
}

/** Explorer: a solid top bar with a hairline (Stitch W02); a solid bottom tab bar below md (UX law 3). */
export function ExplorerShell({ me, children }: { me: Me; children: ReactNode }) {
  const { m } = useI18n();
  const items = visibleItems(explorerNav);
  return (
    // --hb-bottom-bar: the bottom tab bar's height plus its gap, so a page's own fixed bar sits above it.
    <div className={cn('flex min-h-dvh flex-col', items.length > 0 && '[--hb-bottom-bar:4rem] md:[--hb-bottom-bar:0px]')}>
      <SkipLink />
      <OfflineBanner />
      <header className="sticky top-0 z-[var(--hb-z-nav)] border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-6 px-4 md:px-6">
          <Link href={useHref()('/home')} aria-label={m.common.appName} className="text-foreground">
            <Wordmark />
          </Link>
          {items.length > 0 ? (
            <nav aria-label={m.nav.main} className="hidden items-center md:flex">
              {items.map((item) => (
                <NavLink key={item.screen} item={item} variant="top" />
              ))}
            </nav>
          ) : null}
          <div className="ms-auto flex items-center gap-1">
            <NotificationsBell />
            <UserMenu me={me} />
          </div>
        </div>
      </header>
      <main id="main" className="flex-1 pb-20 md:pb-8">
        {children}
      </main>
      {items.length > 0 ? (
        <nav
          aria-label={m.nav.main}
          className="fixed inset-x-0 bottom-0 z-[var(--hb-z-nav)] flex h-[calc(4rem+env(safe-area-inset-bottom))] items-start justify-around border-t border-border bg-surface px-2 pt-2 pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {items.map((item) => (
            <NavLink key={item.screen} item={item} variant="bottom" />
          ))}
        </nav>
      ) : null}
    </div>
  );
}

function SideNav({ groups, clubId, viewer, header }: { groups: NavGroup[]; clubId?: string; viewer?: Club['viewer']; header: ReactNode }) {
  const { m } = useI18n();
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      {header}
      <nav aria-label={m.nav.main} className="flex flex-col gap-4">
        {groups.map((group) => {
          const items = visibleItems(group.items, viewer);
          if (items.length === 0) return null;
          return (
            <div key={group.label} className="flex flex-col gap-0.5">
              <h2 className="px-3 pb-1 text-xs font-semibold text-foreground/80">{m.nav[group.label]}</h2>
              {items.map((item) => (
                <NavLink key={item.screen} item={item} clubId={clubId} />
              ))}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

/** Club and Admin: solid sidebar from lg; a top bar with a menu sheet below lg. */
function SidebarLayout({ title, me, nav, children }: { title: ReactNode; me: Me; nav: ReactNode; children: ReactNode }) {
  const { m, dir } = useI18n();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Close the mobile menu after navigating.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- route change is an external event
  useEffect(() => setOpen(false), [pathname]);
  return (
    <div className="flex min-h-dvh">
      <SkipLink />
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-e border-border bg-surface lg:block">{nav}</aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        <header className="sticky top-0 z-[var(--hb-z-nav)] flex h-16 items-center gap-3 border-b border-border bg-surface px-4 lg:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label={m.common.menu}>
                <MenuIcon aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent side={dir === 'rtl' ? 'right' : 'left'} className="surface surface-raised w-72 p-0">
              <SheetTitle className="sr-only">{m.common.menu}</SheetTitle>
              {nav}
            </SheetContent>
          </Sheet>
          <div className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</div>
          <NotificationsBell />
          <UserMenu me={me} />
        </header>
        <main id="main" className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

export const CLUB_STORAGE = 'hobbi_club';

export function ClubShell({ me, children }: { me: Me; children: ReactNode }) {
  const { m, locale } = useI18n();
  const clubs = useQuery({ queryKey: apiKey('/v1/me/clubs'), queryFn: () => unwrap(api().GET('/v1/me/clubs')) });
  const pathname = usePathname();
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- remembered per device
      setSelectedId(localStorage.getItem(CLUB_STORAGE));
    } catch {
      /* storage unavailable */
    }
  }, []);
  const routeClubId = useParams<{ clubId?: string }>().clubId;
  const list = clubs.data?.data ?? [];
  const club = list.find((c) => c.id === (routeClubId ?? selectedId)) ?? list[0];

  const header = (
    <div className="flex items-center gap-3 rounded-[var(--hb-radius-m)] border border-border bg-surface-2 p-2">
      <LogoMark className="size-9" />
      <div className="min-w-0">
        <bdi className="block truncate text-sm font-semibold">{club?.name ?? m.common.appName}</bdi>
        {list.length > 1 ? (
          <label className="text-xs text-muted-foreground">
            <span className="sr-only">{m.nav.switchClub}</span>
            <select
              className="max-w-full bg-transparent text-xs"
              value={club?.id}
              onChange={(e) => {
                setSelectedId(e.target.value);
                try {
                  localStorage.setItem(CLUB_STORAGE, e.target.value);
                } catch {
                  /* storage unavailable */
                }
                // C02: the club in the URL wins over the remembered one, so switching opens the other club.
                router.push(`/${locale}/club/${e.target.value}`);
              }}
              data-testid="club-switcher"
            >
              {list.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
    </div>
  );

  return (
    <SidebarLayout me={me} title={club ? <bdi>{club.name}</bdi> : m.common.appName} nav={<SideNav groups={clubNav} clubId={club?.id} viewer={club?.viewer} header={header} />}>
      {clubs.isPending ? (
        <PageSkeleton />
      ) : list.length === 0 && !clubs.isError && !pathname.endsWith('/club/new') ? (
        <div className="flex flex-col gap-6">
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <ArchArt />
              </EmptyMedia>
              <EmptyTitle>{m.states.noClubTitle}</EmptyTitle>
              <EmptyDescription>{m.states.noClubBody}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Link href={`/${locale}/club/new`} className={buttonVariants()} data-testid="register-club-link">
                {m.clubNew.submit}
              </Link>
            </EmptyContent>
          </Empty>
          {children}
        </div>
      ) : (
        children
      )}
    </SidebarLayout>
  );
}

export function AdminShell({ me, children }: { me: Me; children: ReactNode }) {
  const { m } = useI18n();
  const header = (
    <div className="flex items-center gap-3 p-2">
      <LogoMark className="size-9" />
      <span className="text-sm font-semibold">{m.nav.adminConsole}</span>
    </div>
  );
  return (
    <SidebarLayout me={me} title={m.nav.adminConsole} nav={<SideNav groups={adminNav} header={header} />}>
      {children}
    </SidebarLayout>
  );
}
