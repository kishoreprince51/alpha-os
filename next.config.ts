import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* TypeScript errors are BUILD ERRORS (audit §6 item 8): never masked. */
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
  // Keep runtime local data and tooling out of the standalone bundle. Some
  // server modules resolve paths dynamically with process.cwd(), which makes
  // Next trace the whole project; copying db/ (including transient SQLite WAL
  // files) also made the standalone copy fail intermittently.
  outputFileTracingExcludes: {
    "*": [
      "db/**/*",
      "data/**/*",
      "reports/**/*",
      "experiments/**/*",
      "docs/**/*",
      ".venv/**/*",
      ".git/**/*",
      ".next/**/*",
    ],
  },
};

export default nextConfig;
