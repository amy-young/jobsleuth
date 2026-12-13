// The one helper engineering.md asks for: it decides whether a URL may be a link. Every link in the app goes through it,
// and so does the posting address an Apply run is given (postingLink). The snapshot loader does not check URL formats,
// so a job's URL can be anything, javascript: included.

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

/** The longest posting address, in characters, as given. */
export const MAX_POSTING = 2048;

/**
 * A posting address for an Apply run, from a snapshot job's URL or what the owner pasted: the address as the URL parser
 * writes it, which never has spaces or line breaks in it, so it reaches Claude as one word; or why it can't be used.
 */
export function postingLink(text: string | null | undefined): { url: string } | { problem: string } {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return { problem: "Paste the link to the job posting." };
  if (trimmed.length > MAX_POSTING) return { problem: `A posting link can be at most ${MAX_POSTING} characters.` };
  if (!URL.canParse(trimmed)) return { problem: "That isn't a web address. Paste the whole link, starting with https://." };
  if (safeLink(trimmed) === null) return { problem: "Only http and https links can be used." };
  return { url: new URL(trimmed).href };
}
