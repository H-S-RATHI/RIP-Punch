import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hold On",
  description: "Press, hold, and hold on with a stranger somewhere in the world. In memory of Punch, the little monkey who never let go.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Hold On", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0b0a10", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
