import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* TypeScript errors are BUILD ERRORS (audit §6 item 8): never masked. */
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
