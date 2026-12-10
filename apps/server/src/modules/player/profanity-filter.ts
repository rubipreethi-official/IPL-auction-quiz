/**
 * Lightweight offensive nickname filter normalizing basic leetspeak and punctuation.
 */
const BLOCKED_TERMS = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "dick",
  "cunt",
  "whore",
  "slut",
  "nigger",
  "nigga",
  "faggot",
  "retard",
  "madarchod",
  "bhenchod",
  "chutiya",
  "harami",
  "randi",
  "gaand",
  "lund",
];

function normalizeForModeration(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    .replace(/[^a-z*]/g, "");
}

const BLOCKED_PATTERNS = BLOCKED_TERMS.map(
  (term) => new RegExp(term.replace(/[aeiou]/g, (v) => `[${v}*]`)),
);

export function isOffensiveName(input: string): boolean {
  const normalized = normalizeForModeration(input);
  if (!normalized) return false;
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(normalized));
}
