// The one helper engineering.md asks for: it decides whether a URL may be a link. Every link in the app goes through it.
// The snapshot loader checks only top-level fields, so a job's URL can be anything, javascript: included.

/** The URL, trimmed, when it is an absolute http or https address; null for anything else, so it shows as text. */
export function safeLink(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    // URL parsing lowercases the scheme and drops tabs and newlines inside it, so "JavaScript:" and "java\tscript:" are caught.
    const { protocol } = new URL(trimmed);
    return protocol === "http:" || protocol === "https:" ? trimmed : null;
  } catch {
    return null; // a relative URL has no scheme and does not parse on its own
  }
}
