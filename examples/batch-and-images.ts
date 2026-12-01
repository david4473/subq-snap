/**
 * Classify many reviews concurrently, then check a receipt image.
 * Run: SUBQ_API_KEY=... npx tsx examples/batch-and-images.ts ./receipt.jpg
 */
import { SubQSnap, q, estimateCost, RateLimitError } from "../src/index.js";
import { imageFromFile } from "../src/node.js";

const snap = new SubQSnap({ maxConcurrentRequests: 20 });

// --- Batch ---------------------------------------------------------------
const reviews = [
  "Arrived broken, and support never replied.",
  "Exactly as described, fast shipping!",
  "BUY CHEAP WATCHES AT example.biz",
];

const results = await snap.decisions.map(
  reviews,
  {
    spam: q.noul("Is this review spam or an advert?"),
    sentiment: q.choice("Overall sentiment?", ["negative", "neutral", "positive"]),
  },
  { concurrency: 5, onProgress: (p) => console.log(`${p.completed}/${p.total}`) },
);

for (const r of results) {
  if (r.status === "fulfilled") {
    const { spam, sentiment } = r.value.answers;
    console.log(reviews[r.index], "->", sentiment.choice, spam.noul > 0.5 ? "(spam)" : "");
  } else if (r.reason instanceof RateLimitError) {
    console.warn("Rate limited on", r.index);
  } else {
    console.error("Failed", r.index, r.reason.message);
  }
}

// --- Images --------------------------------------------------------------
const path = process.argv[2];
if (path) {
  const res = await snap.decide({
    state: "Expense claim: team lunch, 4 people, claimed total $86.40",
    images: [await imageFromFile(path)],
    questions: {
      matches: q.noul("Does the receipt total match the claimed amount?"),
      category: q.choice("Expense category?", ["meals", "travel", "office", "other"]),
    },
  });
  console.log(res.answers);
}

console.log("Session usage:", snap.usage, `≈ $${estimateCost(snap.usage).toFixed(6)}`);
