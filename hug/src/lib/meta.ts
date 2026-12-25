import type { Metadata } from "next";

/* what a page is called, and how it looks when somebody shares its link (public/og/<page>.jpg) */
export const named = (page: string, title: string, description: string, alt: string): Metadata => ({
  title, description,
  openGraph: { type: "website", siteName: "Hold On", url: page === "hold" ? "/" : `/${page}`, title, description, images: [{ url: `/og/${page}.jpg`, width: 1200, height: 630, alt }] },
});
