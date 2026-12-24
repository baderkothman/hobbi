import { Redirect } from 'expo-router';
import { useMe } from '@/lib/session';

/** Each role's first tab: explorers discover, clubs see their booking requests. */
export default function RoleHome() {
  const me = useMe();
  if (!me.data) return null;
  return <Redirect href={me.data.accountType === 'club' ? '/requests' : '/discover'} />;
}
