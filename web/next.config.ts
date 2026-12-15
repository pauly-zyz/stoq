import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@stoq/wots', '@stoq/abi'],
  images: { unoptimized: true },
};
export default config;
