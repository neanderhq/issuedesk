import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["@aws-sdk/client-scheduler"],
  poweredByHeader: false,
  async redirects() {
    return [
      { source: "/settings", destination: "/settings/workspace", permanent: false },
      // Where the templates were before they moved under Settings.
      { source: "/templates", destination: "/settings/templates", permanent: false },
    ];
  },
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [{
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    }, ...["/verify-email", "/reset-password"].map(source => ({ source, headers: [
      { key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" },
    ] }))];
  },
};
export default config;
