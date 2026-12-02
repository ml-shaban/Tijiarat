import { requireSessionCookie } from "@tijiarat/shared/server/route-guard";

export const proxy = requireSessionCookie("public");

// Everything is private except the sign-in page, the session routes and static files.
export const config = { matcher: ["/((?!api/|login|_next/|icon.svg|robots.txt|favicon.ico).*)"] };
