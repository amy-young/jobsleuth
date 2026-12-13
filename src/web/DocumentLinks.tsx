import { DOCUMENT_KINDS, type DocumentKind } from "../shared/documents";

// A link to each of these documents (a CV, a cover letter), opening it in a new tab: the PDF in the browser's own
// viewer, or the server's sentence saying why not. The addresses name an application or a run and the kind, never a
// path, and the words are JobSleuth's own. Nothing for no kinds.
export function DocumentLinks({ kinds, href }: { kinds: DocumentKind[]; href: (kind: DocumentKind) => string }) {
  if (kinds.length === 0) return null;
  return (
    <span className="docs">
      {kinds.map((kind) => (
        <a key={kind} className="link" href={href(kind)} target="_blank" rel="noopener noreferrer">
          Open {DOCUMENT_KINDS[kind].label}
        </a>
      ))}
    </span>
  );
}

/** The kinds, in DOCUMENT_KINDS' order, for which `has` is true. */
export const kindsWhere = (has: (kind: DocumentKind) => boolean) => (Object.keys(DOCUMENT_KINDS) as DocumentKind[]).filter(has);
