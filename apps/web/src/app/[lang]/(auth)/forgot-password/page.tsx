import type { Metadata } from 'next';
import { lang } from 'next/root-params';
import { Suspense } from 'react';
import { BrandField } from '@/components/brand/brand-field';
import { Wordmark } from '@/components/brand/logo';
import { isLocale, messages } from '@/i18n';
import { ForgotForm } from './forgot-form';

export async function generateMetadata(): Promise<Metadata> {
  const l = await lang();
  return { title: (isLocale(l) ? messages[l] : messages.en).recovery.forgotTitle };
}

/** A04: asks for a reset link. The answer never reveals whether the email has an account (BR-ACC-6). */
export default async function Page() {
  const l = await lang();
  const m = isLocale(l) ? messages[l] : messages.en;
  return (
    <main id="main" className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <BrandField />
      <div className="surface surface-raised relative w-full max-w-md rounded-[var(--hb-radius-xl)] p-6 sm:p-8">
        <div className="mb-6 flex flex-col gap-3">
          <Wordmark className="h-7 text-foreground" />
          <h1 className="text-2xl font-semibold">{m.recovery.forgotTitle}</h1>
          <p className="text-muted-foreground">{m.recovery.forgotLead}</p>
        </div>
        <Suspense>
          <ForgotForm />
        </Suspense>
      </div>
    </main>
  );
}
