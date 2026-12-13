// An application's documents: the one list of the kinds JobSleuth opens, their words, the folder each lives in inside
// the job-search folder, and the address that opens one. The browser names a document by its application and kind,
// never by a path; the server looks the path up in the snapshot and checks it (src/server/documents.ts).

export const DOCUMENT_KINDS = {
  cv: { label: "CV", folder: "cv" },
  coverLetter: { label: "cover letter", folder: "cover_letters" },
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;

export function isDocumentKind(value: unknown): value is DocumentKind {
  return typeof value === "string" && Object.hasOwn(DOCUMENT_KINDS, value);
}

/** The address that opens one application's document. */
export const documentHref = (applicationId: string, kind: DocumentKind) =>
  `/api/applications/${encodeURIComponent(applicationId)}/${kind}`;

/** The address that opens the document a finished Apply run drafted (Run.documents). */
export const runDocumentHref = (runId: string, kind: DocumentKind) => `/api/runs/${encodeURIComponent(runId)}/${kind}`;
