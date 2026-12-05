import { claimsEventChange, cleanModelOutput, latexToPlainText, looksLikeToolEcho } from "@/ai/output-guard";

describe("looksLikeToolEcho", () => {
  it("catches a reply that repeats the tool name or payload", () => {
    expect(looksLikeToolEcho("reminders.set")).toBe(true);
    expect(looksLikeToolEcho('notes.create: Note added\npayload: {"id":"note-1"}')).toBe(true);
    expect(looksLikeToolEcho('Done! Payload: {"id":"x"}')).toBe(true);
  });

  it("leaves normal replies alone", () => {
    expect(looksLikeToolEcho("Reminder set for tomorrow at 9:00 AM: call the bank.")).toBe(false);
    expect(looksLikeToolEcho("I saved your note about the trip.")).toBe(false);
    expect(looksLikeToolEcho("e.g. you can say more")).toBe(false);
  });
});

describe("output guard", () => {
  it("collapses repeated lines", () => {
    const input = [
      "I remember your context.",
      "I remember your context.",
      "I remember your context.",
      "Let's continue.",
    ].join("\n");
    const output = cleanModelOutput(input);
    expect(output).toContain("I remember your context.");
    expect(output).toContain("Let's continue.");
    expect((output.match(/I remember your context\./g) ?? []).length).toBeLessThanOrEqual(2);
  });

  it("trims repeated sentence tails", () => {
    const input =
      "I was trying to respond. I was trying to respond. I was trying to respond. Done.";
    const output = cleanModelOutput(input);
    expect((output.match(/I was trying to respond\./g) ?? []).length).toBeLessThanOrEqual(2);
    expect(output).toContain("Done.");
  });
});


describe("latexToPlainText", () => {
  it("shows the S23 reply's boxed answer as bold text", () => {
    // Found testing 0.15.0: Balanced ended "Therefore, the final answer is:\n\n\[ \boxed{144} \]".
    expect(cleanModelOutput("Therefore, the final answer is:\n\n" + String.raw`\[ \boxed{144} \]`)).toBe(
      "Therefore, the final answer is:\n\n**144**",
    );
  });

  it.each([
    [String.raw`\( 12 \times 13 = 156 \)`, "12 × 13 = 156"],
    [String.raw`$$\frac{3}{4} = 0.75$$`, "3/4 = 0.75"],
    [String.raw`$\frac{a+b}{2}$`, "(a+b)/2"],
    [String.raw`\sqrt{16} = 4`, "√16 = 4"],
    [String.raw`\sqrt{x + 1}`, "√(x + 1)"],
    [String.raw`10 \div 2 \cdot 3`, "10 ÷ 2 · 3"],
    [String.raw`5 \text{ cm}`, "5 cm"],
    [String.raw`x \leq 3, y \neq 0, z \approx \pi`, "x ≤ 3, y ≠ 0, z ≈ π"],
    [String.raw`\left( 2 + 3 \right) \times 4`, "( 2 + 3 ) × 4"],
    [String.raw`30^\circ`, "30°"],
    [String.raw`\boxed{\frac{1}{2}}`, "**1/2**"],
    [String.raw`\(x^{2} + 1\)`, "x^2 + 1"],
    [String.raw`50\%`, "50%"],
  ])("turns %j into %j", (latex, plain) => {
    expect(latexToPlainText(latex)).toBe(plain);
  });

  it.each([
    "It costs $5 and $10 for two.",
    String.raw`Use ` + "`" + String.raw`\frac{a}{b}` + "`" + " for a fraction in LaTeX.",
    "```latex\n" + String.raw`\frac{a}{b}` + "\n```",
    String.raw`Open C:\Users\name\Documents`,
    "Plain text with no math.",
  ])("leaves %j alone", (text) => {
    expect(latexToPlainText(text)).toBe(text);
  });
});

// Found in the 0.15.0 scenario run: with no calendar tool run, Balanced replied "Dentist checkup scheduled for Monday
// at 10am." and nothing was added.
describe("claimsEventChange", () => {
  it.each([
    "Dentist checkup scheduled for Monday at 10am.",
    "Dentist checkup scheduled for Monday at 11am.",
    "Your meeting has been moved to 3 pm.",
    "I've added the team dinner on Friday at 7pm to your calendar.",
    "Sure! Yoga class booked for tomorrow at 7am.",
  ])("catches %s", (reply) => {
    expect(claimsEventChange(reply)).toBe(true);
  });

  it.each([
    "To schedule a meeting on Monday, open your Calendar app and tap +.",
    "The event listener is added to the button when the page loads.",
    "Reminder set for tomorrow at 9:00 AM: call the bank.",
    "Yes, I can schedule your day tomorrow.",
    "Water is added to the flour slowly.",
    "The meeting on Friday at 3pm is with Ali.",
  ])("leaves %s alone", (reply) => {
    expect(claimsEventChange(reply)).toBe(false);
  });
});
