import type { ReactNode } from "react";
import type { IsoDate, SnapshotSource } from "../shared/snapshot";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { RunPanel } from "./RunPanel";
import { SCREENS, type ScreenKey, screenName } from "./screens";
import { useTheme } from "./theme";

/** What the header names: the screen, the snapshot it shows and where that came from. */
export interface FrameHeading {
  screen: ScreenKey;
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

// The page shell every answer renders in: the sidebar with the brand and theme toggle, and, once there is a snapshot to
// show, the screen nav and a header naming the screen and the snapshot date. A nav button sets the URL's hash, which
// is what decides the screen (see screens.ts); aria-current marks the current one, and the CSS styles that attribute.
// The run panel is part of the shell, so it shows on every screen and before there is one.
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
        {heading && (
          <nav aria-label="Screens">
            {SCREENS.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-current={s.key === heading.screen ? "page" : undefined}
                onClick={() => {
                  location.hash = s.hash;
                }}
              >
                {s.name}
              </button>
            ))}
          </nav>
        )}
        <div className="sidefoot">
          <ThemeToggle />
        </div>
      </aside>
      <main>
        {heading && (
          <header>
            <h1>{screenName(heading.screen)}</h1>
            <span>
              Snapshot <time dateTime={heading.today}>{formatSnapshotDate(heading.today)}</time>
            </span>
            {heading.source === "demo" && <span className="chip">Demo data</span>}
          </header>
        )}
        <RunPanel />
        <div id="view">{children}</div>
      </main>
    </>
  );
}
