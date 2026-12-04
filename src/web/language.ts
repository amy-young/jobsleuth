import type { Job } from "../shared/snapshot";

// The one place a language flag becomes words. Every screen that shows it imports this, so a flag always reads as text.

export const LANGUAGE_FALLBACK = "Language flagged";

/** What a language flag says: its note as given, or "Language flagged" when the note is missing or blank. Null when not flagged. */
export function languageNote(flag: Job["languageFlag"]): string | null {
  if (!flag) return null;
  return flag.note?.trim() ? flag.note : LANGUAGE_FALLBACK;
}
