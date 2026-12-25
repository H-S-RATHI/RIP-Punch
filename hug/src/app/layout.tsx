import type { Metadata, Viewport } from "next";
import { Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";
import { AppProvider } from "../components/app";
import { FurCanvas } from "../components/fur";
import { LinkAsk, Ribbon } from "../components/ui";
import { named } from "../lib/meta";
import { FIRST_PLACE } from "../lib/worlds";
import "./globals.css";

const text = Sofia_Sans({ subsets: ["latin", "latin-ext"], variable: "--text", display: "swap" });
const woven = Sofia_Sans_Extra_Condensed({ subsets: ["latin", "latin-ext"], variable: "--woven", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://punch-hold-on.vercel.app"),
  ...named("hold", "Hold On", "Press your hand into the fur and hold on with a stranger somewhere in the world. In memory of Punch, the little monkey who never let go.", "A handprint pressed into orange fur, ringed with stitches"),
  title: { default: "Hold On", template: "%s · Hold On" },
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Hold On", statusBarStyle: "black-translucent" },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#7d2c0c", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${text.variable} ${woven.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: FIRST_PLACE }} /></head>
      <body>
        <FurCanvas />
        <AppProvider>
          {children}
          <Ribbon />
          <LinkAsk />
        </AppProvider>
      </body>
    </html>
  );
}
