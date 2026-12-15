import type { Metadata } from "next";
import { DM_Sans, Cormorant_Garamond } from "next/font/google";
import "./globals.css";
import Header from "@/components/Layout/Header";
import Footer from "@/components/Layout/Footer";
import ScrollToTop from "@/components/ScrollToTop";

const sans = DM_Sans({ subsets: ["latin"], variable: "--font-sans" });
const display = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600"], style: ["normal", "italic"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "RIP Punch (パンチくん) · 2025–2026",
  description:
    "A memorial for Punch, the baby Japanese macaque at Ichikawa City Zoo who held on to a toy orangutan, and the PUNCH coin that keeps his name on Ethereum forever.",
  openGraph: { title: "RIP Punch · 2025–2026", description: "The little monkey who never let go.", images: ["/punch/coin.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`}>
      <body className={sans.className}>
        <a href="#story" className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 btn btn-solid">Skip to his story</a>
        <Header />
        {children}
        <Footer />
        <ScrollToTop />
      </body>
    </html>
  );
}
