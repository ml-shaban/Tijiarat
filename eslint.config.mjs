import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  { ignores: ["backend/**", "**/.next/**", "**/node_modules/**", "**/next-env.d.ts"] },
  ...next,
  ...typescript,
  { settings: { next: { rootDir: ["web/", "seller/", "agent/", "admin/"] } } },
];

export default config;
