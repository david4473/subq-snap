import type { APIErrorBody } from "./types.js";

/** Base class of every error thrown by the SDK. */
export class SubQError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The API returned a non-2xx response. */
export class APIError extends SubQError {
  /** HTTP status code. */
  readonly status: number;
  /** `detail.error_type` from the response body, when present (e.g. `rate_limit_error`). */
  readonly errorType: string | undefined;
  /** Parsed response body (or raw text when it was not JSON). */
  readonly body: APIErrorBody | string | undefined;
  readonly headers: Headers;

  constructor(status: number, body: APIErrorBody | string | undefined, headers: Headers, message?: string) {
    const detail = typeof body === "object" ? body?.detail : undefined;
    const apiMessage = message ?? detail?.message ?? (typeof body === "string" && body ? body : undefined);
    super(apiMessage ? `${status} ${apiMessage}` : `${status} status code (no body)`);
    this.status = status;
    this.errorType = detail?.error_type;
    this.body = body;
    this.headers = headers;
  }

  /** Whether the SDK treats this status as safe to retry. */
  get retryable(): boolean {
    return this.status === 408 || this.status === 409 || this.status === 429 || this.status >= 500;
  }

  /** Create the most specific subclass for a status code. */
  static from(status: number, body: APIErrorBody | string | undefined, headers: Headers): APIError {
    switch (status) {
      case 400:
        return new BadRequestError(status, body, headers);
      case 401:
        return new AuthenticationError(status, body, headers);
      case 402:
        return new InsufficientCreditsError(status, body, headers);
      case 403:
        return new PermissionDeniedError(status, body, headers);
      case 404:
        return new NotFoundError(status, body, headers);
      case 422:
        return new UnprocessableEntityError(status, body, headers);
      case 429:
        return new RateLimitError(status, body, headers);
      case 529:
        return new OverloadedError(status, body, headers);
    }
    if (status === 503) return new ServiceUnavailableError(status, body, headers);
    if (status >= 500) return new InternalServerError(status, body, headers);
    return new APIError(status, body, headers);
  }
}

/** 400: input over the token limit, or a request the model rejects. */
export class BadRequestError extends APIError {}
/** 401: missing or invalid API key. */
export class AuthenticationError extends APIError {}
/** 402: the organization is out of credits. */
export class InsufficientCreditsError extends APIError {}
/** 403: the API key cannot use the requested model. */
export class PermissionDeniedError extends APIError {}
/** 404: unknown path or resource. */
export class NotFoundError extends APIError {}
/** 422: invalid request body, invalid or oversized image, or a non-decision model. */
export class UnprocessableEntityError extends APIError {}
/** 429: organization rate limit hit, or the model is busy. */
export class RateLimitError extends APIError {}
/** 5xx: server error. */
export class InternalServerError extends APIError {}
/** 503: the API is temporarily unavailable. */
export class ServiceUnavailableError extends InternalServerError {}
/** 529: the model is overloaded. */
export class OverloadedError extends InternalServerError {}

/** The request never got a response (DNS, TCP, TLS, reset...). */
export class APIConnectionError extends SubQError {
  constructor(message = "Connection error.", options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** The request took longer than the configured timeout. */
export class APITimeoutError extends APIConnectionError {
  constructor(timeoutMs: number, options?: { cause?: unknown }) {
    super(`Request timed out after ${timeoutMs}ms.`, options);
  }
}

/** The caller aborted the request with an `AbortSignal`. */
export class APIUserAbortError extends SubQError {
  constructor(options?: { cause?: unknown }) {
    super("Request was aborted.", options);
  }
}

/** Client-side validation found a problem before the request was sent. */
export class RequestValidationError extends SubQError {
  /** Every problem found, as `path: message` strings. */
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid decision request:\n  - ${issues.join("\n  - ")}`);
    this.issues = issues;
  }
}

/** The SDK was configured incorrectly (e.g. no API key). */
export class ConfigurationError extends SubQError {}
