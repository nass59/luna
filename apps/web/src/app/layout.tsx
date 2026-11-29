import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Luna',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      {/* No default 8px margin: full-screen pages (the photo viewer) fill the viewport
          exactly instead of overflowing it by 16px and showing scrollbars. */}
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
