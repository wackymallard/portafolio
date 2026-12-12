import type { Metadata, Viewport } from 'next';
import './globals.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import Nav from '@/components/Nav';
import ClientGate from '@/components/ClientGate';

export const metadata: Metadata = {
  title: 'Gem Drive',
  description: 'Watch the drive to your city’s hidden gems.',
};

export const viewport: Viewport = { themeColor: '#0b0f14', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        <ClientGate>{children}</ClientGate>
      </body>
    </html>
  );
}
