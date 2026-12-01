import type { ChoiceQuestion, NoulQuestion, ScoreQuestion } from "./types.js";

/**
 * Typed builders for SubQ Snap questions. Using them keeps option and level names
 * as literal types, so answers come back fully typed.
 *
 * @example
 * const questions = {
 *   escalate: q.noul("Should this ticket be escalated to a human?"),
 *   queue: q.choice("Which queue should handle it?", { billing: null, tech: "Bugs and outages" }),
 *   urgency: q.score("How urgent is it?", ["Low", "Medium", "High"]),
 * };
 */
export const q = {
  /**
   * A yes/no gate. The answer is the probability of "yes".
   * @param instructions The question.
   * @param criteria Optional descriptions of what counts as true / false.
   */
  noul(instructions: string, criteria?: { true?: string; false?: string }): NoulQuestion {
    return criteria ? { type: "noul", instructions, criteria } : { type: "noul", instructions };
  },

  /**
   * Pick one option. Pass an object of option name to description (or `null`),
   * or a plain array of option names.
   */
  choice<const O extends string>(
    instructions: string,
    options: Readonly<Record<O, string | null>> | readonly O[],
  ): ChoiceQuestion<O> {
    const criteria = Array.isArray(options)
      ? (Object.fromEntries((options as readonly O[]).map((o) => [o, null])) as Record<O, null>)
      : (options as Readonly<Record<O, string | null>>);
    return { type: "choice", instructions, criteria };
  },

  /**
   * An ordered scale, lowest level first (2 to 10 levels).
   */
  score<const L extends readonly string[]>(instructions: string, levels: L): ScoreQuestion<L> {
    return { type: "score", instructions, criteria: levels };
  },
} as const;

/** Alias of {@link q}. */
export const question = q;
