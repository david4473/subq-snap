import type { Usage } from "./types.js";

/**
 * Input price in USD per million tokens for SubQ Snap 1.2, per the docs' Models &
 * pricing page at the time of writing. Output tokens are free. Prices change:
 * check https://docs.subq.ai and pass your own rate when it matters.
 */
export const DEFAULT_INPUT_PRICE_PER_MILLION = 0.04;

/** Estimated cost in USD of a request (or of `client.usage` totals). */
export function estimateCost(
  usage: Pick<Usage, "input_tokens"> | { inputTokens: number },
  inputPricePerMillion = DEFAULT_INPUT_PRICE_PER_MILLION,
): number {
  const tokens = "input_tokens" in usage ? usage.input_tokens : usage.inputTokens;
  return (tokens / 1_000_000) * inputPricePerMillion;
}
