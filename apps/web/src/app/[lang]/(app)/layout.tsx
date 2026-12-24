import { AppGate } from '@/components/shell/app-gate';

/** Every signed-in page. Authenticated data loads in the browser (FD-02). */
export default function AppLayout({ children }: LayoutProps<'/[lang]'>) {
  return <AppGate>{children}</AppGate>;
}
