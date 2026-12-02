/** Only same-site paths are allowed as post-login destinations (no open redirects). */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return fallback;
  if (value === "/login" || value.startsWith("/login?")) return fallback;
  return value;
}

export const loginPath = (next: string) => (next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login");
