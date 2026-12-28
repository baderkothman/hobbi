import type { components } from '@hobbi/api-client';
import {
  BarChart3Icon,
  BellRingIcon,
  CalendarDaysIcon,
  ClipboardListIcon,
  ClockIcon,
  CompassIcon,
  DownloadIcon,
  FileTextIcon,
  FlagIcon,
  ImageIcon,
  InboxIcon,
  LayoutGridIcon,
  ListChecksIcon,
  MapPinIcon,
  MegaphoneIcon,
  MessageCircleIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldCheckIcon,
  StarIcon,
  UserIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Messages } from '@/i18n';

type Permission = components['schemas']['ClubPermission'];
type NavLabel = keyof Messages['nav'];

export interface NavItem {
  label: NavLabel;
  icon: LucideIcon;
  /** Path after `/{lang}`; `{clubId}` is replaced for club items. */
  path: string;
  /** SCREEN_INVENTORY id. */
  screen: string;
  /** Shown only when the screen is built (no dead links or placeholder pages). */
  ready: boolean;
  /** Current only on this exact path: index items (club Dashboard, admin Overview) are a prefix of every page below them. */
  exact?: boolean;
  /** Club items are hidden when the viewer lacks this permission; `owner` means owner only. */
  permission?: Permission | 'owner';
}
export interface NavGroup {
  label: NavLabel;
  items: NavItem[];
}

/** Explorer: Discover first, then the booking lifecycle, Profile last (UX law 12; UI-UX plan D2). */
export const explorerNav: NavItem[] = [
  { label: 'discover', icon: CompassIcon, path: '/discover', screen: 'E01', ready: true },
  { label: 'bookings', icon: CalendarDaysIcon, path: '/bookings', screen: 'E07', ready: true },
  { label: 'community', icon: UsersIcon, path: '/community', screen: 'E11', ready: true },
  { label: 'messages', icon: MessageCircleIcon, path: '/messages', screen: 'E18', ready: true },
  { label: 'profile', icon: UserIcon, path: '/me', screen: 'E22', ready: true },
];

export const clubNav: NavGroup[] = [
  {
    label: 'groupOperate',
    items: [
      { label: 'dashboard', icon: LayoutGridIcon, path: '/club/{clubId}', screen: 'C03', ready: true, exact: true },
      { label: 'requests', icon: ListChecksIcon, path: '/club/{clubId}/bookings', screen: 'C10', ready: true, permission: 'bookings.manage' },
      { label: 'activities', icon: CalendarDaysIcon, path: '/club/{clubId}/activities', screen: 'C07', ready: true, permission: 'activities.manage' },
      { label: 'sessions', icon: ClockIcon, path: '/club/{clubId}/sessions', screen: 'C27', ready: true, permission: 'bookings.manage' },
    ],
  },
  {
    label: 'groupCommunity',
    items: [
      { label: 'inbox', icon: InboxIcon, path: '/club/{clubId}/messages', screen: 'C18', ready: true, permission: 'messaging' },
      { label: 'members', icon: UsersIcon, path: '/club/{clubId}/members', screen: 'C14', ready: true, permission: 'community.moderate' },
      { label: 'posts', icon: ImageIcon, path: '/club/{clubId}/community', screen: 'C15', ready: true, permission: 'community.moderate' },
      { label: 'reports', icon: FlagIcon, path: '/club/{clubId}/reports', screen: 'C16', ready: true, permission: 'community.moderate' },
      { label: 'reviews', icon: StarIcon, path: '/club/{clubId}/reviews', screen: 'C21', ready: true },
    ],
  },
  {
    label: 'groupGrow',
    items: [
      { label: 'campaigns', icon: MegaphoneIcon, path: '/club/{clubId}/campaigns', screen: 'C19', ready: true, permission: 'campaigns.manage' },
      { label: 'audience', icon: BellRingIcon, path: '/club/{clubId}/audience', screen: 'C17', ready: true, permission: 'analytics.view' },
      { label: 'analytics', icon: BarChart3Icon, path: '/club/{clubId}/analytics', screen: 'C22', ready: true, permission: 'analytics.view' },
      { label: 'exports', icon: DownloadIcon, path: '/club/{clubId}/exports', screen: 'C23', ready: true, permission: 'exports.download' },
    ],
  },
  {
    label: 'groupClub',
    items: [
      { label: 'clubProfile', icon: FileTextIcon, path: '/club/{clubId}/profile', screen: 'C05', ready: true, permission: 'club.profile' },
      { label: 'locations', icon: MapPinIcon, path: '/club/{clubId}/locations', screen: 'C06', ready: true, permission: 'club.profile' },
      { label: 'team', icon: UsersIcon, path: '/club/{clubId}/team', screen: 'C24', ready: true, permission: 'owner' },
      { label: 'verification', icon: ShieldCheckIcon, path: '/club/{clubId}/verification', screen: 'C04', ready: true, permission: 'owner' },
      { label: 'subscription', icon: ScrollTextIcon, path: '/club/{clubId}/subscription', screen: 'C25', ready: true, permission: 'owner' },
      { label: 'clubSettings', icon: SettingsIcon, path: '/club/{clubId}/settings', screen: 'C26', ready: true, permission: 'club.profile' },
    ],
  },
];

export const adminNav: NavGroup[] = [
  { label: 'overview', items: [{ label: 'overview', icon: LayoutGridIcon, path: '/admin', screen: 'AD01', ready: true, exact: true }] },
  {
    label: 'queues',
    items: [
      { label: 'verification', icon: ShieldCheckIcon, path: '/admin/verification', screen: 'AD07', ready: true },
      { label: 'moderation', icon: ImageIcon, path: '/admin/moderation', screen: 'AD09', ready: true },
      { label: 'reports', icon: FlagIcon, path: '/admin/reports', screen: 'AD11', ready: true },
    ],
  },
  {
    label: 'directory',
    items: [
      { label: 'users', icon: UsersIcon, path: '/admin/users', screen: 'AD02', ready: true },
      { label: 'clubs', icon: LayoutGridIcon, path: '/admin/clubs', screen: 'AD04', ready: true },
      { label: 'activities', icon: ClipboardListIcon, path: '/admin/activities', screen: 'AD06', ready: true },
    ],
  },
  {
    label: 'monitoring',
    items: [
      { label: 'campaigns', icon: MegaphoneIcon, path: '/admin/campaigns', screen: 'AD13', ready: true },
      { label: 'subscriptions', icon: ScrollTextIcon, path: '/admin/subscriptions', screen: 'AD14', ready: true },
      { label: 'auditLog', icon: ClockIcon, path: '/admin/audit-logs', screen: 'AD15', ready: true },
    ],
  },
];

export function visibleItems(items: NavItem[], viewer?: { role: 'owner' | 'manager'; permissions: Permission[] } | null): NavItem[] {
  return items.filter((item) => {
    if (!item.ready) return false;
    if (!item.permission) return true;
    if (!viewer) return false;
    if (item.permission === 'owner') return viewer.role === 'owner';
    return viewer.role === 'owner' || viewer.permissions.includes(item.permission);
  });
}
