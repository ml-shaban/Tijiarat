// NEXT_PUBLIC_* must be referenced literally so Next.js can inline them at build time.
export const config = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1",
  urls: {
    web: process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3200",
    seller: process.env.NEXT_PUBLIC_SELLER_URL ?? "http://localhost:3201",
    agent: process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:3202",
    admin: process.env.NEXT_PUBLIC_ADMIN_URL ?? "http://localhost:3203",
  },
} as const;
