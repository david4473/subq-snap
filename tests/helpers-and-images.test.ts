import { describe, expect, it } from "vitest";
import { writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LIMITS,
  RequestValidationError,
  collectIssues,
  confidentChoice,
  decodedBase64Size,
  estimateCost,
  gateDecision,
  image,
  isYes,
  mostLikelyLevel,
  normalizedScore,
  q,
  rankChoices,
  scoreLevel,
} from "../src/index.js";
import { imageFromFile } from "../src/node.js";
import { sampleResponse } from "./helpers.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe("image helpers", () => {
  it("detects types from bytes", () => {
    expect(image.fromBytes(PNG).mediaType).toBe("image/png");
    expect(image.fromBytes(JPEG).mediaType).toBe("image/jpeg");
    expect(image.fromBytes(WEBP.buffer).mediaType).toBe("image/webp");
  });

  it("strips data URLs", () => {
    const b64 = Buffer.from(PNG).toString("base64");
    const img = image.fromBase64(`data:image/png;base64,${b64}`);
    expect(img).toEqual({ mediaType: "image/png", base64: b64 });
  });

  it("sniffs raw base64 and normalises image/jpg", () => {
    expect(image.fromBase64(Buffer.from(JPEG).toString("base64")).mediaType).toBe("image/jpeg");
    expect(image.fromBase64("AAAA", "image/jpg").mediaType).toBe("image/jpeg");
  });

  it("rejects unsupported types and oversized images", () => {
    expect(() => image.fromBytes(new Uint8Array([1, 2, 3]), "image/gif")).toThrow(RequestValidationError);
    expect(() => image.fromBytes(new Uint8Array([1, 2, 3]))).toThrow(/could not detect/);
    const big = new Uint8Array(LIMITS.MAX_IMAGE_BYTES + 1);
    big.set(PNG);
    expect(() => image.fromBytes(big)).toThrow(/4 MiB/);
  });

  it("reads from a Blob", async () => {
    const img = await image.fromBlob(new Blob([JPEG], { type: "image/jpeg" }));
    expect(img.mediaType).toBe("image/jpeg");
  });

  it("reads from disk (subq-snap/node)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "subq-snap-"));
    const file = join(dir, "pic.webp");
    await writeFile(file, WEBP);
    expect((await imageFromFile(file)).mediaType).toBe("image/webp");
  });

  it("computes decoded base64 size", () => {
    expect(decodedBase64Size(Buffer.from("hello").toString("base64"))).toBe(5);
    expect(decodedBase64Size(Buffer.from("hell").toString("base64"))).toBe(4);
  });
});

describe("collectIssues", () => {
  it("accepts a valid request", () => {
    expect(
      collectIssues({
        state: "x",
        questions: { a: q.noul("?", { true: "yes", false: "no" }), b: q.choice("?", ["x", "y"]), c: q.score("?", ["lo", "hi"]) },
        images: [{ mediaType: "image/png", base64: "AAAA" }],
      }),
    ).toEqual([]);
  });

  it("reports every problem", () => {
    const issues = collectIssues({
      state: "",
      questions: {
        ["n".repeat(101)]: q.noul("?"),
        choice: { type: "choice", criteria: { one: null } },
        score: { type: "score", criteria: ["only"] },
        // @ts-expect-error unknown type
        weird: { type: "rank" },
      },
      images: Array.from({ length: 5 }, () => ({ mediaType: "image/gif" as "image/png", base64: "data:x" })),
    });
    expect(issues.join("\n")).toMatch(/state: must not be empty/);
    expect(issues.join("\n")).toMatch(/name must be 1 to 100/);
    expect(issues.join("\n")).toMatch(/2 to 255 options/);
    expect(issues.join("\n")).toMatch(/2 to 10 levels/);
    expect(issues.join("\n")).toMatch(/weird\/type/);
    expect(issues.join("\n")).toMatch(/at most 4 images/);
    expect(issues.join("\n")).toMatch(/mediaType/);
    expect(issues.join("\n")).toMatch(/data:/);
  });

  it("enforces question count", () => {
    expect(collectIssues({ state: "x", questions: {} })[0]).toMatch(/1 to 128/);
    const many = Object.fromEntries(Array.from({ length: 129 }, (_, i) => [`q${i}`, q.noul("?")]));
    expect(collectIssues({ state: "x", questions: many })[0]).toMatch(/got 129/);
  });
});

describe("answer helpers", () => {
  const { escalate, queue, acuity } = sampleResponse.answers as {
    escalate: { type: "noul"; noul: number };
    queue: { type: "choice"; choice: string; probabilities: Record<string, number>; confidence: number };
    acuity: { type: "score"; score: number; legend: Record<string, string>; probabilities: Record<string, number>; confidence: number };
  };

  it("noul helpers", () => {
    expect(isYes(escalate)).toBe(true);
    expect(isYes(escalate, 0.95)).toBe(false);
    expect(gateDecision(escalate)).toBe("yes");
    expect(gateDecision({ type: "noul", noul: 0.5 })).toBe("unsure");
    expect(gateDecision({ type: "noul", noul: 0.1 })).toBe("no");
  });

  it("choice helpers", () => {
    expect(rankChoices(queue, 2).map((r) => r.option)).toEqual(["nurse_line", "primary_care"]);
    expect(confidentChoice(queue, 0.8)).toBe("nurse_line");
    expect(confidentChoice(queue, 0.9)).toBeUndefined();
  });

  it("score helpers", () => {
    expect(scoreLevel(acuity)).toEqual({ index: 2, label: "Within an hour" });
    expect(mostLikelyLevel(acuity)).toEqual({ index: 2, label: "Within an hour", probability: 0.88 });
    expect(normalizedScore(acuity)).toBeCloseTo(0.93);
  });

  it("estimateCost", () => {
    expect(estimateCost({ input_tokens: 1_000_000 })).toBeCloseTo(0.04);
    expect(estimateCost({ inputTokens: 500_000 }, 0.05)).toBeCloseTo(0.025);
  });
});
