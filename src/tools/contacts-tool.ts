import * as Contacts from "expo-contacts/legacy";
import { wantsContactLookupIntent } from "@/ai/intent-router";
import type { Tool } from "@/tools/tool-registry";
import { contactSearches, extractContactName, hasWholeWords } from "@/tools/contact-query";
import { permissionOffMessage } from "@/tools/permission-message";
import { waitingForUser } from "@/utils/user-wait";

const MAX_CONTACTS = 5;

function phonesOf(contact: Contacts.ExistingContact): string[] {
  const seen = new Set<string>();
  const phones: string[] = [];
  for (const p of contact.phoneNumbers ?? []) {
    const number = (p.number ?? p.digits ?? "").trim();
    // The same number is often saved twice (e.g. synced from two accounts).
    const key = number.replace(/[^\d+]/g, "");
    if (!number || seen.has(key)) continue;
    seen.add(key);
    phones.push(number);
  }
  return phones;
}

export const searchContactsTool: Tool = {
  name: "contacts.search",
  description: "Find a contact's phone number by name",
  keywords: ["contact", "call", "phone", "phone number", "contact number", "mobile number", "'s number"],
  matches: wantsContactLookupIntent,
  params: { required: ["query"] },
  execute: async (params) => {
    // The planner may pass just the name, or the whole message; both go through the same cleanup.
    const name = extractContactName(params.query || params.text || "");
    if (!name) {
      return {
        ok: false,
        message: 'Whose number should I look up? Try "What is Ali\'s number?"',
        errorCode: "PARSE_FAILURE",
      };
    }
    const perm = await waitingForUser(Contacts.requestPermissionsAsync());
    if (!perm.granted) {
      return {
        ok: false,
        message: permissionOffMessage("Contacts"),
        errorCode: "PERMISSION_DENIED",
      };
    }
    let found: Contacts.ExistingContact[] = [];
    let foundAs = name;
    for (const search of contactSearches(name)) {
      const response = await Contacts.getContactsAsync({
        name: search.name,
        fields: [Contacts.Fields.PhoneNumbers],
        // Partial matches are dropped below, so look past the first few for a whole-word one.
        pageSize: search.wholeWords ? MAX_CONTACTS * 10 : MAX_CONTACTS,
      });
      const matches = search.wholeWords ? response.data.filter((c) => hasWholeWords(c.name, search.name)) : response.data;
      found = matches.slice(0, MAX_CONTACTS);
      if (found.length > 0) {
        if (search.wholeWords) foundAs = search.name; // "Sarah", not the "Sarahs" that was typed.
        break;
      }
    }
    if (found.length === 0) {
      return { ok: false, message: `No contact named "${name}" found.`, payload: { contacts: [] } };
    }
    const contacts = found.map((c) => ({ id: c.id, name: c.name, phones: phonesOf(c) }));
    return {
      ok: true,
      message: `Found ${contacts.length} ${contacts.length === 1 ? "contact" : "contacts"} for "${foundAs}".`,
      payload: { contacts },
    };
  },
};
