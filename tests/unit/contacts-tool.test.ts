import { vi } from "vitest";
import { contactSearches, contactSearchNames, extractContactName, hasWholeWords } from "@/tools/contact-query";

type FakeContact = { id: string; name: string; phoneNumbers?: { number?: string; digits?: string }[] };

const contacts = vi.hoisted(() => ({
  granted: true,
  saved: [] as FakeContact[],
  getContactsAsync: vi.fn(),
}));

vi.mock("expo-contacts/legacy", () => ({
  Fields: { PhoneNumbers: "phoneNumbers" },
  requestPermissionsAsync: async () => ({ granted: contacts.granted }),
  getContactsAsync: contacts.getContactsAsync,
}));

beforeEach(() => {
  contacts.granted = true;
  contacts.saved = [
    { id: "1", name: "Ali Khan", phoneNumbers: [{ number: "+92 300 1234567" }, { number: "+923001234567" }] },
    { id: "2", name: "Sara Ahmed", phoneNumbers: [{ number: "0321 7654321" }] },
    { id: "3", name: "Mom", phoneNumbers: [] },
  ];
  // Like the system search: a case-insensitive substring of the name, one page of results.
  contacts.getContactsAsync
    .mockReset()
    .mockImplementation(async ({ name, pageSize }: { name: string; pageSize: number }) => ({
      data: contacts.saved.filter((c) => c.name.toLowerCase().includes(name.toLowerCase())).slice(0, pageSize),
    }));
});

describe("extractContactName", () => {
  it.each([
    ["What is Ali's phone number?", "Ali"],
    ["What’s Ali’s number", "Ali"],
    ["find contact Sara Ahmed", "Sara Ahmed"],
    ["phone number of Sara please", "Sara"],
    ["Give me the mobile number for Ali Khan", "Ali Khan"],
    ["call mom", "mom"],
    ["Search my contacts for Ali", "Ali"],
    ["Ali", "Ali"],
    ["show my contacts", ""],
  ])("%s → %s", (text, name) => {
    expect(extractContactName(text)).toBe(name);
  });

  it("tries the full name, then each word", () => {
    expect(contactSearchNames("Ali Khan")).toEqual(["Ali Khan", "Ali", "Khan"]);
    expect(contactSearchNames("Ali")).toEqual(["Ali"]);
  });
});

describe("names typed without the apostrophe", () => {
  const ask = async (query: string) => {
    const { searchContactsTool } = await import("@/tools/contacts-tool");
    const result = await searchContactsTool.execute({ query });
    const found = (result.payload as { contacts: { name: string }[] } | undefined)?.contacts ?? [];
    return { message: result.message, names: found.map((c) => c.name) };
  };
  const save = (...names: string[]) => {
    contacts.saved = names.map((name, i) => ({ id: String(i), name, phoneNumbers: [{ number: `555 010${i}` }] }));
  };

  it("finds Sarah from Sarahs, and says Sarah", async () => {
    save("Sarah Khan");
    expect(await ask("Whats Sarahs number?")).toEqual({ message: 'Found 1 contact for "Sarah".', names: ["Sarah Khan"] });
  });

  it.each([
    ["whats my moms number", ["Mom", "Momin Ali"], ["Mom"]],
    ["Give me Alis mobile number", ["Alisha Noor", "Ali Khan"], ["Ali Khan"]],
    ["Whats James number", ["James Lee", "Jamela Khan"], ["James Lee"]],
    ["whats sarah khans number", ["Sarah Malik", "Sarah Khan"], ["Sarah Khan"]],
    ["Whats Chris number", ["Christina Roy", "Chris Roy"], ["Chris Roy"]],
  ])("%s", async (query, saved, expected) => {
    save(...saved);
    expect((await ask(query)).names).toEqual(expected);
  });

  it("never shows someone whose name only starts the same", async () => {
    save("Jamela Khan");
    expect((await ask("Whats James number")).names).toEqual([]);
    save("Sarahi Lopez");
    expect((await ask("Whats Sarahs number")).names).toEqual([]);
  });

  it("finds a whole word after more partial matches than one page shows", async () => {
    save(...Array.from({ length: 20 }, (_, i) => `Alisha ${i}`), "Ali Khan");
    expect((await ask("Whats Alis number")).names).toEqual(["Ali Khan"]);
  });

  it("keeps the search as it was for names that can't be a possessive", () => {
    expect(contactSearches("Ali")).toEqual([{ name: "Ali", wholeWords: false }]);
    expect(contactSearches("Bess")).toEqual([{ name: "Bess", wholeWords: false }]);
  });

  it("compares whole words, in any script", () => {
    expect(hasWholeWords("Sarah Khan", "sarah")).toBe(true);
    expect(hasWholeWords("Sarah-Jane O'Neil", "jane")).toBe(true);
    expect(hasWholeWords("José Núñez", "josé")).toBe(true);
    expect(hasWholeWords("Jamela", "Jame")).toBe(false);
    expect(hasWholeWords(undefined, "Ali")).toBe(false);
  });
});

describe("contacts.search", () => {
  it("finds the contact from a whole question and replies with the number", async () => {
    const { searchContactsTool } = await import("@/tools/contacts-tool");
    const result = await searchContactsTool.execute({ query: "What is Ali's phone number?" });
    expect(contacts.getContactsAsync).toHaveBeenCalledWith(expect.objectContaining({ name: "Ali" }));
    expect(result.ok).toBe(true);
    expect(result.message).toBe('Found 1 contact for "Ali".');
    // The same number saved twice in different formats is listed once.
    expect(result.payload).toEqual({ contacts: [{ id: "1", name: "Ali Khan", phones: ["+92 300 1234567"] }] });
  });

  it("falls back to one word when the full name isn't saved", async () => {
    const { searchContactsTool } = await import("@/tools/contacts-tool");
    const result = await searchContactsTool.execute({ query: "number of Sara Malik" });
    expect(result.ok).toBe(true);
    expect(result.payload).toEqual({ contacts: [{ id: "2", name: "Sara Ahmed", phones: ["0321 7654321"] }] });
  });

  it("says so when no one matches, and counts it as not clean", async () => {
    const { searchContactsTool } = await import("@/tools/contacts-tool");
    const result = await searchContactsTool.execute({ query: "What is Bilal's number" });
    expect(result.ok).toBe(false);
    expect(result.message).toBe('No contact named "Bilal" found.');
  });

  it("asks whose number when there's no name", async () => {
    const { searchContactsTool } = await import("@/tools/contacts-tool");
    const result = await searchContactsTool.execute({ query: "show my contacts" });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("PARSE_FAILURE");
    expect(contacts.getContactsAsync).not.toHaveBeenCalled();
  });

  it("explains how to allow Contacts when permission is denied", async () => {
    contacts.granted = false;
    const { searchContactsTool } = await import("@/tools/contacts-tool");
    const result = await searchContactsTool.execute({ query: "Ali's number" });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("PERMISSION_DENIED");
    expect(result.message).toMatch(/Settings app/);
  });
});
