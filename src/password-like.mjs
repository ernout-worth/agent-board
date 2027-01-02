// What looks like a password: one named with its value, or a word that mixes letters, digits and signs, or capitals,
// small letters and digits. A rough pattern only (AB-262): it misses many, such as Welkom01 or Zomer-2026.
const NAMED = /\b(password|passwd|pwd|passcode|wachtwoord|secret|token|pin)s?\b\s*(is\b|[:=])\s*\S/i;
const EMAIL = /^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const mixed = (word) => !EMAIL.test(word) && word.length >= 8 && /\d/.test(word) && /[a-z]/i.test(word) && (/[!#$%^&*=?{}[\]<>|~\\"`;@]/.test(word) || (word.length >= 10 && /^[A-Za-z0-9]+$/.test(word) && /[a-z]/.test(word) && /[A-Z]/.test(word)));
/** A word in the text that mixes like a password does. A path such as /cart?page=2 is none. */
export const secretWord = (text) => text.split(/\s+/).filter((w) => !w.startsWith('/')).map((w) => w.replace(/^[("'`]+|[)"'`.,:;!?]+$/g, '')).some(mixed) || text.split(/\s+/).filter((w) => !w.startsWith('/')).some((w) => /^(?=.*\d)(?=.*[a-z])[^@/]{8,}[!#$%^&*?]$/i.test(w));
export const looksSecret = (text) => NAMED.test(text) || secretWord(text);
