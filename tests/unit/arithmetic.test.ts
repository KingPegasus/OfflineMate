import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerArithmetic } from "@/utils/arithmetic";
import { routeIntent } from "@/ai/intent-router";

describe("answerArithmetic", () => {
  it.each([
    // Found testing 0.15.0 on a Galaxy S23: Balanced wrote "\[ \boxed{144} \]", or never gave the number.
    ["What is 12 x13 - 12", "12 × 13 - 12 = 144"],
    ["what is 12 x13 - 12?", "12 × 13 - 12 = 144"],
    ["12*13-12", "12 × 13 - 12 = 144"],
    ["What's 144 / 12", "144 ÷ 12 = 12"],
    ["whats 7 × 8", "7 × 8 = 56"],
    ["Calculate (3+4) x 2", "(3 + 4) × 2 = 14"],
    ["Can you calculate 2^10 please", "2 ^ 10 = 1024"],
    ["How much is 15% of 80?", "15% of 80 = 12"],
    ["what is 20 percent of 50", "20% of 50 = 10"],
    ["What is 144 divided by 12", "144 ÷ 12 = 12"],
    ["What is 6 times 7", "6 × 7 = 42"],
    ["5 plus 3 minus 2", "5 + 3 - 2 = 6"],
    ["What is 0.1 + 0.2", "0.1 + 0.2 = 0.3"],
    ["What is 10 / 4", "10 ÷ 4 = 2.5"],
    ["What is -5 + 3", "-5 + 3 = -2"],
    ["What is 1,000 x 3", "1000 × 3 = 3000"],
    ["2 + 3 * 4 =", "2 + 3 × 4 = 14"],
    ["What is 2 ** 3", "2 ^ 3 = 8"],
    ["What is 50/50", "50 ÷ 50 = 1"],
  ])("answers %j", (message, answer) => {
    expect(answerArithmetic(message)).toBe(answer);
  });

  it("explains dividing by zero", () => {
    expect(answerArithmetic("What is 5 / 0")).toBe("You can't divide by zero.");
    expect(answerArithmetic("What is 5 / (2 - 2)")).toBe("You can't divide by zero.");
  });

  it.each([
    "What is 2x + 3?",
    "Solve 2x + 3 = 7",
    "What is 12 Angry Men about?",
    "What is 9/11?",
    "What is 24/7",
    "What is 12",
    "What is 12/25/2026",
    "What is 2026-12-04",
    "Call 555-123-4567",
    "What is 0.15.0",
    "If I buy 3 apples at 2 dollars each, how much do I pay?",
    "Remind me in 5 minutes",
    "What is x * 3",
    "What is (2 + 3",
    "What is 3 +",
    "What is 10^100",
    "",
    "Write a poem about 2 + 2",
  ])("leaves %j to the model", (message) => {
    expect(answerArithmetic(message)).toBeNull();
  });

  it("is used in Chat before the model, not for photos", () => {
    const hook = readFileSync("src/hooks/useLLMChat.ts", "utf8").replace(/\s+/g, " ");
    expect(hook).toContain('const sumAnswer = imageUri || intent === "datetime" ? null : answerArithmetic(cleaned);');
    expect(routeIntent("What is 12 x13 - 12")).toBe("direct");
  });
});
