import {
  DECISIONS_PATH,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  LIMITS,
  MODELS_PATH,
  SDK_VERSION,
  type SnapModel,
} from "./constants.js";
import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  APIUserAbortError,
  ConfigurationError,
  RequestValidationError,
  SubQError,
} from "./errors.js";
import type {
  AnswerFor,
  APIErrorBody,
  ChoiceAnswer,
  DecisionRequest,
  DecisionResponse,
  DecisionState,
  ImageInput,
  Model,
  ModelList,
  NoulAnswer,
  Question,
  Questions,
  RequestOptions,
  ScoreAnswer,
} from "./types.js";
import { q } from "./questions.js";
import { Semaphore, backoffDelay, isBrowser, readEnv, retryAfterMs, sleep } from "./utils.js";
import { deprecatedReplacement, validateDecisionRequest } from "./validation.js";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface RequestInfo {
  method: string;
  url: string;
  /** 0 for the first try, 1+ for retries. */
  attempt: number;
  body: unknown;
}

export interface ResponseInfo extends RequestInfo {
  status: number;
  headers: Headers;
  /** Wall-clock time of this attempt in ms. */
  durationMs: number;
}

export interface RetryInfo {
  method: string;
  url: string;
  /** The retry number about to run (1 = first retry). */
  attempt: number;
  /** How long the SDK will wait before retrying, in ms. */
  delayMs: number;
  error: SubQError;
}

export interface Hooks {
  /** Called before every HTTP attempt. */
  onRequest?: (info: RequestInfo) => void;
  /** Called after every HTTP attempt that got a response (any status). */
  onResponse?: (info: ResponseInfo) => void;
  /** Called before the SDK waits and retries. */
  onRetry?: (info: RetryInfo) => void;
}

export interface Logger {
  warn(message: string): void;
}

export interface SubQSnapOptions {
  /** API key. Defaults to the `SUBQ_API_KEY` environment variable. */
  apiKey?: string;
  /** Defaults to `SUBQ_BASE_URL`, then `https://api.subq.ai/v1`. */
  baseURL?: string;
  /** Model used when a request doesn't set one. Default `subq-snap-1.2`. */
  defaultModel?: SnapModel;
  /** Per-attempt timeout in ms. Default 60 000. */
  timeout?: number;
  /** Retries for 408/409/429/5xx and connection errors. Default 2. */
  maxRetries?: number;
  /** Backoff tuning. Defaults: 500 ms initial, 8 000 ms max. */
  retryDelay?: { initialDelay?: number; maxDelay?: number };
  /** Cap on in-flight requests from this client (the API default limit is 100). */
  maxConcurrentRequests?: number;
  /** Validate requests locally before sending. Default `true`. */
  validate?: boolean;
  /** Warn once when a retired model ID is used. Default `true`. */
  warnOnDeprecatedModel?: boolean;
  /** Headers added to every request. */
  defaultHeaders?: Record<string, string>;
  /** Custom fetch (for proxies, testing, or older runtimes). Defaults to `globalThis.fetch`. */
  fetch?: typeof fetch;
  /** Observability hooks. */
  hooks?: Hooks;
  /** Where warnings go. Default `console`. */
  logger?: Logger;
  /**
   * Allow use in a browser. Off by default because it exposes your API key to
   * anyone who opens the page. Prefer calling SubQ from your server.
   */
  dangerouslyAllowBrowser?: boolean;
}

/** Running totals across every request made by a client. */
export interface UsageTotals {
  requests: number;
  inputTokens: number;
  outputTokens: number;
}

export interface BatchOptions extends RequestOptions {
  /** How many requests to run at once. Default 8. */
  concurrency?: number;
  /** Called after each request settles. */
  onProgress?: (progress: { completed: number; total: number; failed: number }) => void;
}

export type BatchResult<Q extends Questions> =
  | { index: number; status: "fulfilled"; value: DecisionResponse<Q> }
  | { index: number; status: "rejected"; reason: SubQError };

export interface ConvenienceOptions extends RequestOptions {
  model?: SnapModel;
  images?: ImageInput[];
}

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------

/** The Decisions API (`POST /v1/systemone`): the SubQ Snap endpoint. */
export class Decisions {
  constructor(private readonly client: SubQSnap) {}

  /**
   * Ask SubQ Snap one or more questions about a state.
   * Answers are typed from the questions you pass.
   *
   * @example
   * const res = await snap.decisions.create({
   *   state: ticketText,
   *   questions: {
   *     escalate: q.noul("Does this need a human?"),
   *     queue: q.choice("Route to which queue?", ["billing", "tech", "sales"]),
   *   },
   * });
   * res.answers.queue.choice; // "billing" | "tech" | "sales"
   */
  async create<const Q extends Questions>(
    request: DecisionRequest<Q>,
    options: RequestOptions = {},
  ): Promise<DecisionResponse<Q>> {
    const body: DecisionRequest<Q> = { ...request, model: request.model ?? this.client.defaultModel };
    if (body.images && body.images.length === 0) delete body.images;

    if (options.validate ?? this.client.validate) {
      validateDecisionRequest(body as DecisionRequest<Questions>);
    }
    this.client.checkDeprecated(body.model!);

    const res = await this.client.request<DecisionResponse<Q>>("POST", DECISIONS_PATH, body, options);
    this.client.recordUsage(res.usage);
    return res;
  }

  /**
   * Run many decision requests with bounded concurrency. Never throws for a single
   * failed request: every result says whether it was fulfilled or rejected, in input order.
   */
  async batch<const Q extends Questions>(
    requests: ReadonlyArray<DecisionRequest<Q>>,
    options: BatchOptions = {},
  ): Promise<Array<BatchResult<Q>>> {
    const { concurrency = 8, onProgress, ...requestOptions } = options;
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new ConfigurationError("batch: concurrency must be a positive integer");
    }
    const results = new Array<BatchResult<Q>>(requests.length);
    let next = 0;
    let completed = 0;
    let failed = 0;

    const worker = async () => {
      while (next < requests.length) {
        const index = next++;
        try {
          const value = await this.create(requests[index]!, requestOptions);
          results[index] = { index, status: "fulfilled", value };
        } catch (err) {
          if (err instanceof APIUserAbortError) throw err;
          failed++;
          results[index] = { index, status: "rejected", reason: toSubQError(err) };
        }
        completed++;
        onProgress?.({ completed, total: requests.length, failed });
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, requests.length) }, worker));
    return results;
  }

  /**
   * Evaluate the same questions against many states. Shorthand for `batch()`.
   *
   * @example
   * const results = await snap.decisions.map(reviews, { spam: q.noul("Is this spam?") });
   */
  map<const Q extends Questions>(
    states: ReadonlyArray<DecisionState>,
    questions: Q,
    options: BatchOptions & { model?: SnapModel } = {},
  ): Promise<Array<BatchResult<Q>>> {
    const { model, ...rest } = options;
    return this.batch(
      states.map((state) => ({ state, questions, ...(model ? { model } : {}) })),
      rest,
    );
  }
}

/** The Models API (`GET /v1/models`). */
export class Models {
  constructor(private readonly client: SubQSnap) {}

  /** List the models your API key can call. */
  list(options: RequestOptions = {}): Promise<ModelList> {
    return this.client.request<ModelList>("GET", MODELS_PATH, undefined, options);
  }

  /** Find one model by ID in the list. Returns `undefined` when the key can't use it. */
  async retrieve(id: string, options: RequestOptions = {}): Promise<Model | undefined> {
    const { data } = await this.list(options);
    return data.find((m) => m.id === id);
  }

  /** Only the SubQ Snap decision models available to your key. */
  async listSnapModels(options: RequestOptions = {}): Promise<Model[]> {
    const { data } = await this.list(options);
    return data.filter((m) => m.id.startsWith("subq-snap"));
  }
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/**
 * Client for SubQ Snap, Subquadratic's decision model.
 *
 * @example
 * import { SubQSnap, q } from "subq-snap";
 * const snap = new SubQSnap(); // reads SUBQ_API_KEY
 * const { pass } = await snap.gate(email, "Is this email a sales lead?");
 */
export class SubQSnap {
  readonly baseURL: string;
  readonly defaultModel: SnapModel;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly validate: boolean;

  readonly decisions: Decisions;
  readonly models: Models;

  private readonly apiKey: string;
  private readonly options: SubQSnapOptions;
  private readonly fetchImpl: typeof fetch;
  private readonly semaphore: Semaphore | undefined;
  private readonly warnedModels = new Set<string>();
  private readonly totals: UsageTotals = { requests: 0, inputTokens: 0, outputTokens: 0 };

  constructor(options: SubQSnapOptions = {}) {
    const apiKey = options.apiKey ?? readEnv("SUBQ_API_KEY");
    if (!apiKey) {
      throw new ConfigurationError(
        "No API key. Pass `apiKey` or set the SUBQ_API_KEY environment variable (create one at https://console.subq.ai/api-keys).",
      );
    }
    if (isBrowser() && !options.dangerouslyAllowBrowser) {
      throw new ConfigurationError(
        "Running in a browser would expose your API key. Call SubQ from your server, or pass `dangerouslyAllowBrowser: true` if you understand the risk.",
      );
    }
    const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);
    if (!fetchImpl) {
      throw new ConfigurationError("No global fetch found. Use Node 18+ or pass `fetch` in the options.");
    }
    if (options.maxConcurrentRequests !== undefined && options.maxConcurrentRequests < 1) {
      throw new ConfigurationError("maxConcurrentRequests must be at least 1");
    }

    this.options = options;
    this.apiKey = apiKey;
    this.baseURL = (options.baseURL ?? readEnv("SUBQ_BASE_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.defaultModel = options.defaultModel ?? DEFAULT_MODEL;
    this.timeout = options.timeout ?? 60_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.validate = options.validate ?? true;
    this.fetchImpl = fetchImpl;
    this.semaphore = options.maxConcurrentRequests ? new Semaphore(options.maxConcurrentRequests) : undefined;

    this.decisions = new Decisions(this);
    this.models = new Models(this);
  }

  /** A new client with some options changed (API key, model, timeouts...). Usage totals start at zero. */
  withOptions(overrides: SubQSnapOptions): SubQSnap {
    return new SubQSnap({ ...this.options, apiKey: this.apiKey, baseURL: this.baseURL, ...overrides });
  }

  // ---- Convenience methods -------------------------------------------------

  /** Alias of `decisions.create()`. */
  decide<const Q extends Questions>(request: DecisionRequest<Q>, options?: RequestOptions): Promise<DecisionResponse<Q>> {
    return this.decisions.create(request, options);
  }

  /** Ask a single question and get its answer back directly. */
  async ask<const QQ extends Question>(
    state: DecisionState,
    question: QQ,
    options: ConvenienceOptions = {},
  ): Promise<AnswerFor<QQ>> {
    const { model, images, ...rest } = options;
    const res = await this.decisions.create(
      { state, questions: { answer: question }, ...(model ? { model } : {}), ...(images ? { images } : {}) },
      rest,
    );
    return res.answers.answer as AnswerFor<QQ>;
  }

  /**
   * Yes/no gate. Returns `pass` (probability ≥ `threshold`, default 0.5) and the raw probability.
   *
   * @example
   * const { pass, probability } = await snap.gate(diff, "Does this change touch authentication?");
   */
  async gate(
    state: DecisionState,
    instructions: string,
    options: ConvenienceOptions & { threshold?: number; criteria?: { true?: string; false?: string } } = {},
  ): Promise<{ pass: boolean; probability: number; answer: NoulAnswer }> {
    const { threshold = 0.5, criteria, ...rest } = options;
    const answer = await this.ask(state, q.noul(instructions, criteria), rest);
    return { pass: answer.noul >= threshold, probability: answer.noul, answer };
  }

  /** Classify a state into one of several options. */
  classify<const O extends string>(
    state: DecisionState,
    instructions: string,
    options: Readonly<Record<O, string | null>> | readonly O[],
    requestOptions?: ConvenienceOptions,
  ): Promise<ChoiceAnswer<O>> {
    return this.ask(state, q.choice<O>(instructions, options), requestOptions) as unknown as Promise<ChoiceAnswer<O>>;
  }

  /** Rate a state on an ordered scale (lowest level first). */
  rate(
    state: DecisionState,
    instructions: string,
    levels: readonly string[],
    requestOptions?: ConvenienceOptions,
  ): Promise<ScoreAnswer> {
    return this.ask(state, q.score(instructions, levels), requestOptions);
  }

  // ---- Usage ---------------------------------------------------------------

  /** Token usage summed over every successful request made with this client. */
  get usage(): Readonly<UsageTotals> {
    return { ...this.totals };
  }

  resetUsage(): void {
    this.totals.requests = 0;
    this.totals.inputTokens = 0;
    this.totals.outputTokens = 0;
  }

  /** @internal */
  recordUsage(usage: { input_tokens?: number; output_tokens?: number } | undefined): void {
    this.totals.requests++;
    this.totals.inputTokens += usage?.input_tokens ?? 0;
    this.totals.outputTokens += usage?.output_tokens ?? 0;
  }

  /** @internal */
  checkDeprecated(model: string): void {
    if (this.options.warnOnDeprecatedModel === false || this.warnedModels.has(model)) return;
    const replacement = deprecatedReplacement(model);
    if (replacement) {
      this.warnedModels.add(model);
      (this.options.logger ?? console).warn(
        `[subq-snap] Model "${model}" is retired and is now served by "${replacement}". Use "${replacement}" directly and re-check your thresholds.`,
      );
    }
  }

  // ---- HTTP ----------------------------------------------------------------

  /**
   * Send a request to any SubQ API path with auth, timeouts and retries applied.
   * Useful for endpoints this SDK doesn't wrap yet.
   */
  async request<T>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const url = `${this.baseURL}${path.startsWith("/") ? path : `/${path}`}`;
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const serialized = body === undefined ? undefined : JSON.stringify(body);

    if (serialized && (options.validate ?? this.validate)) {
      const bytes = new TextEncoder().encode(serialized).byteLength;
      if (bytes > LIMITS.MAX_BODY_BYTES) {
        throw new RequestValidationError([
          `request body is ${(bytes / 1024 / 1024).toFixed(2)} MiB, over the 13 MiB limit`,
        ]);
      }
    }

    for (let attempt = 0; ; attempt++) {
      try {
        const run = () => this.attemptOnce<T>(method, url, serialized, body, attempt, options);
        return await (this.semaphore ? this.semaphore.run(run) : run());
      } catch (err) {
        const error = toSubQError(err);
        if (attempt >= maxRetries || !isRetryable(error)) throw error;
        const delayMs =
          (error instanceof APIError ? retryAfterMs(error.headers) : undefined) ??
          backoffDelay(attempt, {
            initialDelay: this.options.retryDelay?.initialDelay ?? 500,
            maxDelay: this.options.retryDelay?.maxDelay ?? 8_000,
          });
        this.options.hooks?.onRetry?.({ method, url, attempt: attempt + 1, delayMs, error });
        await sleep(delayMs, options.signal);
      }
    }
  }

  private buildHeaders(options: RequestOptions, hasBody: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.apiKey}`,
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(isBrowser() ? {} : { "User-Agent": `subq-snap-ts/${SDK_VERSION}` }),
      ...this.options.defaultHeaders,
      ...options.headers,
    };
    return headers;
  }

  private async attemptOnce<T>(
    method: string,
    url: string,
    serialized: string | undefined,
    body: unknown,
    attempt: number,
    options: RequestOptions,
  ): Promise<T> {
    const userSignal = options.signal;
    if (userSignal?.aborted) throw new APIUserAbortError({ cause: userSignal.reason });

    const timeoutMs = options.timeout ?? this.timeout;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onUserAbort = () => controller.abort(userSignal?.reason);
    userSignal?.addEventListener("abort", onUserAbort, { once: true });

    const fail = (cause: unknown): SubQError => {
      if (userSignal?.aborted) return new APIUserAbortError({ cause });
      if (timedOut) return new APITimeoutError(timeoutMs, { cause });
      return new APIConnectionError(cause instanceof Error ? `Connection error: ${cause.message}` : undefined, {
        cause,
      });
    };

    this.options.hooks?.onRequest?.({ method, url, attempt, body });
    const started = Date.now();
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: this.buildHeaders(options, serialized !== undefined),
          body: serialized,
          signal: controller.signal,
        });
      } catch (err) {
        throw fail(err);
      }

      let text: string;
      try {
        text = await response.text();
      } catch (err) {
        throw fail(err);
      }

      this.options.hooks?.onResponse?.({
        method,
        url,
        attempt,
        body,
        status: response.status,
        headers: response.headers,
        durationMs: Date.now() - started,
      });

      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      }

      if (!response.ok) {
        throw APIError.from(response.status, parsed as APIErrorBody | string | undefined, response.headers);
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new APIError(response.status, typeof parsed === "string" ? parsed : undefined, response.headers,
          "Expected a JSON response body");
      }
      return parsed as T;
    } finally {
      clearTimeout(timer);
      userSignal?.removeEventListener("abort", onUserAbort);
    }
  }
}

function isRetryable(error: SubQError): boolean {
  if (error instanceof APIUserAbortError) return false;
  if (error instanceof APIConnectionError) return true; // includes timeouts
  if (error instanceof APIError) return error.retryable;
  return false;
}

function toSubQError(err: unknown): SubQError {
  if (err instanceof SubQError) return err;
  return new SubQError(err instanceof Error ? err.message : String(err), { cause: err });
}
