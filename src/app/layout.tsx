import type { Metadata, Viewport } from 'next';
import '@/ui/tokens.css';
import '@/ui/base.css';
import '@/ui/app.css';
import '@/ui/admin.css';

export const metadata: Metadata = { title: 'Анализ страниц', description: 'Что исправить на лендинге, в квизе и воронке: с примерами на ваших экранах' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0a0a0a' };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="ru"><body>{children}</body></html>; }
