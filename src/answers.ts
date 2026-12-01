import type { Answer, ChoiceAnswer, NoulAnswer, ScoreAnswer } from "./types.js";

/** Type guard for yes/no answers. */
export function isNoul(answer: Answer): answer is NoulAnswer {
  return answer.type === "noul";
}

/** Type guard for choice answers. */
export function isChoice(answer: Answer): answer is ChoiceAnswer {
  return answer.type === "choice";
}

/** Type guard for score answers. */
export function isScore(answer: Answer): answer is ScoreAnswer {
  return answer.type === "score";
}

/**
 * Turn a yes/no probability into a boolean.
 * @param threshold Probability at or above which the answer counts as yes. Default 0.5.
 */
export function isYes(answer: NoulAnswer, threshold = 0.5): boolean {
  return answer.noul >= threshold;
}

/**
 * Three-way decision for a gate: `"yes"` at or above `yesAt`, `"no"` at or below `noAt`,
 * and `"unsure"` in between (route those to a human or a bigger model).
 */
export function gateDecision(
  answer: NoulAnswer,
  { yesAt = 0.8, noAt = 0.2 }: { yesAt?: number; noAt?: number } = {},
): "yes" | "no" | "unsure" {
  if (answer.noul >= yesAt) return "yes";
  if (answer.noul <= noAt) return "no";
  return "unsure";
}

/** Options of a choice answer sorted by probability, highest first. */
export function rankChoices<O extends string>(
  answer: ChoiceAnswer<O>,
  limit?: number,
): Array<{ option: O; probability: number }> {
  const ranked = (Object.entries(answer.probabilities) as Array<[O, number]>)
    .map(([option, probability]) => ({ option, probability }))
    .sort((a, b) => b.probability - a.probability);
  return limit === undefined ? ranked : ranked.slice(0, limit);
}

/**
 * The chosen option, or `undefined` when the model's confidence is under `minConfidence`.
 */
export function confidentChoice<O extends string>(answer: ChoiceAnswer<O>, minConfidence: number): O | undefined {
  return answer.confidence >= minConfidence ? answer.choice : undefined;
}

/** The nearest whole level of a score answer: its index and its label. */
export function scoreLevel(answer: ScoreAnswer): { index: number; label: string | undefined } {
  const max = Math.max(0, Object.keys(answer.legend).length - 1);
  const index = Math.min(max, Math.max(0, Math.round(answer.score)));
  return { index, label: answer.legend[String(index)] };
}

/** The single most probable level of a score answer (the mode, not the weighted mean). */
export function mostLikelyLevel(answer: ScoreAnswer): { index: number; label: string | undefined; probability: number } {
  let best = { index: 0, probability: -1 };
  for (const [k, p] of Object.entries(answer.probabilities)) {
    if (p > best.probability) best = { index: Number(k), probability: p };
  }
  return { ...best, label: answer.legend[String(best.index)] };
}

/** Score scaled to 0..1, handy for thresholds that don't depend on the number of levels. */
export function normalizedScore(answer: ScoreAnswer): number {
  const max = Object.keys(answer.legend).length - 1;
  return max > 0 ? answer.score / max : 0;
}
