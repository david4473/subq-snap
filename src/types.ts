import type { SnapModel, SUPPORTED_IMAGE_TYPES } from "./constants.js";

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

/** The three question types SubQ Snap answers. */
export type QuestionType = "noul" | "choice" | "score";

/**
 * A yes/no gate. The answer is the probability (0..1) that the answer is "yes" (true).
 */
export interface NoulQuestion {
  type: "noul";
  /** The question, in plain language. */
  instructions?: string;
  /** Optional descriptions of what counts as true and false. */
  criteria?: { true?: string; false?: string };
}

/**
 * Pick one of 2 to 255 named options. Each option maps to a description, or `null`
 * when the option name speaks for itself.
 */
export interface ChoiceQuestion<O extends string = string> {
  type: "choice";
  instructions?: string;
  criteria: Readonly<Record<O, string | null>>;
}

/**
 * An ordered scale of 2 to 10 levels, lowest first. The answer is a
 * probability-weighted score between 0 and (levels - 1).
 */
export interface ScoreQuestion<L extends readonly string[] = readonly string[]> {
  type: "score";
  instructions?: string;
  criteria: L;
}

export type Question = NoulQuestion | ChoiceQuestion<string> | ScoreQuestion;

/** A map of question name (max 100 chars) to question. 1 to 128 entries. */
export type Questions = Readonly<Record<string, Question>>;

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

export interface NoulAnswer {
  type: "noul";
  /** Probability (0..1) that the answer is yes. */
  noul: number;
}

export interface ChoiceAnswer<O extends string = string> {
  type: "choice";
  /** The most likely option. */
  choice: O;
  /** Probability of every option. */
  probabilities: Record<O, number>;
  /** Model confidence in the decision (0..1). */
  confidence: number;
}

export interface ScoreAnswer {
  type: "score";
  /** Probability-weighted score from 0 to (levels - 1). May be fractional. */
  score: number;
  /** Level index (as a string) to level description, e.g. `{ "0": "Low", "1": "High" }`. */
  legend: Record<string, string>;
  /** Probability of each level index. */
  probabilities: Record<string, number>;
  confidence: number;
}

export type Answer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

/** Maps a question type to the answer type it produces. */
export type AnswerFor<Q> = Q extends { type: "noul" }
  ? NoulAnswer
  : Q extends { type: "choice"; criteria: infer C }
    ? ChoiceAnswer<Extract<keyof C, string>>
    : Q extends { type: "score" }
      ? ScoreAnswer
      : Answer;

/** Answers keyed by the same names as the questions, each typed from its question. */
export type Answers<Q extends Questions> = { -readonly [K in keyof Q]: AnswerFor<Q[K]> };

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

export type ImageMediaType = (typeof SUPPORTED_IMAGE_TYPES)[number];

export interface ImageInput {
  mediaType: ImageMediaType;
  /** Raw base64 (no `data:` prefix). */
  base64: string;
}

// ---------------------------------------------------------------------------
// Requests and responses
// ---------------------------------------------------------------------------

/** Anything JSON-serialisable. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue | undefined };

/** The state the model evaluates: text, an object, or an array. */
export type DecisionState = string | Record<string, unknown> | unknown[];

export interface DecisionRequest<Q extends Questions = Questions> {
  /** Model ID. Defaults to the client's `defaultModel` (`subq-snap-1.2`). */
  model?: SnapModel;
  /** The text, object or array to evaluate. */
  state: DecisionState;
  /** Questions to answer, keyed by name. */
  questions: Q;
  /** Up to 4 images (PNG, JPEG or WebP). */
  images?: ImageInput[];
}

export interface Usage {
  input_tokens: number;
  /** Always 0: SubQ Snap output tokens are free. */
  output_tokens: number;
}

export interface DecisionResponse<Q extends Questions = Questions> {
  model: string;
  answers: Answers<Q>;
  usage: Usage;
}

export interface Model {
  id: string;
  name: string;
  object: "model";
  created: number;
  owned_by: string;
}

export interface ModelList {
  object: "list";
  data: Model[];
}

/** Error body returned by the API. */
export interface APIErrorBody {
  detail?: {
    error_type?: string;
    message?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Request options
// ---------------------------------------------------------------------------

export interface RequestOptions {
  /** Abort the request (and any pending retries). */
  signal?: AbortSignal;
  /** Per-request timeout in ms. Overrides the client's `timeout`. */
  timeout?: number;
  /** Per-request retry count. Overrides the client's `maxRetries`. */
  maxRetries?: number;
  /** Extra headers for this request. */
  headers?: Record<string, string>;
  /** Run client-side validation before sending. Overrides the client's `validate`. */
  validate?: boolean;
}
