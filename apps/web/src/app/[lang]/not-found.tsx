import Link from 'next/link';
import { lang } from 'next/root-params';
import { ArchArt } from '@/components/states';
import { buttonVariants } from '@/components/ui/button';
import { isLocale, messages } from '@/i18n';

/** X02: never says whether a hidden resource exists (API_STANDARDS §3). */
export default async function NotFound() {
  const locale = await lang();
  const l = isLocale(locale) ? locale : 'en';
  const m = messages[l];
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <ArchArt />
      <h1 className="text-2xl font-semibold">{m.states.notFoundTitle}</h1>
      <p className="text-muted-foreground">{m.states.notFoundBody}</p>
      <Link href={`/${l}/home`} className={buttonVariants()}>
        {m.states.home}
      </Link>
    </main>
  );
}
