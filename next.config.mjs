/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  experimental: {
    cpus: 1,
    webpackMemoryOptimizations: true,
    optimizePackageImports: ['lucide-react', 'recharts', 'framer-motion'],
    serverActions: { bodySizeLimit: '2mb' }
  },
  images: { unoptimized: true },
  serverExternalPackages: ['@aws-sdk/client-sesv2', 'emailjs'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};
export default nextConfig;
