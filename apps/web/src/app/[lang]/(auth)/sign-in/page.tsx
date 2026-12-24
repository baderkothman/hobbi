import type { Metadata } from 'next';
import { lang } from 'next/root-params';
import { Suspense } from 'react';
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
      <div className="glass glass-thick relative w-full max-w-md rounded-[var(--hb-radius-xl)] p-6 sm:p-8">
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

/** The brand arch and dot as a quiet backdrop, so the thick glass card has something to sit on. */
function BrandField() {
  return (
    <svg aria-hidden viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
      <rect width="400" height="300" fill="var(--hb-bg)" />
      <path d="M40 340V120a70 70 0 0 1 140 0v220" fill="none" stroke="var(--hb-cat-sports-bg)" strokeWidth="56" strokeLinecap="round" />
      <path d="M250 340V200a50 50 0 0 1 100 0v140" fill="none" stroke="var(--hb-cat-learning-bg)" strokeWidth="40" strokeLinecap="round" />
      <circle cx="205" cy="62" r="22" fill="var(--hb-coral)" opacity="0.85" />
      <circle cx="362" cy="140" r="14" fill="var(--hb-yellow)" />
    </svg>
  );
}
