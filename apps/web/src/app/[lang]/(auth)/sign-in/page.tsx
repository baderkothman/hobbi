import type { Metadata } from 'next';
import { lang } from 'next/root-params';
import { Suspense } from 'react';
import { BrandField } from '@/components/brand/brand-field';
import { Wordmark } from '@/components/brand/logo';
import { isLocale, messages } from '@/i18n';
import { SignInForm } from './sign-in-form';

export async function generateMetadata(): Promise<Metadata> {
  const l = await lang();
  return { title: (isLocale(l) ? messages[l] : messages.en).common.signIn };
}

/** A02. The page shell is static; the form is a client island. */
export default async function SignInPage() {
  const l = await lang();
  const m = isLocale(l) ? messages[l] : messages.en;
  return (
    <main id="main" className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <BrandField />
      <div className="surface surface-raised relative w-full max-w-md rounded-[var(--hb-radius-xl)] p-6 sm:p-8">
        <div className="mb-6 flex flex-col gap-3">
          <Wordmark className="h-7 text-foreground" />
          <h1 className="text-2xl font-semibold">{m.signIn.title}</h1>
          <p className="text-muted-foreground">{m.signIn.lead}</p>
        </div>
        <Suspense>
          <SignInForm />
        </Suspense>
      </div>
    </main>
  );
}
