import { vi } from "vitest";

export interface MockCall {
  url: string;
  init: RequestInit;
  body: unknown;
}

export type MockResponder = (call: MockCall) => Response | Promise<Response>;

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** A fetch mock that replies with each responder in turn (the last one repeats). */
export function mockFetch(...responders: MockResponder[]) {
  const calls: MockCall[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const call: MockCall = {
      url: String(input),
      init,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const responder = responders[Math.min(calls.length - 1, responders.length - 1)]!;
    return responder(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

export const sampleResponse = {
  model: "subq-snap-1.2",
  answers: {
    escalate: { type: "noul", noul: 0.92 },
    queue: {
      type: "choice",
      choice: "nurse_line",
      probabilities: { nurse_line: 0.81, primary_care: 0.12, pharmacy: 0.05, front_desk: 0.02 },
      confidence: 0.81,
    },
    acuity: {
      type: "score",
      score: 1.86,
      legend: { "0": "Within a week", "1": "Within a day", "2": "Within an hour" },
      probabilities: { "0": 0.02, "1": 0.1, "2": 0.88 },
      confidence: 0.88,
    },
  },
  usage: { input_tokens: 477, output_tokens: 0 },
};
