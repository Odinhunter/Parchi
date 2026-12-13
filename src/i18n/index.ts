import type { LanguageCode } from "@/lib/languages";
import { en, type StringKey, type Strings } from "./en";
import hi from "./locales/hi-IN.json";
import bn from "./locales/bn-IN.json";
import mr from "./locales/mr-IN.json";
import ta from "./locales/ta-IN.json";
import te from "./locales/te-IN.json";
import od from "./locales/od-IN.json";
import gu from "./locales/gu-IN.json";

/**
 * Hand corrections applied on top of the machine translation where it was
 * plainly wrong or used a gendered "I" that clashes with the app's voice.
 * Written by a non-native speaker: these still need native review too.
 */
const corrections: Partial<Record<LanguageCode, Partial<Strings>>> = {
  "gu-IN": {
    // The machine spelled English words in Gujarati letters ("સ્ટ્રેન્થ"); plain Gujarati instead.
    strengthNotSaid: "કેટલા mg, કહ્યું નથી",
    notPrescribed: "લખી આપી નથી",
    greeting: "નમસ્તે, {name}",
    taken: "લઈ લીધી",
    // A missed dose: feminine, like "taken" (the medicine).
    missed: "છૂટી ગઈ",
  },
  "hi-IN": {
    // The machine used a masculine "I" (जोड़ रहा हूं); worded without it.
    "consent.family": "जिन वयस्कों के रिकॉर्ड जोड़े जा रहे हैं, उनकी अनुमति मेरे पास है, और जिन बच्चों के रिकॉर्ड जोड़े जा रहे हैं, उनका माता-पिता या अभिभावक मैं ही हूँ।",
    listening: "सुन रहे हैं…",
    understanding: "समझ रहे हैं…",
    couldNotHear: "आवाज़ साफ़ सुनाई नहीं दी",
    notSaid: "नहीं बताया गया",
    namesNotChecked: "दवाइयों के नाम प्रिस्क्रिप्शन की फोटो से नहीं मिलाए गए",
    taken: "ले ली",
    // The machine wrote the English word in Hindi letters ("विज़िट्स").
    "tab.visits": "मुलाक़ातें",
    // One word for "medicines" everywhere (the machine used दवाएं on the tab, दवाइयाँ elsewhere).
    "tab.medicines": "दवाइयाँ",
    "say.days": "{n} दिन तक",
    "say.dayOne": "1 दिन",
    "say.couldNotHear": "आवाज़ साफ़ सुनाई नहीं दी। कृपया फोन थोड़ा पास रखकर फिर से बोलिए।",
    // Avoids the English word "सेव", which the voice pronounced badly.
    notConsultation: "यह डॉक्टर की सलाह जैसा नहीं लगा",
    "say.notConsultation": "यह डॉक्टर की सलाह जैसा नहीं लगा। कृपया बताइए क्या परेशानी है, कौन सी दवाइयाँ लेनी हैं, और आगे क्या करना है।",
    whatToChange: "क्या बदलना है? अभी बोलिए।",
    "say.whatToChange": "क्या बदलना है? बताइए।",
    ageLabel: "उम्र",
    // The machine gave "समधी या समधन" (a child's parents-in-law); the app means the holder's own in-laws.
    "relation.inlaw": "सास या ससुर",
    // A missed dose: feminine, like "ले ली" (the medicine).
    missed: "छूट गई",
  },
  // A missed dose. The machine gave the English word in Bengali letters (bn),
  // a word that can read as "stopped" (mr), "forgot" (od) and slang (ta);
  // "not taken" is plainer and cannot be read as "stop taking it".
  "bn-IN": { missed: "নেওয়া হয়নি" },
  "mr-IN": { missed: "घेतली नाही" },
  "ta-IN": { missed: "எடுக்கவில்லை" },
  "te-IN": { missed: "వేసుకోలేదు" },
  "od-IN": { missed: "ନିଆଯାଇନି" },
};

type LocaleFile = { strings: Partial<Record<string, string>> };

const generated: Record<Exclude<LanguageCode, "en-IN">, LocaleFile> = {
  "hi-IN": hi,
  "bn-IN": bn,
  "mr-IN": mr,
  "ta-IN": ta,
  "te-IN": te,
  "od-IN": od,
  "gu-IN": gu,
};

function build(code: LanguageCode): Strings {
  if (code === "en-IN") return { ...en };
  const out: Strings = { ...en };
  const file = generated[code].strings;
  for (const key of Object.keys(en) as StringKey[]) {
    const value = corrections[code]?.[key] ?? file[key];
    if (typeof value === "string" && value.trim()) out[key] = value;
  }
  return out;
}

const cache = new Map<LanguageCode, Strings>();

export function strings(code: LanguageCode): Strings {
  let s = cache.get(code);
  if (!s) {
    s = build(code);
    cache.set(code, s);
  }
  return s;
}

/** Fills {placeholders}. Values are plain text; React escapes them when rendered. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{([a-z]+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export function t(code: LanguageCode, key: StringKey, vars?: Record<string, string | number>): string {
  return fill(strings(code)[key], vars);
}

/** English text for the small caption under each label. */
export function caption(key: StringKey, vars?: Record<string, string | number>): string {
  return fill(en[key], vars);
}

export type { StringKey };
