import type { ReactNode } from "react";
import type { IsoDate, SnapshotSource } from "../shared/snapshot";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { useTheme } from "./theme";

/** What the header names: the screen, the snapshot it shows and where that came from. */
export interface FrameHeading {
  screen: string;
  /** The snapshot's own calendar date, as the exporter saw it. */
  today: IsoDate;
  source: SnapshotSource;
}

function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return (
    <button id="theme" type="button" aria-pressed={dark} onClick={toggle}>
      Dark theme
    </button>
  );
}

// The page shell every answer renders in: the sidebar with the brand and theme toggle, and a
// header naming the screen and the snapshot date once there is a snapshot to name.
export function Frame({ heading, children }: { heading?: FrameHeading; children: ReactNode }) {
  return (
    <>
      <aside>
        <div className="brand">
          <span className="mark" aria-hidden="true">
            <b />
            <b />
            <b />
          </span>
          JobSleuth
        </div>
        <div className="sidefoot">
          <ThemeToggle />
        </div>
      </aside>
      <main>
        {heading && (
          <header>
            <h1>{heading.screen}</h1>
            <span>
              Snapshot <time dateTime={heading.today}>{formatSnapshotDate(heading.today)}</time>
            </span>
            {heading.source === "demo" && <span className="chip">Demo data</span>}
          </header>
        )}
        <div id="view">{children}</div>
      </main>
    </>
  );
}
