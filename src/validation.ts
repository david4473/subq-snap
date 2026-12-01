import { DEPRECATED_MODELS, LIMITS } from "./constants.js";
import { RequestValidationError } from "./errors.js";
import { decodedBase64Size, isSupportedImageType } from "./images.js";
import type { DecisionRequest, Questions } from "./types.js";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Check a decision request against the documented API limits.
 * Returns the list of problems (empty when the request is valid).
 */
export function collectIssues(request: DecisionRequest<Questions>): string[] {
  const issues: string[] = [];

  if (request.model !== undefined && (typeof request.model !== "string" || request.model.length === 0)) {
    issues.push("model: must be a non-empty string");
  }

  const state = request.state as unknown;
  if (state === undefined || state === null) {
    issues.push("state: is required");
  } else if (typeof state !== "string" && typeof state !== "object") {
    issues.push("state: must be a string, object or array");
  } else if (typeof state === "string" && state.trim().length === 0) {
    issues.push("state: must not be empty");
  }

  const questions = request.questions as unknown;
  if (!isPlainObject(questions)) {
    issues.push("questions: must be an object of name -> question");
  } else {
    const names = Object.keys(questions);
    if (names.length < LIMITS.MIN_QUESTIONS || names.length > LIMITS.MAX_QUESTIONS) {
      issues.push(`questions: must have ${LIMITS.MIN_QUESTIONS} to ${LIMITS.MAX_QUESTIONS} entries (got ${names.length})`);
    }
    for (const name of names) {
      const path = `questions/${name}`;
      if (name.length === 0 || name.length > LIMITS.MAX_QUESTION_NAME_LENGTH) {
        issues.push(`${path}: name must be 1 to ${LIMITS.MAX_QUESTION_NAME_LENGTH} characters`);
      }
      const qn = questions[name];
      if (!isPlainObject(qn)) {
        issues.push(`${path}: must be an object`);
        continue;
      }
      if (qn.instructions !== undefined && typeof qn.instructions !== "string") {
        issues.push(`${path}/instructions: must be a string`);
      }
      switch (qn.type) {
        case "noul": {
          const c = qn.criteria;
          if (c !== undefined) {
            if (!isPlainObject(c)) issues.push(`${path}/criteria: must be an object with optional "true"/"false"`);
            else {
              for (const k of Object.keys(c)) {
                if (k !== "true" && k !== "false") issues.push(`${path}/criteria: unknown key "${k}"`);
                else if (typeof c[k] !== "string") issues.push(`${path}/criteria/${k}: must be a string`);
              }
            }
          }
          break;
        }
        case "choice": {
          const c = qn.criteria;
          if (!isPlainObject(c)) {
            issues.push(`${path}: choice questions need "criteria" (an object of option -> description | null)`);
            break;
          }
          const options = Object.keys(c);
          if (options.length < LIMITS.MIN_CHOICE_OPTIONS || options.length > LIMITS.MAX_CHOICE_OPTIONS) {
            issues.push(
              `${path}/criteria: must have ${LIMITS.MIN_CHOICE_OPTIONS} to ${LIMITS.MAX_CHOICE_OPTIONS} options (got ${options.length})`,
            );
          }
          for (const o of options) {
            if (c[o] !== null && typeof c[o] !== "string") {
              issues.push(`${path}/criteria/${o}: must be a string or null`);
            }
          }
          break;
        }
        case "score": {
          const c = qn.criteria;
          if (!Array.isArray(c)) {
            issues.push(`${path}: score questions need "criteria" (an array of levels, lowest first)`);
            break;
          }
          if (c.length < LIMITS.MIN_SCORE_LEVELS || c.length > LIMITS.MAX_SCORE_LEVELS) {
            issues.push(
              `${path}/criteria: must have ${LIMITS.MIN_SCORE_LEVELS} to ${LIMITS.MAX_SCORE_LEVELS} levels (got ${c.length})`,
            );
          }
          c.forEach((lvl, i) => {
            if (typeof lvl !== "string") issues.push(`${path}/criteria/${i}: must be a string`);
          });
          break;
        }
        default:
          issues.push(`${path}/type: must be "noul", "choice" or "score"`);
      }
    }
  }

  if (request.images !== undefined) {
    if (!Array.isArray(request.images)) {
      issues.push("images: must be an array");
    } else {
      if (request.images.length > LIMITS.MAX_IMAGES) {
        issues.push(`images: at most ${LIMITS.MAX_IMAGES} images (got ${request.images.length})`);
      }
      let total = 0;
      request.images.forEach((img, i) => {
        const path = `images/${i}`;
        if (!isPlainObject(img)) {
          issues.push(`${path}: must be { mediaType, base64 }`);
          return;
        }
        if (typeof img.mediaType !== "string" || !isSupportedImageType(img.mediaType)) {
          issues.push(`${path}/mediaType: must be image/png, image/jpeg or image/webp`);
        }
        if (typeof img.base64 !== "string" || img.base64.length === 0) {
          issues.push(`${path}/base64: must be a non-empty base64 string`);
          return;
        }
        if (img.base64.startsWith("data:")) {
          issues.push(`${path}/base64: remove the "data:" prefix (or build it with image.fromBase64())`);
        }
        const size = decodedBase64Size(img.base64);
        total += size;
        if (size > LIMITS.MAX_IMAGE_BYTES) issues.push(`${path}: image over 4 MiB`);
      });
      if (total > LIMITS.MAX_TOTAL_IMAGE_BYTES) issues.push("images: total decoded size over 8 MiB");
    }
  }

  return issues;
}

/** Throw a {@link RequestValidationError} listing every problem, if any. */
export function validateDecisionRequest(request: DecisionRequest<Questions>): void {
  const issues = collectIssues(request);
  if (issues.length > 0) throw new RequestValidationError(issues);
}

/** The model a deprecated ID now routes to, or `undefined` if the ID is current. */
export function deprecatedReplacement(model: string): string | undefined {
  return DEPRECATED_MODELS[model];
}
