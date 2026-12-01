/**
 * Patient-message triage: one request, three typed decisions.
 * Run: SUBQ_API_KEY=... npx tsx examples/triage.ts
 */
import { SubQSnap, q, gateDecision, scoreLevel, rankChoices } from "../src/index.js";

const snap = new SubQSnap();

const message =
  "Hi, I've had a headache for three days and today my vision is blurry in one eye. Should I come in?";

const res = await snap.decide({
  state: message,
  questions: {
    escalate: q.noul("Should a nurse review this message today?", {
      true: "Symptoms could be serious or are getting worse",
      false: "Routine question with no warning signs",
    }),
    queue: q.choice("Which team should handle the message?", {
      nurse_line: "Clinical symptoms that need assessment",
      primary_care: "Appointments and ongoing care",
      pharmacy: "Prescriptions and refills",
      front_desk: null,
    }),
    acuity: q.score("How soon does the patient need to be seen?", [
      "Within a week",
      "Within a day",
      "Within an hour",
    ]),
  },
});

const { escalate, queue, acuity } = res.answers;
console.log("Escalate:", gateDecision(escalate), `(p=${escalate.noul.toFixed(2)})`);
console.log("Queue:", queue.choice, rankChoices(queue, 2)); // queue.choice is typed as the 4 option names
console.log("Acuity:", scoreLevel(acuity).label, `(score ${acuity.score.toFixed(2)})`);
console.log("Tokens:", res.usage.input_tokens);
