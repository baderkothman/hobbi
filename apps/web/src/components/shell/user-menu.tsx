'use client';

import { LogOutIcon, SettingsIcon, ShieldCheckIcon } from 'lucide-react';
import Link from 'next/link';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Me } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { useSignOut } from '@/lib/session';

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

export function UserMenu({ me }: { me: Me }) {
  const { m, locale, catalog } = useI18n();
  const signOut = useSignOut();
  const avatarUrl = me.avatar?.status === 'approved' ? me.avatar.url : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full">
          {/* The name is the visible word for screen readers; the initials are decoration (WCAG 2.5.3). */}
          <span className="sr-only">{m.common.account}</span>
          <Avatar className="size-9" aria-hidden>
            {avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null}
            <AvatarFallback className="bg-teal-100 text-accent-strong text-sm font-semibold">{initials(me.displayName)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="surface surface-raised min-w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <bdi className="font-semibold">{me.displayName}</bdi>
          <span className="text-xs font-normal text-muted-foreground">{catalog.accountType[me.accountType]}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href={`/${locale}/settings`}>
              <SettingsIcon aria-hidden />
              {m.common.settings}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/${locale}/settings/security`}>
              <ShieldCheckIcon aria-hidden />
              {m.common.security}
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => signOut.mutate()} disabled={signOut.isPending}>
            <LogOutIcon aria-hidden className="rtl:-scale-x-100" />
            {m.common.signOut}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
