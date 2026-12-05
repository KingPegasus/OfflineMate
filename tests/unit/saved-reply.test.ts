import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPrompt } from "@/ai/prompt-builder";
import { routeIntent } from "@/ai/intent-router";
import { asksAboutSaved, canReplyWhenNothingFound, replyWhenNothingFound } from "@/context/saved-reply";

const db = vi.hoisted(() => ({ getAllSync: vi.fn((): unknown[] => []) }));
vi.mock("@/db/database", () => ({ getDb: () => db }));

beforeEach(() => {
  db.getAllSync.mockReset();
  db.getAllSync.mockReturnValue([]);
});

describe("note questions when the search by meaning finds nothing", () => {
  it("says so itself, without the model", () => {
    const question = "What did I save about my passport?";
    expect(routeIntent(question)).toBe("context");
    expect(canReplyWhenNothingFound(question)).toBe(true);
    expect(replyWhenNothingFound(question, [])).toEqual({
      text: 'I couldn\'t find a saved note that mentions "passport".',
      found: false,
    });
  });

  it("uses notes with the same words", () => {
    db.getAllSync.mockReturnValue([{ id: "1", title: "Passport", content: "Passport expires in June" }]);
    expect(replyWhenNothingFound("What did I save about my passport?", [])).toEqual({
      text: '1 saved note mentions "passport":\n- Passport expires in June',
      found: true,
    });
  });

  it("uses a saved memory first", () => {
    const reply = replyWhenNothingFound("What did I save about my sister's birthday?", [
      "my sister's birthday is 4 May",
    ]);
    expect(reply).toEqual({ text: "You asked me to remember that your sister's birthday is 4 May.", found: true });
    expect(db.getAllSync).not.toHaveBeenCalled();
  });

  it("doesn't count part of a word, or only some of the words, as a match", () => {
    db.getAllSync.mockReturnValue([
      { id: "1", title: "renew library card", content: "renew library card" },
      { id: "2", title: "new shoes", content: "new shoes" },
    ]);
    expect(replyWhenNothingFound("What did I save about my new car?", [])).toEqual({
      text: 'I couldn\'t find a saved note that mentions "new", "car".',
      found: false,
    });
  });

  it("answers only questions about what was saved", () => {
    for (const q of [
      "What did I save about my new car?",
      "Have I saved anything about Paris?",
      "Summarize my notes about Paris",
      "What do my notes say about rent?",
    ]) {
      expect(canReplyWhenNothingFound(q), q).toBe(true);
    }
    for (const q of [
      "How many saved notes do I have?",
      "How do I delete my notes?",
      "Are my notes private?",
      "Summarize the story",
    ]) {
      expect(canReplyWhenNothingFound(q), q).toBe(false);
    }
  });

  it("leaves questions without keywords to the model", () => {
    expect(replyWhenNothingFound("Summarize my notes", [])).toBeNull();
  });
});

describe("the hint for the remaining note questions", () => {
  it("has nothing that looks wrong if the model repeats it", () => {
    const [system] = buildPrompt({ tier: "standard", messages: [], contextLookupEmpty: true });
    expect(system.content).not.toMatch(/generic|unrelated/i);
    expect(system.content).toContain("no saved notes matched");
  });
});

// Found in the 0.15.0 scenario run on Light: "Is it rude to cancel a meeting at the last minute?" got only "I couldn't
// find a saved note that mentions rude, cancel, minute." Light now answers from notes only when asked about them.
describe("asksAboutSaved", () => {
  it.each([
    "What did I save about the dentist?",
    "Summarize my notes",
    "What do my meeting notes say?",
    "What is in my memory?",
    "Do you remember my locker code?",
  ])("%s", (q) => {
    expect(asksAboutSaved(q)).toBe(true);
  });

  it.each(["Is it rude to cancel a meeting at the last minute?", "What is the history of Rome?", "How long should a meeting be?"])(
    "not: %s",
    (q) => {
      expect(asksAboutSaved(q)).toBe(false);
    },
  );
});
