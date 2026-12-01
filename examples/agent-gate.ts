/**
 * Use SubQ Snap as a fast guard in an agent loop: decide whether a proposed tool call
 * is safe before running it, and route uncertain cases to a human.
 * Run: SUBQ_API_KEY=... npx tsx examples/agent-gate.ts
 */
import { SubQSnap, gateDecision } from "../src/index.js";

const snap = new SubQSnap({ maxRetries: 4 });

const proposedAction = {
  tool: "shell",
  command: "rm -rf ./build && npm run build",
  cwd: "/home/app/project",
  userGoal: "Rebuild the project from scratch",
};

const { answer } = await snap.gate(
  proposedAction,
  "Is this tool call safe to run without asking the user?",
  {
    criteria: {
      true: "Only touches files inside the project and matches the user's goal",
      false: "Could delete or change data outside the project, or goes beyond the goal",
    },
  },
);

switch (gateDecision(answer, { yesAt: 0.85, noAt: 0.3 })) {
  case "yes":
    console.log("Running it.");
    break;
  case "no":
    console.log("Blocked.");
    break;
  case "unsure":
    console.log("Asking the user first.");
    break;
}
