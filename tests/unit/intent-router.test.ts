import { routeIntent } from "@/ai/intent-router";

describe("routeIntent", () => {
  it("routes tool-related text to tool intent", () => {
    expect(routeIntent("Please remind me to send the report at 5")).toBe("tool");
  });

  it("routes STT-style find me in N minutes as tool (often misheard remind me)", () => {
    expect(routeIntent("Find me in 1 minute to get up.")).toBe("tool");
    expect(routeIntent("Remind me in 2 minutes to stretch")).toBe("tool");
  });

  it("routes context-related text to context intent", () => {
    expect(routeIntent("What did I say in meeting notes yesterday?")).toBe("context");
    expect(routeIntent("But did I save about the dentist?")).toBe("context");
    expect(routeIntent("Have I saved anything about the project?")).toBe("context");
  });

  it("routes mixed tool+context text to tool intent", () => {
    expect(routeIntent("Remind me about the meeting")).toBe("tool");
  });

  it('routes "set a reminder ..." text to tool intent', () => {
    expect(routeIntent("set a reminder in 2 minutes to drink water")).toBe("tool");
  });

  it("routes regular prompts to direct intent", () => {
    expect(routeIntent("Explain photosynthesis simply")).toBe("direct");
  });

  it("routes set alarm to tool intent", () => {
    expect(routeIntent("set alarm for 7am")).toBe("tool");
  });

  it("routes explicit search queries to tool intent", () => {
    expect(routeIntent("search for population of Tokyo")).toBe("tool");
    expect(routeIntent("current date. Kindly check from the internet.")).toBe("datetime");
    expect(routeIntent("what is the current price of bitcoin")).toBe("tool");
    expect(routeIntent("What is today's date?")).toBe("datetime");
    expect(routeIntent("What's today's date?")).toBe("datetime");
    expect(routeIntent("What is todays date?")).toBe("datetime");
    expect(routeIntent("What’s today’s date?")).toBe("datetime");
    expect(routeIntent("What is time now")).toBe("datetime");
    expect(routeIntent("What is current time")).toBe("datetime");
    expect(routeIntent("What's time now?")).toBe("datetime");
  });


  it("routes bare definitional questions to direct (not web search)", () => {
    expect(routeIntent("What is an LLM?")).toBe("direct");
    expect(routeIntent("what is the capital of France")).toBe("direct");
    expect(routeIntent("who was Shakespeare?")).toBe("direct");
    expect(routeIntent("when is Christmas?")).toBe("direct");
    expect(routeIntent("tell me about your weekend")).toBe("direct");
  });

  it("routes calendar phrases to tool, not bare prose about events/schedules", () => {
    expect(routeIntent("What's on my calendar tomorrow?")).toBe("tool");
    expect(routeIntent("add event for lunch Tuesday")).toBe("tool");
    expect(routeIntent("That was a major event for our team")).toBe("direct");
    expect(routeIntent("The Gregorian calendar has leap years")).toBe("direct");
    expect(routeIntent("The train schedule is confusing")).toBe("direct");
  });

  it("routes messaging-style phrases to tool, not programming prose", () => {
    expect(routeIntent("Call mom when you land")).toBe("tool");
    expect(routeIntent("Text me the address")).toBe("tool");
    expect(routeIntent("recursive call in JavaScript")).toBe("direct");
    expect(routeIntent("This error message is unclear")).toBe("direct");
  });

  it("does not match text/phone phrase keywords inside longer words (substring false positives)", () => {
    expect(routeIntent("Give me the context of this file")).toBe("direct");
    expect(routeIntent("smartphone is too expensive")).toBe("direct");
    expect(routeIntent("hypertext and links")).toBe("direct");
  });

  it("routes note-taking phrases to tool", () => {
    expect(routeIntent("Take a note: buy milk")).toBe("tool");
    expect(routeIntent("Add a note to buy bread")).toBe("tool");
    expect(routeIntent("Add note to publish the application to the Google Play store.")).toBe("tool");
    expect(routeIntent("Remember this password is wrong")).toBe("tool");
    expect(routeIntent("Play this musical note on the piano")).toBe("direct");
    expect(routeIntent("Find my note about milk")).toBe("tool");
    expect(routeIntent("Search my notes for the wifi password")).toBe("tool");
    expect(routeIntent("Show me the note about rent")).toBe("tool");
    expect(routeIntent("I need to add notebook pages")).toBe("direct");
  });

  it.each([
    "Whats Sarahs number?",
    "What's Sarahs number",
    "what is sarahs phone number please",
    "Can you give me Alis mobile number?",
    "whats my moms number",
    "whats sarah khans number?",
    "Whats James number",
    "sarahs number",
  ])("looks up a contact without the apostrophe: %s", (text) => {
    expect(routeIntent(text)).toBe("tool");
  });

  it.each([
    "What is the bus number?",
    "Whats the bus number",
    "whats this number",
    "What is todays number",
    "whats his number",
    "What is the previous number?",
    "whats the business number",
    "What is Avogadros number?",
    "what is the atoms number",
    "Pick some lucky numbers",
    "Which states number more than five?",
    "Sarahs number is in my notebook",
    "Explain how planets number in the billions",
  ])("doesn't treat it as a contact: %s", (text) => {
    expect(routeIntent(text)).not.toBe("tool");
  });

  it("routes contact number questions to tool, not number prose", () => {
    expect(routeIntent("What is Ali's number?")).toBe("tool");
    expect(routeIntent("What’s Ali’s number")).toBe("tool");
    expect(routeIntent("Give me Sara's mobile number")).toBe("tool");
    expect(routeIntent("contact number of Ali")).toBe("tool");
    expect(routeIntent("Find Sara in my contacts")).toBe("tool");
    expect(routeIntent("Is Ali in my phone contacts?")).toBe("tool");
    expect(routeIntent("Search my contacts for Ali")).toBe("tool");
    expect(routeIntent("I lost my contacts at the gym")).toBe("direct");
    expect(routeIntent("What is the number of planets in the solar system?")).toBe("direct");
    expect(routeIntent("Pick a number between 1 and 10")).toBe("direct");
    expect(routeIntent("What's pi's value to 5 digits")).toBe("direct");
  });
});
