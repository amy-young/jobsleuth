import { useId } from "react";
import { type Run, visible } from "../shared/run";
import { REMEMBERED_HEADING, rememberedText } from "./runText";

// What became of each change an ended Remember run suggested, in the run panel and in the history alike: how many were
// saved, then each suggestion by its number, saved or not and why, and for one saved what it will make Find jobs or
// Score new jobs do. Nothing for any other run type. Every line from Claude is React text, hidden characters written out.
export function RememberedChanges({ run }: { run: Pick<Run, "type" | "suggestions"> }) {
  const id = useId();
  if (run.type !== "remember") return null;
  const { lead, lines } = rememberedText(run.suggestions);
  return (
    <div className="remembered" role="group" aria-labelledby={id}>
      <h3 id={id}>{REMEMBERED_HEADING}</h3>
      <p>{lead}</p>
      {lines.length > 0 && (
        <ul>
          {lines.map(({ label, outcome, will, adds }, i) => (
            <li key={i}>
              <strong>{label}</strong> {outcome}
              {will !== null && adds.length > 0 && (
                <>
                  {" "}
                  {will}
                  <ul className="rulelines">
                    {adds.map((line, j) => (
                      <li key={j}>{visible(line)}</li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
