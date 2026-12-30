import type { Metadata, Viewport } from 'next';
import { Inter, Noto_Sans_Arabic, Schibsted_Grotesk } from 'next/font/google';
import { lang } from 'next/root-params';
import { notFound } from 'next/navigation';
import { Providers } from '@/components/providers';
import { dir, isLocale, locales, messages } from '@/i18n';
import { themeBootstrapScript } from '@/lib/theme';
import '../globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const notoArabic = Noto_Sans_Arabic({ subsets: ['arabic'], variable: '--font-noto-arabic', display: 'swap' });
// Titles (FD-16). Latin only: Arabic titles fall back to Noto Sans Arabic in globals.css.
const schibsted = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-schibsted', display: 'swap' });

export async function generateStaticParams() {
  return locales.map((l) => ({ lang: l }));
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await lang();
  const m = isLocale(locale) ? messages[locale] : messages.en;
  return {
    title: { default: m.common.appName, template: `%s | ${m.common.appName}` },
    description: m.signIn.lead,
  };
}

export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F4F5F3' },
    { media: '(prefers-color-scheme: dark)', color: '#121615' },
  ],
};

/**
 * Root layout. `lang` and `dir` are rendered on the server, so there is no right-to-left flash.
 * The theme script sets data-theme before first paint; <html> attributes therefore
 * differ from the server render on purpose (suppressHydrationWarning).
 */
export default async function RootLayout({ children }: LayoutProps<'/[lang]'>) {
  const locale = await lang();
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} dir={dir(locale)} className={`${inter.variable} ${notoArabic.variable} ${schibsted.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body className="min-h-dvh">
        <Providers locale={locale}>{children}</Providers>
      </body>
    </html>
  );
}
