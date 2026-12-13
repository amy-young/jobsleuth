import { DOCUMENT_KINDS, type DocumentKind, documentHref } from "../shared/documents";
import type { Application } from "../shared/snapshot";

// A link to each document an application lists (its CV, its cover letter), opening it in a new tab: the PDF in the
// browser's own viewer, or the server's sentence saying why not. The links name the application and kind, never the
// snapshot's path, and their words are JobSleuth's own. Nothing when it lists neither.
export function DocumentLinks({ application }: { application: Application }) {
  const kinds = (Object.keys(DOCUMENT_KINDS) as DocumentKind[]).filter((kind) => application[kind] !== null);
  if (kinds.length === 0) return null;
  return (
    <span className="docs">
      {kinds.map((kind) => (
        <a key={kind} className="link" href={documentHref(application.id, kind)} target="_blank" rel="noopener noreferrer">
          Open {DOCUMENT_KINDS[kind].label}
        </a>
      ))}
    </span>
  );
}
