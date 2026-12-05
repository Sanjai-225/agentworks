import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/** @type {(phase: string) => import('next').NextConfig} */

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

export default function nextConfig(phase) {
  return {
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    reactStrictMode: true,
    poweredByHeader: false,
    output: 'standalone',
    eslint: { ignoreDuringBuilds: true },
    webpack(config, { dev }) {
      if (dev) {
        config.cache = false;
      }
      return config;
    },
    async headers() {
      return [{ source: '/:path*', headers: securityHeaders }];
    },
  };
}
