/**
 * Georgian mobile numbers. Pure and client-safe.
 *
 * National format is 9 digits starting with 5 ("555 12 34 56"); the country
 * code is 995. We store and send E.164 ("+995555123456").
 */

const SEPARATORS = /[\s\-()]/g;
const GEORGIAN_MOBILE = /^(?:\+995|00995|995)?(5\d{8})$/;
const E164_GEORGIAN_MOBILE = /^\+995(5\d{2})(\d{2})(\d{2})(\d{2})$/;

/** What the user typed → "+9955XXXXXXXX", or null if it is not a Georgian mobile. */
export function normalizeGeorgianMobile(input: string): string | null {
  const compact = input.replace(SEPARATORS, "");
  const m = GEORGIAN_MOBILE.exec(compact);
  return m ? `+995${m[1]}` : null;
}

/**
 * Georgian number (9-digit national number, first digit 2–9: landlines such as
 * 32 2xx xx xx in Tbilisi, mobiles 5xx, 7xx) → E.164, or null. Accepts
 * +995 / 00995 / 995 or the old trunk "0" in front. Used for the shop's
 * contact phone, which may be a landline; customers must use
 * normalizeGeorgianMobile (they receive SMS).
 */
const GEORGIAN_PHONE = /^(?:\+995|00995|995|0)?([2-9]\d{8})$/;

export function normalizeGeorgianPhone(input: string): string | null {
  const compact = input.replace(SEPARATORS, "");
  const m = GEORGIAN_PHONE.exec(compact);
  return m ? `+995${m[1]}` : null;
}

/** "+995555123456" → "555 12 34 56". Anything else is returned unchanged. */
export function formatGeorgianMobile(e164: string): string {
  const m = E164_GEORGIAN_MOBILE.exec(e164);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164;
}

const MASK = "•••";

/**
 * For log lines: "+995555123456" → "+995 555 •• •• 56". Anything else keeps
 * at most its first 4 and last 2 characters. Never log a full number.
 */
export function maskPhone(phone: string): string {
  const m = E164_GEORGIAN_MOBILE.exec(phone);
  if (m) return `+995 ${m[1]} •• •• ${m[4]}`;
  const compact = phone.replace(SEPARATORS, "");
  if (compact.length < 7) return MASK;
  return `${compact.slice(0, 4)} ${MASK} ${compact.slice(-2)}`;
}

/**
 * 7+ digits, optionally with a leading "+" and single spaces between, not
 * glued to letters or dashes (so UUIDs and ISO dates are left alone).
 */
const PHONE_LIKE = /(?<![\w+-])\+?\d(?: ?\d){6,}(?![\w-])/g;

/** Masks every phone-looking run of digits in free text (e.g. a DB error message). */
export function maskPhonesIn(text: string): string {
  return text.replace(PHONE_LIKE, (match) => maskPhone(match));
}
