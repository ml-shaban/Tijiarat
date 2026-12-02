import type { ApiErrorEnvelope } from "../types/api";

export interface FieldError {
  field: string;
  messages: string[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: unknown[] = [],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  get fieldErrors(): FieldError[] {
    return this.details.filter(
      (d): d is FieldError => !!d && typeof d === "object" && "field" in d && Array.isArray((d as FieldError).messages),
    );
  }
}

export const networkError = () =>
  new ApiError("Can't reach Tijiarat. Check your connection and try again.", 0, "NETWORK_ERROR");

export async function errorFromResponse(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorEnvelope | null;
  return new ApiError(
    body?.message ?? "The request failed. Try again.",
    res.status,
    body?.error?.code ?? (res.status >= 500 ? "SERVICE_UNAVAILABLE" : "BAD_REQUEST"),
    body?.error?.details ?? [],
    res.headers.get("x-request-id") ?? undefined,
  );
}

/** One place for user-facing wording. Branches on the backend's error code, never on its message. */
export function userMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong. Try again.";
  switch (error.code) {
    case "INVALID_CREDENTIALS":
      return "The email, phone or password is wrong.";
    case "ACCOUNT_LOCKED": {
      const wait = (error.details[0] as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
      return wait ? `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} min.` : "Too many failed attempts. Try again later.";
    }
    case "ACCOUNT_BLOCKED":
      return "This account is not available.";
    case "ACCOUNT_RESTRICTED":
      return "Your account is suspended, so this action is not allowed.";
    case "RATE_LIMITED":
      return "Too many requests. Wait a minute and try again.";
    case "SERVICE_UNAVAILABLE":
    case "INTERNAL_ERROR":
      return error.requestId ? `Something failed on our side (reference ${error.requestId}).` : "Something failed on our side. Try again shortly.";
    default:
      return error.message;
  }
}
