import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  output: 'export',            // plain static files in out/, free to host on Cloudflare Pages
  images: { unoptimized: true },
}

export default nextConfig
