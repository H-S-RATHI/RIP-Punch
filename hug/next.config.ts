import type { NextConfig } from "next";

/* Only this site's own code may run, and only what the app needs is allowed: the camera (heartbeat) and your location. */
const csp = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "media-src 'self' blob:", "connect-src 'self'", "worker-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  env: { NEXT_PUBLIC_V: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 10) ?? Date.now().toString(36) }, // names this version for the service worker (public/sw.js)
  experimental: { staleTimes: { static: 86400 } }, // a tab opens from this device for a day, not 5 minutes: on a connection that freezes, asking again left people stuck
  outputFileTracingIncludes: { "/api/**": ["./src/data/towns.tsv"] }, // the town list is read from disk (lib/place.ts)
  headers: async () => process.env.NODE_ENV !== "production" ? [] : [
    { source: "/(.*)", headers: [
      { key: "Content-Security-Policy", value: csp },
      { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ] },
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    { source: "/:file(felt.png|fur.jpg|badge.png|icon-192.png|icon-512.png|apple-touch-icon.png)", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }] },
  ],
};

export default nextConfig;
