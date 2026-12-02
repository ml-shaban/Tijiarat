import { NextResponse, type NextRequest } from "next/server";
import { loginPath } from "../lib/redirect";
import { cookieSettings, type SessionScope } from "./scopes";

/**
 * First line of route protection: no session cookie, no protected page. It only checks presence;
 * the page's <RequireAuth> checks the real account and the API enforces every request.
 */
export function requireSessionCookie(scope: SessionScope) {
  return function proxy(request: NextRequest) {
    if (request.cookies.has(cookieSettings(scope).refreshName)) return NextResponse.next();
    const { pathname, search } = request.nextUrl;
    return NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
  };
}
