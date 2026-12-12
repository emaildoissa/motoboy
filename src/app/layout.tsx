import type { Metadata, Viewport } from 'next';
import { DM_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const dmSans = DM_Sans({
  variable: '--font-geist-sans',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  preload: false,
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  title: 'Motoboy Express — Torre de Controle & Gestão de Entregas',
  description:
    'Gestão de motoboys em tempo real: fila inteligente, chamada sonora, rastreio ao vivo para loja e cliente e cálculo automático de quilometragem.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#FFFFFF',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body
        suppressHydrationWarning
        className={`${dmSans.variable} ${jetbrainsMono.variable} font-sans antialiased bg-[#FAFAFA] text-[#0F172A]`}
      >
        {children}
      </body>
    </html>
  );
}
