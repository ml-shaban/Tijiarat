import { requireSessionCookie } from "@tijiarat/shared/server/route-guard";

export const proxy = requireSessionCookie("public");

export const config = { matcher: ["/account/:path*"] };
