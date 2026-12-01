import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  APIConnectionError,
  APITimeoutError,
  APIUserAbortError,
  AuthenticationError,
  ConfigurationError,
  OverloadedError,
  RateLimitError,
  RequestValidationError,
  SubQSnap,
  UnprocessableEntityError,
  q,
} from "../src/index.js";
import { jsonResponse, mockFetch, sampleResponse } from "./helpers.js";

const questions = {
  escalate: q.noul("Should this be escalated to a nurse?"),
  queue: q.choice("Which queue?", { nurse_line: null, primary_care: null, pharmacy: null, front_desk: null }),
  acuity: q.score("How soon?", ["Within a week", "Within a day", "Within an hour"]),
};

function client(fetch: typeof globalThis.fetch, extra: ConstructorParameters<typeof SubQSnap>[0] = {}) {
  return new SubQSnap({
    apiKey: "test-key",
    fetch,
    retryDelay: { initialDelay: 1, maxDelay: 2 },
    ...extra,
  });
}

describe("configuration", () => {
  it("throws without an API key", () => {
    const old = process.env.SUBQ_API_KEY;
    delete process.env.SUBQ_API_KEY;
    expect(() => new SubQSnap()).toThrow(ConfigurationError);
    if (old !== undefined) process.env.SUBQ_API_KEY = old;
  });

  it("reads SUBQ_API_KEY and SUBQ_BASE_URL from the environment", async () => {
    process.env.SUBQ_API_KEY = "env-key";
    process.env.SUBQ_BASE_URL = "https://proxy.example.com/v1/";
    const { fetch, calls } = mockFetch(() => jsonResponse(sampleResponse));
    const snap = new SubQSnap({ fetch });
    await snap.decide({ state: "x", questions });
    expect(calls[0]!.url).toBe("https://proxy.example.com/v1/systemone");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer env-key");
    delete process.env.SUBQ_API_KEY;
    delete process.env.SUBQ_BASE_URL;
  });
});

describe("decisions.create", () => {
  it("sends the documented request and returns typed answers", async () => {
    const { fetch, calls } = mockFetch(() => jsonResponse(sampleResponse));
    const snap = client(fetch);
    const res = await snap.decisions.create({ state: "Patient reports chest pain", questions });

    expect(calls[0]!.url).toBe("https://api.subq.ai/v1/systemone");
    expect(calls[0]!.init.method).toBe("POST");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-key");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(calls[0]!.body).toEqual({ model: "subq-snap-1.2", state: "Patient reports chest pain", questions });

    expect(res.answers.escalate.noul).toBe(0.92);
    expect(res.answers.queue.choice).toBe("nurse_line");
    expect(res.answers.acuity.score).toBe(1.86);

    // Type-level checks: answers are inferred from the questions.
    expectTypeOf(res.answers.escalate.noul).toEqualTypeOf<number>();
    expectTypeOf(res.answers.queue.choice).toEqualTypeOf<"nurse_line" | "primary_care" | "pharmacy" | "front_desk">();
    expectTypeOf(res.answers.acuity.legend).toEqualTypeOf<Record<string, string>>();
  });

  it("infers answer types from inline question literals too", async () => {
    const { fetch } = mockFetch(() =>
      jsonResponse({
        model: "subq-snap-1.2",
        answers: { pick: { type: "choice", choice: "a", probabilities: { a: 1, b: 0 }, confidence: 1 } },
        usage: { input_tokens: 1, output_tokens: 0 },
      }),
    );
    const res = await client(fetch).decide({
      state: { foo: 1 },
      questions: { pick: { type: "choice", instructions: "a or b", criteria: { a: null, b: "the second" } } },
    });
    expectTypeOf(res.answers.pick.choice).toEqualTypeOf<"a" | "b">();
  });

  it("uses the request model over the client default", async () => {
    const { fetch, calls } = mockFetch(() => jsonResponse(sampleResponse));
    await client(fetch, { defaultModel: "subq-snap-latest" }).decide({ state: "x", questions, model: "my-model" });
    expect((calls[0]!.body as { model: string }).model).toBe("my-model");
  });

  it("tracks usage", async () => {
    const { fetch } = mockFetch(() => jsonResponse(sampleResponse));
    const snap = client(fetch);
    await snap.decide({ state: "x", questions });
    await snap.decide({ state: "y", questions });
    expect(snap.usage).toEqual({ requests: 2, inputTokens: 954, outputTokens: 0 });
    snap.resetUsage();
    expect(snap.usage.requests).toBe(0);
  });

  it("warns once for retired models", async () => {
    const warn = vi.fn();
    const { fetch } = mockFetch(() => jsonResponse(sampleResponse));
    const snap = client(fetch, { logger: { warn } });
    await snap.decide({ state: "x", questions, model: "subq-snap-1.1" });
    await snap.decide({ state: "x", questions, model: "subq-snap-1.1" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("subq-snap-1.2");
  });
});

describe("validation", () => {
  it("rejects invalid requests before sending", async () => {
    const { fetch, calls } = mockFetch(() => jsonResponse(sampleResponse));
    const snap = client(fetch);
    await expect(
      snap.decide({
        state: "x",
        questions: { bad: { type: "choice", instructions: "?", criteria: { only: null } } },
      }),
    ).rejects.toThrow(RequestValidationError);
    expect(calls).toHaveLength(0);
  });

  it("can be turned off", async () => {
    const { fetch, calls } = mockFetch(() => jsonResponse(sampleResponse));
    await client(fetch, { validate: false }).decide({ state: "x", questions: {} });
    expect(calls).toHaveLength(1);
  });
});

describe("errors and retries", () => {
  it("maps 401 to AuthenticationError without retrying", async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonResponse({ detail: { error_type: "authentication_error", message: "Invalid API key" } }, 401),
    );
    const err = await client(fetch).decide({ state: "x", questions }).catch((e) => e);
    expect(err).toBeInstanceOf(AuthenticationError);
    expect(err.status).toBe(401);
    expect(err.errorType).toBe("authentication_error");
    expect(err.message).toContain("Invalid API key");
    expect(calls).toHaveLength(1);
  });

  it("maps 422 to UnprocessableEntityError", async () => {
    const { fetch } = mockFetch(() =>
      jsonResponse({ detail: { error_type: "validation_error", message: "images/0: image over 4 MiB" } }, 422),
    );
    await expect(client(fetch).decide({ state: "x", questions })).rejects.toBeInstanceOf(UnprocessableEntityError);
  });

  it("retries 429 and then succeeds", async () => {
    const onRetry = vi.fn();
    const { fetch, calls } = mockFetch(
      () => jsonResponse({ detail: { error_type: "rate_limit_error", message: "Rate limit exceeded." } }, 429),
      () => jsonResponse(sampleResponse),
    );
    const res = await client(fetch, { hooks: { onRetry } }).decide({ state: "x", questions });
    expect(res.model).toBe("subq-snap-1.2");
    expect(calls).toHaveLength(2);
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onRetry.mock.calls[0]![0].error).toBeInstanceOf(RateLimitError);
  });

  it("gives up after maxRetries on 529", async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonResponse({ detail: { error_type: "overloaded_error", message: "Overloaded" } }, 529),
    );
    await expect(client(fetch, { maxRetries: 3 }).decide({ state: "x", questions })).rejects.toBeInstanceOf(
      OverloadedError,
    );
    expect(calls).toHaveLength(4);
  });

  it("wraps network failures in APIConnectionError and retries them", async () => {
    const { fetch, calls } = mockFetch(() => {
      throw new TypeError("fetch failed");
    });
    await expect(client(fetch, { maxRetries: 1 }).decide({ state: "x", questions })).rejects.toBeInstanceOf(
      APIConnectionError,
    );
    expect(calls).toHaveLength(2);
  });

  it("times out slow requests", async () => {
    const fetch = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as unknown as typeof globalThis.fetch;
    await expect(
      client(fetch, { timeout: 20, maxRetries: 0 }).decide({ state: "x", questions }),
    ).rejects.toBeInstanceOf(APITimeoutError);
  });

  it("stops on user abort", async () => {
    const controller = new AbortController();
    const fetch = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        setTimeout(() => controller.abort(), 5);
      })) as unknown as typeof globalThis.fetch;
    await expect(
      client(fetch).decide({ state: "x", questions }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(APIUserAbortError);
  });
});

describe("convenience methods", () => {
  const noulReply = () =>
    jsonResponse({ model: "m", answers: { answer: { type: "noul", noul: 0.7 } }, usage: { input_tokens: 5, output_tokens: 0 } });

  it("gate() applies the threshold", async () => {
    const { fetch, calls } = mockFetch(noulReply);
    const snap = client(fetch);
    expect((await snap.gate("x", "Is it spam?")).pass).toBe(true);
    expect((await snap.gate("x", "Is it spam?", { threshold: 0.9 })).pass).toBe(false);
    expect((calls[0]!.body as { questions: unknown }).questions).toEqual({
      answer: { type: "noul", instructions: "Is it spam?" },
    });
  });

  it("classify() returns a typed choice", async () => {
    const { fetch } = mockFetch(() =>
      jsonResponse({
        model: "m",
        answers: { answer: { type: "choice", choice: "bug", probabilities: { bug: 0.9, feature: 0.1 }, confidence: 0.9 } },
        usage: { input_tokens: 5, output_tokens: 0 },
      }),
    );
    const answer = await client(fetch).classify("crash on start", "Ticket kind?", ["bug", "feature"]);
    expect(answer.choice).toBe("bug");
    expectTypeOf(answer.choice).toEqualTypeOf<"bug" | "feature">();
  });
});

describe("batch", () => {
  it("keeps order, reports failures, respects concurrency", async () => {
    let inFlight = 0;
    let peak = 0;
    const fetch = (async (_url: string, init: RequestInit) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      const state = JSON.parse(init.body as string).state as string;
      if (state === "bad") return jsonResponse({ detail: { error_type: "validation_error", message: "no" } }, 422);
      return jsonResponse({ model: "m", answers: { spam: { type: "noul", noul: state.length / 10 } }, usage: { input_tokens: 1, output_tokens: 0 } });
    }) as unknown as typeof globalThis.fetch;

    const progress = vi.fn();
    const results = await client(fetch).decisions.map(
      ["a", "bb", "bad", "dddd", "eeeee"],
      { spam: q.noul("Spam?") },
      { concurrency: 2, onProgress: progress },
    );

    expect(peak).toBeLessThanOrEqual(2);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "rejected", "fulfilled", "fulfilled"]);
    const second = results[1]!;
    expect(second.status === "fulfilled" && second.value.answers.spam.noul).toBe(0.2);
    expect(progress).toHaveBeenLastCalledWith({ completed: 5, total: 5, failed: 1 });
  });

  it("maxConcurrentRequests caps in-flight requests client-wide", async () => {
    let inFlight = 0;
    let peak = 0;
    const fetch = (async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return jsonResponse(sampleResponse);
    }) as unknown as typeof globalThis.fetch;
    const snap = client(fetch, { maxConcurrentRequests: 3 });
    await Promise.all(Array.from({ length: 10 }, () => snap.decide({ state: "x", questions })));
    expect(peak).toBe(3);
  });
});

describe("models", () => {
  it("lists and filters models", async () => {
    const { fetch, calls } = mockFetch(() =>
      jsonResponse({
        object: "list",
        data: [
          { id: "subq-savant-1.4", name: "SubQ Savant 1.4", object: "model", created: 0, owned_by: "subquadratic" },
          { id: "subq-snap-1.2", name: "SubQ Snap 1.2", object: "model", created: 0, owned_by: "subquadratic" },
        ],
      }),
    );
    const snap = client(fetch);
    expect(calls).toHaveLength(0);
    const snaps = await snap.models.listSnapModels();
    expect(calls[0]!.url).toBe("https://api.subq.ai/v1/models");
    expect(calls[0]!.init.method).toBe("GET");
    expect(snaps.map((m) => m.id)).toEqual(["subq-snap-1.2"]);
    expect((await snap.models.retrieve("nope"))).toBeUndefined();
  });
});
