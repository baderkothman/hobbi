import { Redirect } from 'expo-router';
import { useMe } from '@/lib/session';

/** Each role's first tab: explorers discover, clubs open their dashboard (C03). */
export default function RoleHome() {
  const me = useMe();
  if (!me.data) return null;
  return <Redirect href={me.data.accountType === 'club' ? '/dashboard' : '/discover'} />;
}
