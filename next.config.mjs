/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  experimental: {
    cpus: 1,
    webpackMemoryOptimizations: true,
    serverActions: { bodySizeLimit: '2mb' }
  },
  images: { unoptimized: true },
  serverExternalPackages: ['@aws-sdk/client-sesv2', 'emailjs']
};
export default nextConfig;
