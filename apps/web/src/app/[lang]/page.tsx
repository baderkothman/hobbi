import { redirect } from 'next/navigation';
import { lang } from 'next/root-params';

/**
 * `/{lang}`: until the public home (P01) is built in Phase 4, visitors go to the signed-in area,
 * which sends signed-out visitors to sign-in.
 */
export default async function LocaleIndex() {
  redirect(`/${await lang()}/home`);
}
