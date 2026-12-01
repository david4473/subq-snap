# subq-snap

[![npm](https://img.shields.io/npm/v/subq-snap.svg)](https://www.npmjs.com/package/subq-snap)
[![CI](https://github.com/david4473/subq-snap/actions/workflows/ci.yml/badge.svg)](https://github.com/david4473/subq-snap/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Types](https://img.shields.io/npm/types/subq-snap.svg)](https://www.npmjs.com/package/subq-snap)

A fully typed TypeScript SDK for **[SubQ Snap](https://subq.ai/introducing-subq-snap)**, Subquadratic's decision model.

SubQ Snap doesn't generate text. You give it a **state** (text, a JSON object, or an array, plus up to 4 images) and a set of **questions**, and it returns **probabilities**: a yes/no likelihood, a choice among named options, or a position on an ordered scale. That makes it a cheap, fast building block for agent guardrails, routing, triage, moderation, and classification, with up to 384K tokens of context.

This SDK wraps the [Decisions API](https://docs.subq.ai/endpoints/decisions-api/) and the [Models API](https://docs.subq.ai/endpoints/models-api/) with:

- **End-to-end type inference.** Answers are typed from your questions: `answers.queue.choice` is `"billing" | "tech" | "sales"`, not `string`.
- **Question builders** (`q.noul`, `q.choice`, `q.score`) and one-line helpers (`gate`, `classify`, `rate`, `ask`).
- **Local validation** of every documented limit (question count, option count, levels, image types and sizes, body size) before you spend a request.
- **Automatic retries** with exponential backoff and jitter for 429, 5xx, 529, timeouts, and network errors.
- **Typed errors** for each status code.
- **Batching** with bounded concurrency, progress callbacks, and per-item results.
- **Client-wide concurrency cap** to stay under your organization's limits.
- **Image helpers** for bytes, base64, data URLs, Blobs, URLs, and files on disk.
- **Answer helpers** for thresholds, three-way gates, ranked choices, and score levels.
- **Usage tracking**, cost estimates, hooks for logging and tracing, timeouts, and `AbortSignal` support.
- **Zero runtime dependencies.** It uses `fetch` and works in Node 18+, Bun, Deno, Cloudflare Workers, and other edge runtimes. ESM and CommonJS builds are included.

> This is a community SDK. It is not published or supported by Subquadratic. It follows the public docs at [docs.subq.ai](https://docs.subq.ai) as of December 2026.

---

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Core concepts](#core-concepts)
- [Asking questions](#asking-questions)
  - [Question builders](#question-builders)
  - [Writing questions by hand](#writing-questions-by-hand)
  - [Convenience methods](#convenience-methods)
- [State](#state)
- [Images](#images)
- [Reading answers](#reading-answers)
- [Batching](#batching)
- [Models](#models)
- [Configuration](#configuration)
- [Per-request options](#per-request-options)
- [Error handling](#error-handling)
- [Retries, timeouts, and rate limits](#retries-timeouts-and-rate-limits)
- [Validation](#validation)
- [Usage and cost](#usage-and-cost)
- [Hooks and logging](#hooks-and-logging)
- [Calling other endpoints](#calling-other-endpoints)
- [Using it in the browser](#using-it-in-the-browser)
- [API reference](#api-reference)
- [Recipes](#recipes)
- [Development](#development)
- [Contributing](#contributing)

---

## Installation

```bash
npm install subq-snap
# or
pnpm add subq-snap
yarn add subq-snap
bun add subq-snap
```

Get an API key from the [SubQ console](https://console.subq.ai/api-keys) and put it in your environment:

```bash
export SUBQ_API_KEY="your-api-key"
```

Requires Node 18 or later, or any runtime with a global `fetch`.

## Quick start

```ts
import { SubQSnap, q } from "subq-snap";

const snap = new SubQSnap(); // reads SUBQ_API_KEY

const res = await snap.decide({
  state: "Hi, my card was charged twice for the same order. Can you refund one?",
  questions: {
    urgent: q.noul("Does this need a reply within the hour?"),
    queue: q.choice("Which team should handle it?", ["billing", "tech", "sales"]),
    sentiment: q.score("How upset is the customer?", ["Calm", "Annoyed", "Angry"]),
  },
});

res.answers.urgent.noul;        // 0.31: probability of "yes"
res.answers.queue.choice;       // "billing" (typed as "billing" | "tech" | "sales")
res.answers.queue.probabilities // { billing: 0.94, tech: 0.04, sales: 0.02 }
res.answers.sentiment.score;    // 1.12: between 0 ("Calm") and 2 ("Angry")
res.usage.input_tokens;         // 212
```

Need just one answer? Use the helpers:

```ts
const { pass, probability } = await snap.gate(email, "Is this a sales lead?");
const kind = await snap.classify(ticket, "Ticket type?", ["bug", "feature", "question"]);
const risk = await snap.rate(contract, "Legal risk?", ["Low", "Medium", "High"]);
```

## Core concepts

| Concept | What it is |
| --- | --- |
| **State** | What the model looks at: a string, an object, or an array. Objects and arrays are sent as JSON. |
| **Questions** | 1 to 128 named questions per request. Every question is answered from the same state, in one call. |
| **`noul`** | A yes/no question. The answer is `noul`: the probability (0 to 1) of yes. |
| **`choice`** | Pick one of 2 to 255 named options. The answer has the `choice`, every option's `probabilities`, and a `confidence`. |
| **`score`** | An ordered scale of 2 to 10 levels, lowest first. The answer is a probability-weighted `score` from 0 to levels − 1, plus a `legend`, per-level `probabilities`, and `confidence`. |
| **Usage** | `input_tokens` for the request. Output tokens are always 0, because Snap's output is free. |

The endpoint is `POST https://api.subq.ai/v1/systemone`, and the default model is `subq-snap-1.2`.

## Asking questions

### Question builders

The `q` builders (also exported as `question`) keep option names and levels as literal types, so the answers are typed:

```ts
import { q } from "subq-snap";

// Yes/no, with optional descriptions of what true and false mean
q.noul("Is the user asking to cancel their subscription?");
q.noul("Is this PR safe to auto-merge?", {
  true: "Only docs, tests or formatting changed",
  false: "Changes runtime behaviour, dependencies or config",
});

// Choice: an array of option names...
q.choice("What language is this?", ["english", "spanish", "french", "other"]);
// ...or an object of option -> description (null when the name says it all)
q.choice("Route to which queue?", {
  billing: "Charges, refunds, invoices",
  tech: "Bugs, outages, errors",
  sales: null,
});

// Score: levels from lowest to highest
q.score("How severe is the incident?", ["SEV4", "SEV3", "SEV2", "SEV1"]);
```

### Writing questions by hand

Plain objects work too, and are still inferred as long as you write them inline (or with `as const`):

```ts
const res = await snap.decide({
  state: order,
  questions: {
    fraud: { type: "noul", instructions: "Is this order likely fraudulent?" },
    shipping: {
      type: "choice",
      instructions: "Best shipping method?",
      criteria: { standard: null, express: "Customer asked for speed", freight: "Over 30kg" },
    },
  },
});
res.answers.shipping.choice; // "standard" | "express" | "freight"
```

For a question set you reuse, define it once:

```ts
const moderation = {
  toxic: q.noul("Is the message abusive or harassing?"),
  spam: q.noul("Is it spam or an advert?"),
  topic: q.choice("Topic?", ["support", "feedback", "offtopic"]),
} as const;

const res = await snap.decide({ state: message, questions: moderation });
```

### Convenience methods

| Method | Returns | Use it for |
| --- | --- | --- |
| `snap.decide(request, opts?)` | `DecisionResponse` | Any number of questions. Same as `snap.decisions.create`. |
| `snap.ask(state, question, opts?)` | The single answer | One question of any type. |
| `snap.gate(state, instructions, opts?)` | `{ pass, probability, answer }` | Yes/no checks. `opts.threshold` defaults to 0.5. `opts.criteria` sets the true/false descriptions. |
| `snap.classify(state, instructions, options, opts?)` | `ChoiceAnswer<O>` | Picking one option. |
| `snap.rate(state, instructions, levels, opts?)` | `ScoreAnswer` | Ordered ratings. |

All of them accept `model`, `images`, and the [per-request options](#per-request-options).

```ts
const { pass } = await snap.gate(diff, "Does this change touch authentication code?", {
  threshold: 0.7,
  model: "subq-snap-latest",
  timeout: 10_000,
});
```

## State

`state` can be:

- **A string**: a message, a document, a transcript, a diff, a log.
- **An object**: a ticket, an order, an agent's proposed tool call, a form submission.
- **An array**: a chat history, a list of events, a set of search results.

```ts
await snap.decide({
  state: {
    conversation: [
      { role: "user", content: "I want to cancel" },
      { role: "agent", content: "Can I offer you 50% off?" },
      { role: "user", content: "No, just cancel it please" },
    ],
    plan: "Pro",
    tenureMonths: 14,
  },
  questions: { churn: q.noul("Has the customer firmly decided to cancel?") },
});
```

Documents must be sent as text. The API has no file upload, so extract the text from PDFs and Office files first, and OCR scanned documents. In Node, `readTextState(path)` from `subq-snap/node` reads a text file.

The context window is 384K tokens (393,216). The API returns `400 BadRequestError` when a request is over the limit.

## Images

Up to **4 images** per request, in **PNG, JPEG, or WebP**. The limits are **4 MiB per image** and **8 MiB in total** (decoded), and **13 MiB** for the whole request body. The API takes raw base64 only, without a `data:` prefix and without URLs. These helpers handle the encoding for you:

```ts
import { image } from "subq-snap";
import { imageFromFile } from "subq-snap/node";

const images = [
  await imageFromFile("./receipt.jpg"),                    // Node/Bun/Deno: from disk
  image.fromBytes(buffer),                                 // Uint8Array, Buffer or ArrayBuffer
  image.fromBase64(base64String),                          // raw base64 (type sniffed from bytes)
  image.fromBase64("data:image/png;base64,iVBOR..."),      // data URLs are stripped
  // await image.fromBlob(fileInput.files[0]),             // browser File / Blob
  // await image.fromURL("https://example.com/photo.webp"),// downloads it for you
];

const res = await snap.decide({
  state: "Insurance claim: rear bumper damage, claimed $2,400",
  images,
  questions: {
    consistent: q.noul("Does the damage in the photos match the claim description?"),
    severity: q.score("Damage severity?", ["Cosmetic", "Moderate", "Severe"]),
  },
});
```

Every helper detects the media type from the file's magic bytes, accepts `image/jpg` as an alias, and throws `RequestValidationError` for unsupported types or images over 4 MiB. Each image costs about 66 to 1,600 input tokens, depending on resolution. Video is not supported.

## Reading answers

Answers are plain objects shaped exactly like the API response. The SDK also ships helpers for the most common ways to read them:

```ts
import {
  isYes, gateDecision,                     // noul
  rankChoices, confidentChoice,            // choice
  scoreLevel, mostLikelyLevel, normalizedScore, // score
  isNoul, isChoice, isScore,               // type guards
} from "subq-snap";

const { escalate, queue, acuity } = res.answers;

isYes(escalate);                         // noul >= 0.5
isYes(escalate, 0.8);                    // custom threshold
gateDecision(escalate);                  // "yes" (>= 0.8) | "no" (<= 0.2) | "unsure"
gateDecision(escalate, { yesAt: 0.9, noAt: 0.1 });

rankChoices(queue);                      // [{ option: "nurse_line", probability: 0.81 }, ...]
rankChoices(queue, 2);                   // top 2
confidentChoice(queue, 0.7);             // "nurse_line", or undefined if confidence < 0.7

scoreLevel(acuity);                      // { index: 2, label: "Within an hour" }: rounded weighted score
mostLikelyLevel(acuity);                 // { index: 2, label: "Within an hour", probability: 0.88 }: the mode
normalizedScore(acuity);                 // 0.93: score scaled to 0..1
```

**Which threshold?** Probabilities are calibrated, so start at 0.5 for a balanced yes/no. Raise it when false positives are costly, for example auto-approving a refund. Use `gateDecision` to send the uncertain middle band to a human or a bigger model. Re-check your thresholds whenever you change model version, because Snap 1.2's probabilities differ from 1.1's.

## Batching

Run many requests concurrently. A failed item never throws. Each result says whether it was `fulfilled` or `rejected`, and results come back in input order:

```ts
const results = await snap.decisions.batch(
  tickets.map((t) => ({ state: t, questions: { queue: q.choice("Queue?", ["billing", "tech"]) } })),
  {
    concurrency: 10, // default 8
    onProgress: ({ completed, total, failed }) => console.log(`${completed}/${total}, ${failed} failed`),
  },
);

for (const r of results) {
  if (r.status === "fulfilled") console.log(r.index, r.value.answers.queue.choice);
  else console.error(r.index, r.reason); // a SubQError subclass
}
```

When every state gets the same questions, `decisions.map()` is shorter:

```ts
const results = await snap.decisions.map(reviews, {
  spam: q.noul("Is this review spam?"),
  sentiment: q.choice("Sentiment?", ["negative", "neutral", "positive"]),
}, { concurrency: 10, model: "subq-snap-1.2" });
```

Each item is still retried on its own. Aborting with `signal` stops the whole batch.

## Models

```ts
const { data } = await snap.models.list();      // every model your key can call
const snaps = await snap.models.listSnapModels(); // only subq-snap-* models
const m = await snap.models.retrieve("subq-snap-1.2"); // Model | undefined
```

| Model ID | Notes |
| --- | --- |
| `subq-snap-1.2` | Current default decision model. |
| `subq-snap-latest` | Alias that always points at the newest Snap model. |
| `subq-snap-1.1`, `subq-snap-preview` | Retired November 11, 2026. Requests are routed to 1.2. The SDK logs a one-time warning when you use them. |

Constants are exported for autocomplete: `SNAP_MODELS.SNAP_1_2`, `SNAP_MODELS.SNAP_LATEST`, and `DEFAULT_MODEL`. The `model` field also accepts any string, so new models work without an SDK update.

## Configuration

```ts
const snap = new SubQSnap({
  apiKey: process.env.SUBQ_API_KEY,     // default: SUBQ_API_KEY env var
  baseURL: "https://api.subq.ai/v1",    // default: SUBQ_BASE_URL env var, then this
  defaultModel: "subq-snap-1.2",        // used when a request has no model
  timeout: 60_000,                      // per attempt, ms
  maxRetries: 2,                        // retries after the first attempt
  retryDelay: { initialDelay: 500, maxDelay: 8_000 },
  maxConcurrentRequests: 50,            // cap in-flight requests from this client
  validate: true,                       // check limits before sending
  warnOnDeprecatedModel: true,
  defaultHeaders: { "X-Request-Source": "billing-agent" },
  fetch: customFetch,                   // proxies, testing, older runtimes
  logger: myLogger,                     // { warn(msg) }, default console
  hooks: { onRequest, onResponse, onRetry },
  dangerouslyAllowBrowser: false,
});
```

| Option | Default | Description |
| --- | --- | --- |
| `apiKey` | `SUBQ_API_KEY` | Sent as `Authorization: Bearer <key>`. Throws `ConfigurationError` if missing. |
| `baseURL` | `SUBQ_BASE_URL` or `https://api.subq.ai/v1` | Trailing slashes are removed. |
| `defaultModel` | `subq-snap-1.2` | |
| `timeout` | `60000` | Per attempt, in ms. A timed-out attempt is retried. |
| `maxRetries` | `2` | Set to `0` to turn retries off. |
| `retryDelay` | `{ initialDelay: 500, maxDelay: 8000 }` | Exponential backoff with jitter. |
| `maxConcurrentRequests` | unlimited | Applies to every call made through the client, batches included. |
| `validate` | `true` | Client-side validation. See [Validation](#validation). |
| `warnOnDeprecatedModel` | `true` | |
| `defaultHeaders` | `{}` | |
| `fetch` | `globalThis.fetch` | |
| `logger` | `console` | |
| `hooks` | none | See [Hooks and logging](#hooks-and-logging). |
| `dangerouslyAllowBrowser` | `false` | See [Using it in the browser](#using-it-in-the-browser). |

`snap.withOptions({...})` returns a new client with some options changed, for example `snap.withOptions({ timeout: 5_000, maxRetries: 0 })` for a latency-sensitive path.

## Per-request options

Every method takes a final `options` argument:

```ts
const controller = new AbortController();

await snap.decide(request, {
  signal: controller.signal, // cancel the request and any pending retries
  timeout: 5_000,            // override the client timeout
  maxRetries: 0,             // override the client retries
  headers: { "X-Trace-Id": traceId },
  validate: false,           // skip local validation for this call
});
```

## Error handling

Every error is a subclass of `SubQError`:

```ts
import {
  SubQError, APIError,
  BadRequestError, AuthenticationError, InsufficientCreditsError, PermissionDeniedError,
  NotFoundError, UnprocessableEntityError, RateLimitError,
  InternalServerError, ServiceUnavailableError, OverloadedError,
  APIConnectionError, APITimeoutError, APIUserAbortError,
  RequestValidationError, ConfigurationError,
} from "subq-snap";

try {
  await snap.decide(request);
} catch (err) {
  if (err instanceof RequestValidationError) {
    console.error(err.issues);           // ["questions/queue/criteria: must have 2 to 255 options (got 1)"]
  } else if (err instanceof RateLimitError) {
    // still failing after retries: queue it for later
  } else if (err instanceof InsufficientCreditsError) {
    // top up credits in the console
  } else if (err instanceof APIError) {
    console.error(err.status, err.errorType, err.message, err.body);
  } else if (err instanceof APITimeoutError) {
    // took longer than `timeout` on every attempt
  } else {
    throw err;
  }
}
```

| Status | Class | Meaning | Retried |
| --- | --- | --- | --- |
| 400 | `BadRequestError` | Input over the token limit, or the model rejected the request | No |
| 401 | `AuthenticationError` | Missing or invalid API key | No |
| 402 | `InsufficientCreditsError` | Out of credits | No |
| 403 | `PermissionDeniedError` | Key can't use this model | No |
| 404 | `NotFoundError` | Unknown path | No |
| 422 | `UnprocessableEntityError` | Invalid body, bad or oversized image, or a model that isn't a decision model | No |
| 429 | `RateLimitError` | Organization limit reached, or the model is busy | Yes |
| 5xx | `InternalServerError` | Server error | Yes |
| 503 | `ServiceUnavailableError` | Temporarily unavailable | Yes |
| 529 | `OverloadedError` | Model overloaded | Yes |
| – | `APIConnectionError` | Network failure (DNS, TLS, reset) | Yes |
| – | `APITimeoutError` | Attempt exceeded `timeout` | Yes |
| – | `APIUserAbortError` | Your `AbortSignal` fired | No |
| – | `RequestValidationError` | Local validation failed, nothing was sent | No |
| – | `ConfigurationError` | Bad client setup | No |

`APIError` exposes `status`, `errorType` (the API's `detail.error_type`, for example `rate_limit_error`), `body`, `headers`, and `retryable`.

## Retries, timeouts, and rate limits

- **What gets retried:** 408, 409, 429, every 5xx (including 503 and 529), timeouts, and network errors. 4xx validation and auth errors fail immediately, as the API docs recommend. Fix them before resending.
- **Backoff:** exponential with jitter. The base delay is `initialDelay × 2^attempt`, capped at `maxDelay`, then randomized between 50% and 100% of that value. The SubQ API doesn't send `Retry-After` headers today, but the SDK honours them if they appear.
- **Default rate limits** for `subq-snap-1.2`, per organization (shared across all keys): 1,200 requests/min, 6M tokens/min, and 100 concurrent requests. Check the console's Organization page for your actual limits.
- **Staying under them:** set `maxConcurrentRequests` on a shared client (for example 50 to 90 if one service owns the quota), and use `batch()`/`map()` with a sensible `concurrency`.

## Validation

By default the SDK checks every request against the documented limits **before** sending it, and reports all problems at once:

| Rule | Limit |
| --- | --- |
| Questions per request | 1 to 128 |
| Question name length | 1 to 100 characters |
| Question `type` | `noul`, `choice`, or `score` |
| `noul` criteria | optional `{ true?: string, false?: string }` |
| `choice` options | 2 to 255, each a string or `null` |
| `score` levels | 2 to 10 strings |
| Images | ≤ 4; PNG, JPEG, or WebP; no `data:` prefix; ≤ 4 MiB each; ≤ 8 MiB total |
| Request body | ≤ 13 MiB |
| State | required and non-empty |

```ts
import { collectIssues, validateDecisionRequest } from "subq-snap";

collectIssues(request);          // string[]: empty when valid
validateDecisionRequest(request); // throws RequestValidationError
```

Turn validation off with `validate: false` on the client or per request, for example if the API raises a limit before the SDK is updated. Token limits are not checked locally, so the API reports those as `400`.

## Usage and cost

```ts
const res = await snap.decide(request);
res.usage; // { input_tokens: 477, output_tokens: 0 }

snap.usage;        // { requests: 12, inputTokens: 18_204, outputTokens: 0 }: totals for this client
snap.resetUsage();

import { estimateCost } from "subq-snap";
estimateCost(res.usage);        // USD at the default input rate ($0.04 / 1M tokens)
estimateCost(snap.usage, 0.05); // with your own rate
```

Only input tokens are billed. Prices change, so confirm current pricing on the [Models & pricing page](https://docs.subq.ai/using-the-api/models/).

## Hooks and logging

Hooks run on every HTTP attempt. Use them for logging, metrics, and tracing:

```ts
const snap = new SubQSnap({
  hooks: {
    onRequest: ({ method, url, attempt }) => log.debug({ method, url, attempt }, "subq request"),
    onResponse: ({ status, durationMs }) => metrics.histogram("subq.latency", durationMs, { status }),
    onRetry: ({ attempt, delayMs, error }) => log.warn(`retry #${attempt} in ${delayMs}ms: ${error.message}`),
  },
});
```

The `body` field of `onRequest` and `onResponse` holds the request body, which may include sensitive state, so be careful what you log.

## Calling other endpoints

`snap.request()` sends a request to any path under the base URL, with auth, timeouts, retries, and typed errors applied:

```ts
const data = await snap.request<{ object: string }>("GET", "/models");
```

## Using it in the browser

The constructor throws in a browser by default, because shipping your API key to a web page lets anyone use it. Call SubQ from your backend, a serverless function, or an edge worker instead. If you understand the risk (internal tools, prototypes, short-lived keys), opt in:

```ts
const snap = new SubQSnap({ apiKey, dangerouslyAllowBrowser: true });
```

The image helpers (`image.fromBlob`, `image.fromBytes`, and the rest) work in browsers either way.

## API reference

### `new SubQSnap(options?)`

| Member | Description |
| --- | --- |
| `decisions.create(req, opts?)` | `POST /systemone`. Returns `DecisionResponse<Q>`. |
| `decisions.batch(reqs, opts?)` | Bounded-concurrency batch. Returns `BatchResult<Q>[]`. |
| `decisions.map(states, questions, opts?)` | Batch of the same questions over many states. |
| `models.list(opts?)` | `GET /models`. |
| `models.retrieve(id, opts?)` | One model or `undefined`. |
| `models.listSnapModels(opts?)` | Snap models only. |
| `decide`, `ask`, `gate`, `classify`, `rate` | Convenience methods. See [above](#convenience-methods). |
| `usage` / `resetUsage()` | Token totals for this client. |
| `withOptions(overrides)` | A new client with some options changed. |
| `request(method, path, body?, opts?)` | Low-level request. |
| `baseURL`, `defaultModel`, `timeout`, `maxRetries`, `validate` | Read-only config. |

### Types

```ts
DecisionRequest<Q>   { model?, state, questions: Q, images? }
DecisionResponse<Q>  { model, answers: Answers<Q>, usage: Usage }
NoulQuestion         { type: "noul", instructions?, criteria?: { true?, false? } }
ChoiceQuestion<O>    { type: "choice", instructions?, criteria: Record<O, string | null> }
ScoreQuestion<L>     { type: "score", instructions?, criteria: L /* string[] */ }
NoulAnswer           { type: "noul", noul }
ChoiceAnswer<O>      { type: "choice", choice: O, probabilities: Record<O, number>, confidence }
ScoreAnswer          { type: "score", score, legend, probabilities, confidence }
ImageInput           { mediaType: "image/png" | "image/jpeg" | "image/webp", base64 }
Usage                { input_tokens, output_tokens }
Model / ModelList    OpenAI-style model list
AnswerFor<Q>, Answers<Q>  type-level mapping from questions to answers
```

### Other exports

`q` / `question`, `image`, `imageFromFile` and `readTextState` (from `subq-snap/node`), `detectImageType`, `decodedBase64Size`, `isSupportedImageType`, the answer helpers, `collectIssues`, `validateDecisionRequest`, `deprecatedReplacement`, `estimateCost`, `DEFAULT_INPUT_PRICE_PER_MILLION`, `SNAP_MODELS`, `DEFAULT_MODEL`, `DEPRECATED_MODELS`, `LIMITS`, `SUPPORTED_IMAGE_TYPES`, `DEFAULT_BASE_URL`, `SDK_VERSION`, and every error class.

## Recipes

**Agent guardrail: check a tool call before running it**

```ts
const { answer } = await snap.gate(
  { tool: call.name, args: call.arguments, goal: task.description },
  "Is this tool call safe to run without asking the user?",
  { criteria: { true: "Read-only, or only changes the project", false: "Destructive, external, or off-goal" } },
);
const verdict = gateDecision(answer, { yesAt: 0.85, noAt: 0.3 }); // run / block / ask the user
```

**Router: pick the model or agent that should handle a request**

```ts
const route = await snap.classify(userMessage, "Which specialist should answer?", {
  coder: "Programming, debugging, code review",
  researcher: "Needs web search or citations",
  writer: "Drafting or editing prose",
  smalltalk: null,
});
const handler = confidentChoice(route, 0.6) ?? "generalist";
```

**Moderation in one call**

```ts
const { answers } = await snap.decide({
  state: post,
  questions: {
    harassment: q.noul("Does it harass or threaten a person?"),
    spam: q.noul("Is it spam or a scam?"),
    nsfw: q.noul("Is it sexually explicit?"),
    severity: q.score("If it breaks a rule, how severe?", ["None", "Minor", "Major", "Critical"]),
  },
});
const flagged = [answers.harassment, answers.spam, answers.nsfw].some((a) => isYes(a, 0.7));
```

**Long-document review** (384K context: whole contracts, codebases, transcripts)

```ts
const contract = await readTextState("./msa.txt");
const { answers } = await snap.decide({
  state: contract,
  questions: {
    autoRenew: q.noul("Does the contract auto-renew?"),
    liability: q.choice("Liability cap?", { none: "Unlimited liability", fees: "Capped at fees paid", fixed: "A fixed amount" }),
    risk: q.score("Overall risk to us?", ["Low", "Medium", "High"]),
  },
});
```

More runnable examples are in [`examples/`](examples):

```bash
npx tsx examples/triage.ts
npx tsx examples/agent-gate.ts
npx tsx examples/batch-and-images.ts ./receipt.jpg
```

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # vitest, including type-level tests
npm run build       # ESM + CJS + .d.ts into dist/
```

The tests mock `fetch`, so they don't need an API key.

## Contributing

Contributions are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately, as described in [SECURITY.md](SECURITY.md). Release notes are in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). "SubQ" and "SubQ Snap" are trademarks of Subquadratic. This project is not affiliated with or endorsed by Subquadratic.
