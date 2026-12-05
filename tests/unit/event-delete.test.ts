import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asksToDeleteEvent, CALENDAR_BUTTON, eventDeleteReply, isCalendarAppUrl } from "@/tools/event-delete";

// Found on a Samsung S23 (0.15.0): "Remove appointment" and "Remove it from calender" got "I'm sorry, I don't have
// a tool to remove appointments…" from the model. The app can't delete events, so it says where to do it.
describe("asking to delete a calendar event", () => {
  it.each([
    "Remove appointment",
    "Remove it from calender",
    "Delete the dentist appointment",
    "Cancel my meeting with Ali on Friday",
    "Can you delete the event I made?",
    "Please remove tomorrow's meeting from my calendar",
    "Get rid of the 3pm appointment",
    "Clear my calendar for Friday",
  ])("%s", (message) => {
    expect(asksToDeleteEvent(message)).toBe(true);
  });

  it("lets a correction right after an event move it, instead of answering as a delete", () => {
    // Found in review: "Cancel that, make it 4 pm" moved the event before; the delete reply took it.
    expect(asksToDeleteEvent("Cancel that, make it 4 pm", true)).toBe(false);
    expect(asksToDeleteEvent("No, cancel that. I said Tuesday", true)).toBe(false);
    expect(asksToDeleteEvent("Cancel that", true)).toBe(true);
  });

  // Found in review and reproduced on the emulator: after 'Added "Team lunch" on Mon, Dec 7, 1:00 PM', "Delete the
  // 4pm appointment" answered 'Moved "Team lunch" to Mon, Dec 7, 4:00 PM'. A time that names the event to delete
  // isn't a new time.
  it.each(["Delete the 4pm appointment", "Cancel my meeting on Friday", "Remove the 10am event tomorrow"])(
    "answers '%s' as a delete right after an event was added",
    (message) => {
      expect(asksToDeleteEvent(message, true)).toBe(true);
    },
  );

  it("accepts polite and spoken ways of asking", () => {
    for (const m of ["Please cancel my 3pm meeting", "Could you remove the appointment on Friday?", "I want to delete the dentist appointment", "Okay, delete that event"]) {
      expect(asksToDeleteEvent(m)).toBe(true);
    }
  });

  it("understands 'remove it' only right after an event was added or moved", () => {
    expect(asksToDeleteEvent("Remove it", true)).toBe(true);
    expect(asksToDeleteEvent("Delete that one", true)).toBe(true);
    expect(asksToDeleteEvent("Remove it")).toBe(false);
    expect(asksToDeleteEvent("Delete that", false)).toBe(false);
  });

  it.each([
    "Delete the reminder", // the app deletes reminders itself
    "Cancel my 5 pm reminder",
    "Delete the note about the meeting",
    "Add a meeting to cancel the contract",
    "Book an appointment to remove my stitches",
    "Schedule a meeting to clear the backlog",
    "How do I delete an event in Google Calendar?",
    "What's on my calendar tomorrow?",
    "Remove the stain from my shirt",
    // Found in review: these aren't requests to delete an event.
    "Explain how to remove an event listener in JavaScript",
    "Remove the event listener from the button",
    "Write an email to cancel the meeting with the client",
    "Is it rude to cancel a meeting last minute?",
    "I need to cancel my dentist appointment, what should I say?",
    "Can you tell me how to delete an event?",
  ])("leaves other messages alone: %s", (message) => {
    expect(asksToDeleteEvent(message, true)).toBe(false);
  });

  it("says it can't, and where to do it, naming the event just added", () => {
    expect(eventDeleteReply()).toBe("I can't delete calendar events. To remove it, open your Calendar app and delete it there.");
    expect(eventDeleteReply("Dentist appointment")).toBe(
      'I can\'t delete calendar events. To remove "Dentist appointment", open your Calendar app and delete it there.',
    );
  });

  it("answers before the model or the tools", () => {
    const hook = readFileSync("src/hooks/useLLMChat.ts", "utf8");
    const at = hook.indexOf("asksToDeleteEvent(cleaned, afterEvent)");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(hook.indexOf("routeIntent("));
  });
});

describe("Open Calendar button", () => {
  const read = (f: string) => readFileSync(f, "utf8");

  it("comes with the reply, and opens only the calendar app", () => {
    expect(CALENDAR_BUTTON).toEqual({ label: "Open Calendar", url: "calendar:", kind: "calendar" });
    expect(isCalendarAppUrl("calendar:")).toBe(true);
    for (const url of ["content://com.android.calendar/time/1", "https://calendar.google.com", "calendar:x", "calshow:1"]) {
      expect(isCalendarAppUrl(url)).toBe(false);
    }
    expect(read("src/hooks/useLLMChat.ts")).toContain("createAssistantMessage(reply, null, [CALENDAR_BUTTON])");
    const bubble = read("src/components/ChatBubble.tsx");
    expect(bubble).toContain('if (link.kind === "calendar") return isCalendarAppUrl(link.url);');
    expect(bubble).toContain("await openCalendarApp()");
  });

  // On a Samsung S23 a content://com.android.calendar/time/… link was also offered to Google Messages, Samsung
  // Messages and Google Search, and on the emulator it opened Messages.
  it("asks Android for a calendar app, not for anything that opens a link", () => {
    const kt = read("modules/calendar-app/android/src/main/java/com/offlinemate/calendarapp/CalendarAppModule.kt");
    expect(kt).toContain("Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALENDAR)");
    expect(kt).toContain("ActivityNotFoundException");
    expect(read("src/native/calendar-app.ts")).toContain('requireOptionalNativeModule<OfflineMateCalendarApp>("OfflineMateCalendarApp")');
  });
});
