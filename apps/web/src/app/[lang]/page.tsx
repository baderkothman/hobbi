import { redirect } from 'next/navigation';
import { lang } from 'next/root-params';

/** `/{lang}`: Discover works for visitors and explorers alike; signed-in accounts reach their own home via `/home`. */
export default async function LocaleIndex() {
  redirect(`/${await lang()}/discover`);
}
