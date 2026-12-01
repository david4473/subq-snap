export {
  SubQSnap,
  Decisions,
  Models,
  type SubQSnapOptions,
  type Hooks,
  type Logger,
  type RequestInfo,
  type ResponseInfo,
  type RetryInfo,
  type UsageTotals,
  type BatchOptions,
  type BatchResult,
  type ConvenienceOptions,
} from "./client.js";

export { q, question } from "./questions.js";
export { image, detectImageType, decodedBase64Size, isSupportedImageType } from "./images.js";
export { validateDecisionRequest, collectIssues, deprecatedReplacement } from "./validation.js";
export {
  isNoul,
  isChoice,
  isScore,
  isYes,
  gateDecision,
  rankChoices,
  confidentChoice,
  scoreLevel,
  mostLikelyLevel,
  normalizedScore,
} from "./answers.js";
export { estimateCost, DEFAULT_INPUT_PRICE_PER_MILLION } from "./pricing.js";

export {
  SubQError,
  APIError,
  BadRequestError,
  AuthenticationError,
  InsufficientCreditsError,
  PermissionDeniedError,
  NotFoundError,
  UnprocessableEntityError,
  RateLimitError,
  InternalServerError,
  ServiceUnavailableError,
  OverloadedError,
  APIConnectionError,
  APITimeoutError,
  APIUserAbortError,
  RequestValidationError,
  ConfigurationError,
} from "./errors.js";

export {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  SNAP_MODELS,
  DEPRECATED_MODELS,
  LIMITS,
  SUPPORTED_IMAGE_TYPES,
  SDK_VERSION,
  type SnapModel,
  type KnownSnapModel,
} from "./constants.js";

export type * from "./types.js";

export { SubQSnap as default } from "./client.js";
