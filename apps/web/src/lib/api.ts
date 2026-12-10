import type { ApiErrorPayload } from "@ipl-quiz/shared";

let memoryCsrfToken = "";

export function setCsrfToken(token: string) {
  memoryCsrfToken = token;
}

function getCookieValue(name: string): string {
  if (typeof document === "undefined") return "";
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

function getCsrfToken(): string {
  return getCookieValue("ipl_csrf_token") || memoryCsrfToken;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  const isMutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";

  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (isMutating) {
    const csrf = getCsrfToken();
    if (csrf) {
      headers.set("x-csrf-token", csrf);
    }
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const body = isJson ? ((await response.json()) as unknown) : await response.text();

  if (!response.ok) {
    if (isJson && typeof body === "object" && body !== null && "message" in body) {
      const err = body as ApiErrorPayload;
      throw new ApiClientError(response.status, err.code ?? "INTERNAL_ERROR", err.message, err.details);
    }
    throw new ApiClientError(response.status, "INTERNAL_ERROR", "Request failed.");
  }

  return body as T;
}
