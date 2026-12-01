// Smoke test for the built package (dist/). Needs no dev dependencies, so it can
// run on every Node version the SDK supports, including ones the build tools don't.
// Usage: npm run build && node scripts/smoke.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const esm = await import("../dist/index.js");
const esmNode = await import("../dist/node.js");
const cjs = require("../dist/index.cjs");
const cjsNode = require("../dist/node.cjs");

assert.equal(typeof esmNode.imageFromFile, "function");
assert.equal(typeof cjsNode.imageFromFile, "function");

for (const [label, sdk] of [["esm", esm], ["cjs", cjs]]) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(
      JSON.stringify({
        model: "subq-snap-1.2",
        answers: { answer: { type: "noul", noul: 0.9 } },
        usage: { input_tokens: 3, output_tokens: 0 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const snap = new sdk.SubQSnap({ apiKey: "k", fetch });
  const { pass } = await snap.gate("buy now!!!", "Is this spam?");
  assert.equal(pass, true, `${label}: gate`);
  assert.equal(calls[0].url, "https://api.subq.ai/v1/systemone", `${label}: url`);
  assert.throws(() => sdk.validateDecisionRequest({ state: "x", questions: {} }), sdk.RequestValidationError);
  console.log(`${label} ok`);
}

console.log(`smoke test passed on Node ${process.version}`);
