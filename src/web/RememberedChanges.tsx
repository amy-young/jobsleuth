import { useId } from "react";
import { type PastRun, visible } from "../shared/run";
import { REMEMBERED_HEADING, rememberedText } from "./runText";

// What became of each change an ended Remember run suggested, in the run panel and in the history alike: how many were
// saved, then each suggestion by its number, saved or not and why, and what it was. Nothing for any other run type, or
// for a run whose suggestions aren't known (saved before they were recorded). Every line from Claude is React text,
// hidden characters written out.
export function RememberedChanges({ run }: { run: Pick<PastRun, "type" | "suggestions"> }) {
  const id = useId();
  if (run.type !== "remember" || run.suggestions === null) return null;
  const { lead, lines } = rememberedText(run.suggestions);
  return (
    <div className="remembered" role="group" aria-labelledby={id}>
      <h3 id={id}>{REMEMBERED_HEADING}</h3>
      <p>{lead}</p>
      {lines.length > 0 && (
        <ul>
          {lines.map(({ label, outcome, about, adds }, i) => (
            <li key={i}>
              <strong>{label}</strong> {outcome} {about}
              {adds.length > 0 && (
                <ul className="rulelines">
                  {adds.map((line, j) => (
                    <li key={j}>{visible(line)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
