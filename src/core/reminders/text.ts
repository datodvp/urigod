/**
 * Reminder SMS text (pure).
 *
 * Every reminder must be exactly one SMS: GSM-7 encoding (160 characters per
 * SMS). A single Georgian letter would switch the whole message to UCS-2
 * (70 characters per SMS, so 2–3 SMS), which is why Georgian shop and service
 * names are transliterated to Latin (decision D-25, docs/features/reminders.md).
 */
import { localDateOf, localMinutesOf, minutesToTime } from "../availability/time";

/** One GSM-7 SMS. */
export const REMINDER_SMS_MAX = 160;

/**
 * Georgian Mkhedruli → Latin, the national transliteration system (2002)
 * WITHOUT the apostrophes of the ejectives (კ k', პ p', ტ t', ყ q', წ ts',
 * ჭ ch'): they cost characters and read as noise in an SMS. So კ/ქ → k,
 * პ/ფ → p, ტ/თ → t, წ/ც → ts, ჭ/ჩ → ch. A few archaic letters get a close
 * Latin letter.
 */
const GEORGIAN: Record<string, string> = {
  ა: "a",
  ბ: "b",
  გ: "g",
  დ: "d",
  ე: "e",
  ვ: "v",
  ზ: "z",
  თ: "t",
  ი: "i",
  კ: "k",
  ლ: "l",
  მ: "m",
  ნ: "n",
  ო: "o",
  პ: "p",
  ჟ: "zh",
  რ: "r",
  ს: "s",
  ტ: "t",
  უ: "u",
  ფ: "p",
  ქ: "k",
  ღ: "gh",
  ყ: "q",
  შ: "sh",
  ჩ: "ch",
  ც: "ts",
  ძ: "dz",
  წ: "ts",
  ჭ: "ch",
  ხ: "kh",
  ჯ: "j",
  ჰ: "h",
  ჱ: "e",
  ჲ: "y",
  ჳ: "w",
  ჴ: "q",
  ჵ: "o",
  ჶ: "f",
};

const MKHEDRULI_A = 0x10d0;
const MTAVRULI_A = 0x1c90;
const MTAVRULI_LAST = 0x1cbf;

/** Georgian letters → Latin; every other character is returned unchanged. */
export function transliterateGeorgian(s: string): string {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp >= MTAVRULI_A && cp <= MTAVRULI_LAST) {
      // Mtavruli is the all-caps form of Mkhedruli (same order).
      const latin = GEORGIAN[String.fromCodePoint(cp - MTAVRULI_A + MKHEDRULI_A)];
      out += latin ? latin.toUpperCase() : ch;
    } else {
      out += GEORGIAN[ch] ?? ch;
    }
  }
  return out;
}

/**
 * The GSM 03.38 basic character set without LF, CR and ESC (a reminder is one
 * line). The extension table (^ { } \ [ ] ~ | €) is excluded too: each of
 * those costs two septets.
 */
export const GSM7_BASIC: ReadonlySet<string> = new Set(
  "@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
    "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);

/** Characters with no GSM-7 basic form but an obvious look-alike. */
const REPLACEMENTS: Record<string, string> = {
  "„": '"',
  "“": '"',
  "”": '"',
  "«": '"',
  "»": '"',
  "‘": "'",
  "’": "'",
  "‚": "'",
  "`": "'",
  "´": "'",
  "–": "-",
  "—": "-",
  "‐": "-",
  "−": "-",
  "…": "...",
  "[": "(",
  "]": ")",
  "{": "(",
  "}": ")",
  "|": "/",
  "\\": "/",
  "~": "-",
  "€": "EUR",
  "₾": "GEL",
  "№": "N",
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
  Œ: "OE",
  œ: "oe",
};

export function isGsm7Basic(s: string): boolean {
  for (const ch of s) if (!GSM7_BASIC.has(ch)) return false;
  return true;
}

/**
 * Makes text safe for a single-encoding GSM-7 SMS: Georgian is transliterated,
 * typographic punctuation is replaced, accents outside the charset are
 * stripped (č → c), whitespace is collapsed to single spaces, and anything
 * else (emoji, other scripts, control characters) is dropped.
 */
export function toGsm7(s: string): string {
  let out = "";
  for (const ch of transliterateGeorgian(s).normalize("NFC")) {
    if (GSM7_BASIC.has(ch)) out += ch;
    else if (REPLACEMENTS[ch] !== undefined) out += REPLACEMENTS[ch];
    else if (/\s/u.test(ch)) out += " ";
    else {
      // "č" → "c" + combining caron → "c"; "ﬁ" → "fi". Marks are dropped.
      for (const part of ch.normalize("NFKD")) if (GSM7_BASIC.has(part)) out += part;
    }
  }
  return out.replace(/ {2,}/g, " ").trim();
}

/**
 * A shop or service name for the platform SMS. Names are owner-controlled and
 * the SMS is sent by the platform, so a name must not be able to carry a link,
 * an address or text that mimics the real cancel link ("Gaukmeba: evil.ge/c/x").
 * After toGsm7, only letters, digits, spaces and & ' - are kept; everything
 * else (. / : @ _ ( ) " ! ? # % + = …) becomes a space; spaces are collapsed.
 */
export function smsName(s: string): string {
  return toGsm7(s)
    .replace(/[^\p{L}\p{N} &'-]/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Latin Georgian month abbreviations (იანვარი … დეკემბერი). */
const MONTHS = [
  "ian",
  "feb",
  "mar",
  "apr",
  "mai",
  "ivn",
  "ivl",
  "agv",
  "sek",
  "okt",
  "noe",
  "dek",
] as const;

const MIN_SERVICE = 6;
const MIN_SHOP = 6;

/** Cuts to `max` characters and removes separators left dangling at the end. */
function cut(s: string, max: number): string {
  return s
    .slice(0, Math.max(0, max))
    .replace(/[\s,.;:!?(/'"-]+$/, "")
    .trim();
}

export interface ReminderSmsInput {
  shopName: string;
  startAt: Date;
  serviceName: string;
  /** Full cancel link, e.g. https://demo.urigod.ge/c/<48 hex>. Never shortened. */
  cancelUrl: string;
}

/**
 * The reminder SMS, e.g.
 * "Demo Barbershop: shekhseneba - 8 dek 15:30, tmis shechra. Gaukmeba: https://demo.urigod.ge/c/…"
 * (shekhseneba = reminder, gaukmeba = cancel). Date and time are local in `tz`.
 *
 * Names go through smsName (no punctuation that could form a link).
 * At most 160 GSM-7 characters. The cancel URL is never cut; to fit, the
 * service name is shortened (down to 6 chars), then the shop name (down to
 * 6), then the service is dropped (shop shortened again if needed), then the
 * shop name is dropped. Only a cancel URL longer than ~120 characters can
 * still exceed 160 (then the SMS is sent as two parts rather than broken).
 */
export function reminderSmsText(input: ReminderSmsInput, tz: string): string {
  const date = localDateOf(input.startAt, tz); // "YYYY-MM-DD"
  const day = Number(date.slice(8, 10));
  const month = MONTHS[Number(date.slice(5, 7)) - 1];
  const when = `${day} ${month} ${minutesToTime(localMinutesOf(input.startAt, tz))}`;
  const url = input.cancelUrl;

  const compose = (shop: string, service: string) =>
    (shop ? `${shop}: shekhseneba` : "Shekhseneba") +
    ` - ${when}` +
    (service ? `, ${service}` : "") +
    `. Gaukmeba: ${url}`;
  const overflow = (text: string) => text.length - REMINDER_SMS_MAX;

  const shop = smsName(input.shopName);
  const service = smsName(input.serviceName);

  const full = compose(shop, service);
  if (overflow(full) <= 0) return full;

  if (service) {
    // 1. Shorten the service.
    const serviceLen = service.length - overflow(full);
    if (serviceLen >= MIN_SERVICE) return compose(shop, cut(service, serviceLen));
    // 2. Keep a short service, shorten the shop.
    const shortService = cut(service, MIN_SERVICE);
    const withShort = compose(shop, shortService);
    const shopLen = shop.length - overflow(withShort);
    if (shop && shopLen >= MIN_SHOP) return compose(cut(shop, shopLen), shortService);
  }

  // 3. Drop the service; shorten the shop if needed.
  const noService = compose(shop, "");
  if (overflow(noService) <= 0) return noService;
  const shopLen = shop.length - overflow(noService);
  if (shop && shopLen >= MIN_SHOP) return compose(cut(shop, shopLen), "");

  // 4. Drop the shop too. The URL is never cut, even if this is still too long.
  return compose("", "");
}
