import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

/** Settings shared by all four apps. `noindex` keeps the dashboards out of search engines. */
export function tijiaratNextConfig({ noindex = false } = {}) {
  /** @type {import('next').NextConfig} */
  return {
    output: "standalone",
    outputFileTracingRoot: root,
    turbopack: { root },
    transpilePackages: ["@tijiarat/shared"],
    poweredByHeader: false,
    // Keep the Next.js CLI from writing AGENTS.md files into the apps.
    agentRules: false,
    experimental: { agentUpgrade: false },
    async headers() {
      const headers = noindex ? [...securityHeaders, { key: "X-Robots-Tag", value: "noindex, nofollow" }] : securityHeaders;
      return [{ source: "/:path*", headers }];
    },
  };
}
