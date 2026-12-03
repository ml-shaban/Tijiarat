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

/** next/image settings for the storage that serves processed photos (the backend's S3_PUBLIC_BASE_URL). */
function mediaImages() {
  const media = new URL(process.env.NEXT_PUBLIC_MEDIA_URL ?? "http://localhost:9100/tijiarat");
  return {
    remotePatterns: [{ protocol: media.protocol.slice(0, -1), hostname: media.hostname, port: media.port, pathname: `${media.pathname.replace(/\/$/, "")}/**` }],
    // The optimizer runs on the server and cannot reach a developer's localhost storage from Docker.
    unoptimized: ["localhost", "127.0.0.1"].includes(media.hostname),
  };
}

/** Settings shared by all four apps. `noindex` keeps the dashboards out of search engines. */
export function tijiaratNextConfig({ noindex = false } = {}) {
  /** @type {import('next').NextConfig} */
  return {
    output: "standalone",
    outputFileTracingRoot: root,
    turbopack: { root },
    transpilePackages: ["@tijiarat/shared"],
    poweredByHeader: false,
    images: mediaImages(),
    // Keep the Next.js CLI from writing AGENTS.md files into the apps.
    agentRules: false,
    experimental: { agentUpgrade: false },
    async headers() {
      const headers = noindex ? [...securityHeaders, { key: "X-Robots-Tag", value: "noindex, nofollow" }] : securityHeaders;
      return [{ source: "/:path*", headers }];
    },
  };
}
