import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { type ReactNode, Suspense } from 'react';
import { Toaster } from '@/components/screen';
import './globals.css';

const bangers = localFont({ src: '../../../node_modules/@expo-google-fonts/bangers/400Regular/Bangers_400Regular.ttf', variable: '--bangers' });
const figtree = localFont({
  src: [
    { path: '../../../node_modules/@expo-google-fonts/figtree/500Medium/Figtree_500Medium.ttf', weight: '500' },
    { path: '../../../node_modules/@expo-google-fonts/figtree/600SemiBold/Figtree_600SemiBold.ttf', weight: '600' },
    { path: '../../../node_modules/@expo-google-fonts/figtree/700Bold/Figtree_700Bold.ttf', weight: '700' },
    { path: '../../../node_modules/@expo-google-fonts/figtree/800ExtraBold/Figtree_800ExtraBold.ttf', weight: '800' },
  ],
  variable: '--figtree',
});

export const metadata: Metadata = {
  title: { default: 'Cleo', template: '%s · Cleo' },
  description: 'Every club. Every event. Everything in sync. Cleo runs college events and helps fix them when something goes wrong.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#FFF4DA' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${bangers.variable} ${figtree.variable}`}><body><Suspense>{children}</Suspense><Toaster /></body></html>;
}
