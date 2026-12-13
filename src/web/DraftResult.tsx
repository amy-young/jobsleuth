import { runDocumentHref } from "../shared/documents";
import type { Run } from "../shared/run";
import { PostingLink } from "./chips";
import { DocumentLinks, kindsWhere } from "./DocumentLinks";
import { missingDocumentText, NOT_SUBMITTED } from "./runText";

// What a finished Apply run drafted, once the owner chose Draft it: first that nothing was submitted, then a link to
// open each PDF JobSleuth found and checked when the run finished, a line for each it didn't find, and the posting
// (safeLink's, so only http and https are a link). Nothing for any other run. The words are JobSleuth's own.
export function DraftResult({ run }: { run: Pick<Run, "id" | "focus" | "documents"> }) {
  const { documents } = run;
  if (documents === null) return null;
  return (
    <div className="draftresult">
      <p className="notice">
        <strong>{NOT_SUBMITTED.title}</strong> {NOT_SUBMITTED.text}
      </p>
      <div className="draftlinks">
        <DocumentLinks kinds={kindsWhere((kind) => documents[kind] !== null)} href={(kind) => runDocumentHref(run.id, kind)} />
        <PostingLink url={run.focus} />
      </div>
      {kindsWhere((kind) => documents[kind] === null).map((kind) => (
        <p key={kind} className="missing">
          {missingDocumentText(kind)}
        </p>
      ))}
    </div>
  );
}
