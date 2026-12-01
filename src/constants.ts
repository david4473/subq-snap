/** Default base URL of the SubQ API. */
export const DEFAULT_BASE_URL = "https://api.subq.ai/v1";

/** Path of the Decisions API (SubQ Snap) relative to the base URL. */
export const DECISIONS_PATH = "/systemone";

/** Path of the Models API relative to the base URL. */
export const MODELS_PATH = "/models";

/** Known SubQ Snap model IDs. Any string is accepted, these are for autocomplete. */
export const SNAP_MODELS = {
  /** SubQ Snap 1.2, the current default decision model. */
  SNAP_1_2: "subq-snap-1.2",
  /** Alias that always points at the newest SubQ Snap model. */
  SNAP_LATEST: "subq-snap-latest",
} as const;

export type KnownSnapModel = (typeof SNAP_MODELS)[keyof typeof SNAP_MODELS];

/** Model ID type: known IDs get autocomplete, any other string is still allowed. */
// eslint-disable-next-line @typescript-eslint/ban-types
export type SnapModel = KnownSnapModel | (string & {});

/** The model used when neither the request nor the client sets one. */
export const DEFAULT_MODEL: KnownSnapModel = SNAP_MODELS.SNAP_1_2;

/**
 * Retired model IDs and the model the API now routes them to.
 * Requests to these IDs still work but are served by the replacement.
 */
export const DEPRECATED_MODELS: Readonly<Record<string, string>> = {
  "subq-snap-1.1": "subq-snap-1.2",
  "subq-snap-preview": "subq-snap-1.2",
};

/** Documented request limits of the Decisions API. */
export const LIMITS = {
  /** Max context window in tokens (384K). */
  CONTEXT_TOKENS: 393_216,
  MIN_QUESTIONS: 1,
  MAX_QUESTIONS: 128,
  MAX_QUESTION_NAME_LENGTH: 100,
  MIN_CHOICE_OPTIONS: 2,
  MAX_CHOICE_OPTIONS: 255,
  MIN_SCORE_LEVELS: 2,
  MAX_SCORE_LEVELS: 10,
  MAX_IMAGES: 4,
  /** Max decoded bytes per image (4 MiB). */
  MAX_IMAGE_BYTES: 4 * 1024 * 1024,
  /** Max decoded bytes across all images (8 MiB). */
  MAX_TOTAL_IMAGE_BYTES: 8 * 1024 * 1024,
  /** Max size of the whole JSON request body (13 MiB). */
  MAX_BODY_BYTES: 13 * 1024 * 1024,
} as const;

/** Image media types accepted by the Decisions API. */
export const SUPPORTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const SDK_VERSION = "0.1.0";
