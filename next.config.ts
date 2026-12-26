import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.TAURI_BUILD === "1" ? "export" : "standalone",
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
    ];
  },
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
    ],
  },
};

export default nextConfig;
