import type { Metadata, Viewport } from 'next';
import '@/ui/tokens.css';
import '@/ui/base.css';
import '@/ui/app.css';
import '@/ui/admin.css';

export const metadata: Metadata = { title: 'Upvertly', description: 'What to fix on your landing page, quiz or funnel, shown on your own screens', icons: { icon: '/brand/icon.svg', apple: '/brand/icon-180.png' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0a0a0a' };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
