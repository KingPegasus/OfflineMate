import { describe, expect, it } from "vitest";
import { shouldInterruptForRepetition } from "@/ai/llm-engine";
import { parseBoldSegments } from "@/utils/bold-segments";

// Found testing 0.15.0: LFM 2.5 350M wrote only "*" for over 4 minutes. Each "*****" became a bold "*",
// so drawing the text froze Chat, including Stop.
const STARS = `<|endoftext|><|startoftext|>${"*".repeat(400)}`;

describe("a looping reply without spaces", () => {
  it.each([
    ["asterisks", STARS],
    ["two characters", `Sure: ${"ab".repeat(80)}`],
    ["symbols and spaces", `Here it is: ${"| - ".repeat(50)}`],
    ["new lines", `List:\n${"-\n".repeat(150)}`],
  ])("is stopped: %s", (_name, text) => {
    expect(shouldInterruptForRepetition(text)).toBe(true);
  });

  it.each([
    ["a short line", `Here is the plan for tomorrow, with a line below it to write on.\n${"_".repeat(80)}`],
    ["a table", `| Day | Task | Time |\n|-----|------|------|\n${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
      .map((day, i) => `| ${day} | Task number ${i} | ${i + 8}:00 |`)
      .join("\n")}`],
    ["a long run earlier in the reply", `${"=".repeat(200)}\nHere's the recipe you asked for, step by step.`],
    ["a normal reply", "The sky looks blue because air scatters blue light more than red. ".concat(
      "At sunset, light passes through more air, so more of the blue is scattered away and you see red and orange.",
    )],
  ])("a normal reply isn't stopped: %s", (_name, text) => {
    expect(shouldInterruptForRepetition(text)).toBe(false);
  });
});

describe("bold text", () => {
  it("keeps a long run of asterisks in one piece", () => {
    expect(parseBoldSegments(STARS)).toEqual([{ text: STARS, bold: false }]);
  });

  it("still makes text bold", () => {
    expect(parseBoldSegments("Say **only yes** to my **first** question")).toEqual([
      { text: "Say ", bold: false },
      { text: "only yes", bold: true },
      { text: " to my ", bold: false },
      { text: "first", bold: true },
      { text: " question", bold: false },
    ]);
    expect(parseBoldSegments("***both***")).toEqual([
      { text: "*", bold: false },
      { text: "both", bold: true },
      { text: "*", bold: false },
    ]);
    expect(parseBoldSegments("2 * 3 ** 4")).toEqual([{ text: "2 * 3 ** 4", bold: false }]);
    expect(parseBoldSegments("")).toEqual([{ text: "", bold: false }]);
  });
});
