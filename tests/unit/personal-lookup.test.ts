import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerPersonalLookup,
  isPersonalLookup,
  memoriesForQuestion,
  recallFromChat,
  recallFromNotes,
} from "@/context/personal-lookup";
import type { ChatMessage } from "@/types/assistant";

const db = vi.hoisted(() => ({ getAllSync: vi.fn((): unknown[] => []) }));
vi.mock("@/db/database", () => ({ getDb: () => db }));

beforeEach(() => {
  db.getAllSync.mockReset();
  db.getAllSync.mockReturnValue([]);
});

const chat = (...users: string[]): ChatMessage[] =>
  users.flatMap((content, i) => [
    { id: `u${i}`, role: "user" as const, content, createdAt: i },
    { id: `a${i}`, role: "assistant" as const, content: "My name is Robot and I live in a phone.", createdAt: i },
  ]);

describe("questions about the user's own details", () => {
  it.each([
    "What is my name and how many cats do I have?",
    "What’s my wifi password?",
    "Where do I live and what is my job?",
    "When is my sister's birthday?",
    "Do you remember my name?",
    "What am I allergic to?",
    "What colour is my car?",
  ])("%s", (q) => expect(isPersonalLookup(q)).toBe(true));

  // The model should answer these.
  it.each([
    "What should I buy for my sister's birthday?",
    "What is my best option for a laptop?",
    "How can I improve my English?",
    "What is my risk of diabetes?",
    "What is wifi?",
    "Write a poem about my cats",
    "Why is my wifi slow?",
    "What does my code do?",
    "What is my BMI if I weigh 70 kg?",
  ])("not: %s", (q) => expect(isPersonalLookup(q)).toBe(false));
});

describe("what the user said earlier in the chat", () => {
  const sam = "Hi, my name is Sam and I have two cats";

  it.each([
    ["What is my name and how many cats do I have?", sam],
    ["Do you remember my name?", sam],
    ["Where do I live and what is my job?", "I live in Lahore and I work as a nurse"],
    ["What colour is my car and where did I park it?", "My car is a red Honda and I parked it on level 3"],
    ["What am I allergic to?", "I'm allergic to peanuts and my son Adam likes football"],
    ["What is my son's name and what does he like?", "I'm allergic to peanuts and my son Adam likes football"],
  ])("%s", (question, said) => {
    expect(recallFromChat(question, chat(said, "Write a haiku about rain", "What is the capital of Peru?"))).toBe(
      `Earlier you said: "${said}"`,
    );
  });

  it("finds where someone they mentioned lives", () => {
    const said = "I work in a bakery and my brother Omar lives in Multan";
    expect(recallFromChat("Where does my brother live?", chat(said))).toBe(`Earlier you said: "${said}"`);
  });

  it("uses the newest thing the user said", () => {
    const earlier = chat("My favourite colour is blue", "Actually, my favourite colour is green");
    expect(recallFromChat("What is my favourite colour?", earlier)).toBe(
      'Earlier you said: "Actually, my favourite colour is green"',
    );
  });

  it("never quotes the assistant, questions, commands or something unrelated", () => {
    expect(recallFromChat("What is my name?", chat("What is my name?"))).toBeNull();
    expect(recallFromChat("What is my wife's name?", chat(sam))).toBeNull();
    expect(recallFromChat("How old am I?", chat(sam))).toBeNull();
    expect(recallFromChat("What is my favourite colour?", chat("My favourite food is pizza"))).toBeNull();
    expect(recallFromChat("When is my meeting?", chat("Remind me about my meeting at 5"))).toBeNull();
  });

  // Found in review: these gave someone else's details, or something that isn't an answer.
  it.each([
    ["What is my name?", "My dog's name is Rex"],
    ["What is my name?", "I forgot the name of that film"],
    ["When is my birthday?", "My sister's birthday is 4 May"],
    ["When is my sister's birthday?", "My birthday is 4 May and I have a sister"],
    ["What are my rights as a tenant?", "I am a tenant and I want to know my rights"],
    ["What is my locker code?", "I can't remember my locker code"],
    ["What is the capital of Peru and what is my name?", "My name is Sam"],
  ])("%s isn't answered by: %s", (question, said) => {
    expect(recallFromChat(question, chat(said))).toBeNull();
  });

  it("finds someone else's details when asked for them", () => {
    expect(recallFromChat("When is my sister's birthday?", chat("My sister's birthday is 4 May"))).toContain("4 May");
  });

  it("shortens a long message", () => {
    expect(recallFromChat("What is my name?", chat(`My name is Sam. ${"word ".repeat(200)}`))!.length).toBeLessThan(330);
  });
});

describe("what's saved in notes", () => {
  it("shows the note instead of letting the model make up a password", () => {
    db.getAllSync.mockReturnValue([{ id: "1", title: "the wifi password is bluebird42", content: "the wifi password is bluebird42" }]);
    expect(recallFromNotes("What is my wifi password?")).toContain("bluebird42");
  });

  it("needs at least two words, all in the note", () => {
    db.getAllSync.mockReturnValue([{ id: "1", title: "company name ideas", content: "wifi at work" }]);
    expect(recallFromNotes("What is my name?")).toBeNull();
    expect(recallFromNotes("What is my wifi password?")).toBeNull();
    expect(recallFromNotes("What is the wifi password?")).toBeNull();
  });
});

describe("answerPersonalLookup", () => {
  const question = "When is my sister's birthday?";
  const memories = ["my sister's birthday is 4 May"];
  const base = { question, earlier: [] as ChatMessage[], memories, modelForgets: false, isLite: false };

  it("answers from memories for Light, and for models that forget", () => {
    const answer = "You asked me to remember that your sister's birthday is 4 May.";
    expect(answerPersonalLookup({ ...base, isLite: true })).toBe(answer);
    expect(answerPersonalLookup({ ...base, modelForgets: true })).toBe(answer);
  });

  it("doesn't give someone else's details from a memory", () => {
    for (const tier of [{ modelForgets: true }, { isLite: true }]) {
      expect(answerPersonalLookup({ ...base, ...tier, question: "When is my birthday?" })).toBeNull();
    }
  });

  it.each(["the wifi password is bluebird42", "wifi password is bluebird42", "our wifi password is bluebird42"])(
    "finds my wifi password in: %s",
    (memory) => {
      for (const tier of [{ modelForgets: true }, { isLite: true }]) {
        const answer = answerPersonalLookup({ ...base, ...tier, memories: [memory], question: "What's my wifi password?" });
        expect(answer).toContain("bluebird42");
      }
    },
  );

  it.each(["Ali's wifi password is bluebird42", "his wifi password is bluebird42"])("isn't mine: %s", (memory) => {
    const input = { ...base, modelForgets: true, memories: [memory], question: "What's my wifi password?" };
    expect(answerPersonalLookup(input)).toBeNull();
  });

  it("leaves larger models alone", () => {
    expect(answerPersonalLookup(base)).toBeNull();
    expect(
      answerPersonalLookup({ ...base, question: "What is my name?", earlier: chat("My name is Sam") }),
    ).toBeNull();
  });

  it("leaves advice to the model", () => {
    expect(
      answerPersonalLookup({ ...base, modelForgets: true, question: "What should I do for my sister's birthday?" }),
    ).toBeNull();
  });
});

it("sends only the memories that match the question", () => {
  const memories = [{ content: "my sister's birthday is 4 May" }, { content: "my locker code is 4471" }];
  expect(memoriesForQuestion("What is the capital of Peru?", memories)).toEqual([]);
  expect(memoriesForQuestion("Suggest a gift for my sister", memories)).toEqual([memories[0]]);
});
