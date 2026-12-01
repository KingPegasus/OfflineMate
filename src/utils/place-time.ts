/**
 * Time zones for places people ask about, so "What time is it in Tokyo?" is answered from the phone's
 * clock without going online. Countries are listed only if nearly everyone there shares one time zone.
 */
const ZONES: Record<string, string> = {
  // Asia and the Middle East
  "abu dhabi": "Asia/Dubai", afghanistan: "Asia/Kabul", baghdad: "Asia/Baghdad", bahrain: "Asia/Bahrain",
  bangalore: "Asia/Kolkata", bangkok: "Asia/Bangkok", bangladesh: "Asia/Dhaka", beijing: "Asia/Shanghai",
  beirut: "Asia/Beirut", chennai: "Asia/Kolkata", china: "Asia/Shanghai", colombo: "Asia/Colombo",
  delhi: "Asia/Kolkata", dhaka: "Asia/Dhaka", doha: "Asia/Qatar", dubai: "Asia/Dubai", hanoi: "Asia/Ho_Chi_Minh",
  "ho chi minh city": "Asia/Ho_Chi_Minh", "hong kong": "Asia/Hong_Kong", hyderabad: "Asia/Kolkata",
  india: "Asia/Kolkata", iran: "Asia/Tehran", iraq: "Asia/Baghdad", islamabad: "Asia/Karachi",
  israel: "Asia/Jerusalem", istanbul: "Europe/Istanbul", jakarta: "Asia/Jakarta", japan: "Asia/Tokyo",
  jeddah: "Asia/Riyadh", jerusalem: "Asia/Jerusalem", kabul: "Asia/Kabul", karachi: "Asia/Karachi",
  kathmandu: "Asia/Kathmandu", kolkata: "Asia/Kolkata", "kuala lumpur": "Asia/Kuala_Lumpur", kuwait: "Asia/Kuwait",
  lahore: "Asia/Karachi", malaysia: "Asia/Kuala_Lumpur", manila: "Asia/Manila", mecca: "Asia/Riyadh",
  mumbai: "Asia/Kolkata", muscat: "Asia/Muscat", nepal: "Asia/Kathmandu", "new delhi": "Asia/Kolkata",
  oman: "Asia/Muscat", osaka: "Asia/Tokyo", pakistan: "Asia/Karachi", philippines: "Asia/Manila",
  qatar: "Asia/Qatar", riyadh: "Asia/Riyadh", "saudi arabia": "Asia/Riyadh", seoul: "Asia/Seoul",
  shanghai: "Asia/Shanghai", singapore: "Asia/Singapore", "south korea": "Asia/Seoul", "sri lanka": "Asia/Colombo",
  taipei: "Asia/Taipei", taiwan: "Asia/Taipei", tehran: "Asia/Tehran", thailand: "Asia/Bangkok",
  tokyo: "Asia/Tokyo", turkey: "Europe/Istanbul", uae: "Asia/Dubai", "united arab emirates": "Asia/Dubai",
  vietnam: "Asia/Ho_Chi_Minh",
  // Europe
  amsterdam: "Europe/Amsterdam", athens: "Europe/Athens", austria: "Europe/Vienna", barcelona: "Europe/Madrid",
  belgium: "Europe/Brussels", berlin: "Europe/Berlin", brussels: "Europe/Brussels", bucharest: "Europe/Bucharest",
  budapest: "Europe/Budapest", copenhagen: "Europe/Copenhagen", denmark: "Europe/Copenhagen", dublin: "Europe/Dublin",
  edinburgh: "Europe/London", england: "Europe/London", finland: "Europe/Helsinki", france: "Europe/Paris",
  frankfurt: "Europe/Berlin", geneva: "Europe/Zurich", germany: "Europe/Berlin", greece: "Europe/Athens",
  helsinki: "Europe/Helsinki", hungary: "Europe/Budapest", iceland: "Atlantic/Reykjavik", ireland: "Europe/Dublin",
  italy: "Europe/Rome", kyiv: "Europe/Kyiv", lisbon: "Europe/Lisbon", london: "Europe/London",
  madrid: "Europe/Madrid", manchester: "Europe/London", milan: "Europe/Rome", moscow: "Europe/Moscow",
  munich: "Europe/Berlin", netherlands: "Europe/Amsterdam", norway: "Europe/Oslo", oslo: "Europe/Oslo",
  paris: "Europe/Paris", poland: "Europe/Warsaw", prague: "Europe/Prague", reykjavik: "Atlantic/Reykjavik",
  rome: "Europe/Rome", scotland: "Europe/London", stockholm: "Europe/Stockholm", sweden: "Europe/Stockholm",
  switzerland: "Europe/Zurich", uk: "Europe/London", "united kingdom": "Europe/London", ukraine: "Europe/Kyiv",
  vienna: "Europe/Vienna", wales: "Europe/London", warsaw: "Europe/Warsaw", zurich: "Europe/Zurich",
  // Africa
  accra: "Africa/Accra", "addis ababa": "Africa/Addis_Ababa", algiers: "Africa/Algiers", cairo: "Africa/Cairo",
  "cape town": "Africa/Johannesburg", casablanca: "Africa/Casablanca", egypt: "Africa/Cairo",
  ethiopia: "Africa/Addis_Ababa", ghana: "Africa/Accra", johannesburg: "Africa/Johannesburg", kenya: "Africa/Nairobi",
  lagos: "Africa/Lagos", morocco: "Africa/Casablanca", nairobi: "Africa/Nairobi", nigeria: "Africa/Lagos",
  "south africa": "Africa/Johannesburg", tunis: "Africa/Tunis",
  // The Americas
  atlanta: "America/New_York", argentina: "America/Argentina/Buenos_Aires", bogota: "America/Bogota",
  boston: "America/New_York", "buenos aires": "America/Argentina/Buenos_Aires", calgary: "America/Edmonton",
  chicago: "America/Chicago", colombia: "America/Bogota", dallas: "America/Chicago", denver: "America/Denver",
  detroit: "America/Detroit", havana: "America/Havana", hawaii: "Pacific/Honolulu", honolulu: "Pacific/Honolulu",
  houston: "America/Chicago", "las vegas": "America/Los_Angeles", lima: "America/Lima",
  "los angeles": "America/Los_Angeles", "mexico city": "America/Mexico_City", miami: "America/New_York",
  montreal: "America/Toronto", "new york": "America/New_York", "new york city": "America/New_York",
  nyc: "America/New_York", peru: "America/Lima", philadelphia: "America/New_York", phoenix: "America/Phoenix",
  "rio de janeiro": "America/Sao_Paulo", "san diego": "America/Los_Angeles", "san francisco": "America/Los_Angeles",
  santiago: "America/Santiago", "sao paulo": "America/Sao_Paulo", seattle: "America/Los_Angeles",
  toronto: "America/Toronto", vancouver: "America/Vancouver", "washington dc": "America/New_York",
  // Australia and the Pacific
  adelaide: "Australia/Adelaide", auckland: "Pacific/Auckland", brisbane: "Australia/Brisbane",
  melbourne: "Australia/Melbourne", "new zealand": "Pacific/Auckland", perth: "Australia/Perth",
  sydney: "Australia/Sydney", wellington: "Pacific/Auckland",
};

const SEVERAL_ZONES = new Set([
  "america", "australia", "brazil", "canada", "indonesia", "mexico", "russia", "spain", "the us", "the usa",
  "united states", "us", "usa",
]);

/** "in the morning", "in minutes", "in my car": not places. */
const NOT_A_PLACE =
  /^(?:(?:here|there|home|work|school|the office|the moment|the minute)$|(?:my|your|our|this|that|a|an|general|total|real)\b|the (?:morning|afternoon|evening|night|world|game|film|movie|story)\b|(?:morning|afternoon|evening|hours?|minutes?|seconds?|words|numbers|military|24|12|utc|gmt|english|french|spanish)\b)/;

/**
 * The place in "What time is it in Tokyo?" or "What's the current time in New York right now?", or null.
 * The question has to be the whole message. Use lowercase text from `normalizeIntentInput`.
 */
export function placeInTimeQuestion(normalizedLower: string): string | null {
  const text = normalizedLower.trim().replace(/,/g, " ").replace(/\s+/g, " ");
  const m =
    /^(?:(?:hey|hi|hello|ok|okay|please|so|and)[\s.!]+|(?:can|could|would) you (?:please )?tell me\s+|do you know\s+|tell me\s+)*(?:what time (?:is it|it is)|what(?:'?s| is) the (?:current |local )?time|(?:the )?(?:current|local) time)(?: right now| now| currently)? (?:in|at) ([\p{L}.' -]{2,40}?)(?: right now| now| currently| please| today)*[\s?.!]*$/u.exec(
      text,
    );
  const place = m?.[1]?.trim();
  return place && !NOT_A_PLACE.test(place) ? place : null;
}

function plain(place: string): string {
  return place
    .normalize("NFD")
    .replace(/[̀-ͯ.]/g, "")
    .replace(/^the /, "")
    .trim();
}

function titleCase(place: string): string {
  return /^(?:us|usa|uk|uae|nyc)$/.test(place) ? place.toUpperCase() : place.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
}

/** The answer for a place. It never gives this phone's time as if it were the place's. */
export function timeInPlaceAnswer(place: string, now = new Date()): string {
  const name = titleCase(plain(place));
  if (SEVERAL_ZONES.has(plain(place))) return `${name} has more than one time zone. Ask about a city there, such as "What time is it in ${
    { australia: "Sydney", brazil: "Rio de Janeiro", canada: "Toronto", indonesia: "Jakarta", mexico: "Mexico City", russia: "Moscow", spain: "Madrid" }[plain(place)] ?? "New York"
  }?"`;
  const zone = Object.hasOwn(ZONES, plain(place)) ? ZONES[plain(place)] : undefined;
  try {
    if (zone) {
      const time = new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        hour: "numeric",
        minute: "2-digit",
        timeZone: zone,
      }).format(now);
      return `In ${name}, it's ${time}.`;
    }
  } catch (e) {
    // This phone doesn't have that time zone. Don't show its own time instead.
    console.warn("[OfflineMate] Time zone not available:", zone, e);
  }
  return `I don't know the time zone for ${name}. Try a big city nearby, or ask me to search the web for it.`;
}
