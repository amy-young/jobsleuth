import type { ReactNode } from "react";
import { type LoadedSnapshot, waitingToScore } from "../shared/snapshot";
import { type StatusPill, SUMMARY_SEPARATOR, screenSummary, statusPill } from "./headerText";
import { RunControls } from "./RunControls";
import { RunPanel } from "./RunPanel";
import { SCREENS, type ScreenKey, screenName } from "./screens";
import { useTheme } from "./theme";

/** What the header is about: the screen, the snapshot it shows, and the time the snapshot's age is judged at. */
export interface FrameHeading {
  screen: ScreenKey;
  loaded: LoadedSnapshot;
  now: Date;
}

// Icon plus words, never colour alone: the icon is decoration, the words say it.
const PILL_ICONS: Record<NonNullable<StatusPill["icon"]>, ReactNode> = {
  check: <path d="M3 8.5l3 3 7-7" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5V8l2.5 1.5" />
    </>
  ),
};

function Pill({ pill }: { pill: StatusPill }) {
  return (
    <span className={`statuspill ${pill.tone}`}>
      {pill.icon && (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          {PILL_ICONS[pill.icon]}
        </svg>
      )}
      <span>
        {pill.words}
        {pill.time && (
          <>
            {SUMMARY_SEPARATOR}
            <time dateTime={pill.time.dateTime}>{pill.time.text}</time>
          </>
        )}
      </span>
    </span>
  );
}

// The header a loaded snapshot's screens open with: the screen's name as the page's h1 and its summary line, then the
// snapshot status pill and the run buttons. Its words and counts are headerText.ts's. In this order it is read and
// tabbed through: name, pill, Find jobs, Score new jobs, then the run panel and the screen.
function Header({ screen, loaded, now }: FrameHeading) {
  const summary = screenSummary(screen, loaded.snapshot);
  return (
    <header>
      <div className="headtitle">
        <h1>{screenName(screen)}</h1>
        {summary && (
          <p className="headsummary">
            {summary.map((part, i) => (
              <span key={part.text}>
                {i > 0 && SUMMARY_SEPARATOR}
                {part.strong ? <strong>{part.text}</strong> : part.text}
              </span>
            ))}
          </p>
        )}
      </div>
      <div className="headactions">
        <Pill pill={statusPill(loaded, now)} />
        <RunControls waiting={waitingToScore(loaded.snapshot)} />
      </div>
    </header>
  );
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
// show, the screen nav and the header (Header). A nav button sets the URL's hash, which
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
        {heading && <Header {...heading} />}
        <RunPanel snapshot={heading?.loaded.snapshot ?? null} hidden={heading?.loaded.hidden} />
        <div id="view">{children}</div>
      </main>
    </>
  );
}
