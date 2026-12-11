# Architecture

## Stack
- Bun, TypeScript (strict), React + Vite for the UI, Hono on Bun for the server, SQLite through `bun:sqlite` for the usage log, `bun test` for tests.
- The bootcamp's supported stack: same commands on Windows, macOS and Linux.

## How it runs
- Install: `bun install`
- Develop: `bun run dev` (Vite dev server for the UI with the API server beside it)
- Start (production mode): `bun run start`, reading the port from `PORT` (default 3000), listening on 127.0.0.1 only
- Health: `GET /health` answers `200 ok` once the app is ready
- Test everything: `bun run check` (`tsc --noEmit`, then `bun test`). CI runs exactly this.
- The bet's command: `bun run stats`

## Choosing the snapshot
- `SNAPSHOT_PATH`: absolute path to a snapshot JSON file. When it is unset, the server uses `fixtures/demo-snapshot.json` and the UI says "Demo data".
- `STALE_AFTER_DAYS`: whole days (1 or more) after which the page says the snapshot may be out of date, counted in local calendar days from the snapshot's `today`. Default 14; an invalid value falls back to 14 and the page says so.
- The user's real snapshot lives outside this repository (in their job-search workspace). It is read, never copied in, never written.

## Shape
- Browser UI -> HTTP API -> snapshot file (read-only) and SQLite file (usage log). Release 2 adds runs: HTTP API -> the user's installed Claude Code -> their job-search folder (see "Runs").
- `src/server/snapshot.ts`: reads the snapshot file, checks `schemaVersion` major is 1 and that the whole snapshot fits the shape of `schema/snapshot.schema.json` (through `snapshotSchema.ts`), and returns it with its source (`demo` or `own`) and the out-of-date threshold parsed from `STALE_AFTER_DAYS`. A file that is missing, unreadable, not JSON, a different major version or not fitting the schema's shape is answered as a problem naming why and the path, not a broken screen; a shape problem also names where in the file it is (such as `jobs[0]` or `closingSoon.items[1].deadline`).
- `src/server/snapshotSchema.ts`: the one reader of the schema. It walks a parsed snapshot against it and lists each place it breaks the schema's types, required fields, allowed values, minimums or calendar dates (`format: "date"`). It does not check `pattern` (URL, id and version formats; links are `safeLink`'s to decide) and allows unknown extra fields, so fields a newer 1.x exporter adds still load.
- `src/server/app.ts`: `/health`; `GET /api/snapshot` returns the snapshot, its source and `staleAfter` (the out-of-date threshold in days, and the raw `STALE_AFTER_DAYS` when it fell back), or a 500 with `{ problem, path }` when the snapshot cannot be used; `POST /api/opened` records an `opened` event only when the source is `own`.
- `src/server/db.ts`: the SQLite file and its tables (additive changes only), and `EVENT_TYPES`, the one list of event names.
- `src/web/`: the React UI. `App.tsx` fetches the snapshot and routes between its screens by the URL's hash, read through `screens.ts` (the one list of screens): `#overview` (first in the nav), `#jobs` (job matches, also what an empty or unknown hash opens, so the app still opens on the match list), `#applications`, `#research` and `#reports`; in-app links take their hash from it (`screenHref`). The match cards and their details dialog are one component, `MatchCards.tsx`, which the match list and the overview both render. `SnapshotScreen` stays mounted across screen changes and holds each screen's search and sort (and the reports screen's question box), so they survive a visit elsewhere; `sessionState.ts` also keeps them in the tab's sessionStorage, so they survive a reload (an invalid stored value falls back to the default).
- `scripts/stats.ts`: the bet's command. It reads `opened` events and prints the PRD's three lines, the same format with no data.
- `schema/snapshot.schema.json`: the contract with the exporter. Types in `src/shared/snapshot.ts` follow it.
- `fixtures/`: fictional snapshots only (`demo-snapshot.json`; tests add a hostile one with markup in every text field).
- Tests are `*.test.ts` beside the code.

## Runs (release 2, being built)

A run is one AI Job Search command started from JobSleuth. This section is the design to build to, and each phase replaces it with what was built.

- **Settings:** `JOB_SEARCH_DIR` is the user's AI Job Search folder; unset means demo data and no runs. `CLAUDE_PATH` is the Claude Code program to start, default `claude`. Tests always set it to the stand-in.
- **Starting Claude Code:** start the program directly with a list of arguments, never through a shell. Use print mode with streaming JSON output, in the job-search folder, and continue a conversation with its session id. Remove API-key variables from the run's environment so it uses the user's own sign-in. Never use bare mode, which ignores that sign-in.
- **The browser never supplies a command.** It names a run type, a job or application id, and the user's answers as plain text. The server owns the list of commands and looks up the posting link itself.
- **Permission requests and questions** arrive through Claude Code's permission prompt tool (`--permission-prompt-tool`), a small local MCP server JobSleuth provides. The request names the tool and its input. The reply is JSON text: `{"behavior":"allow","updatedInput":...}` or `{"behavior":"deny","message":...}`. A multiple-choice question arrives the same way as the tool `AskUserQuestion`; the reply allows it with an added `answers` object mapping each question's text to the chosen label. All of this was confirmed by a trial on Claude Code 2.1.337. The reply format isn't in Anthropic's documentation, so keep it behind one module.
- **Three layers decide what a run may do:** deny rules passed at start, which Claude Code applies before asking anyone; JobSleuth's own policy, a pure function that answers allow, deny or ask; then the user. A request the policy doesn't recognize is asked, never allowed.
- **Limited reach:** load only the job-search project's settings (`--setting-sources project`) and only the connected services that run type needs (`--strict-mcp-config`; the Gmail check is the one exception and must deny every other service).
- **Commands:** send the command through standard input, so no shell can rewrite it. The job search is listed as `/job-scraper`, its folder's name; the PRD calls it `/scrape`.
- **Combined shell commands:** Claude often joins several commands into one script, which no safe rule can approve. Ask it at the start of each run to use one command at a time, and let anything else become an Allow / Deny card. Denying one doesn't end the run.
- **After a run:** start the folder's own `tools/export_snapshot.py`, then have the page fetch the snapshot again. Found jobs join the match list only once ranked; until then the snapshot carries just their count (`ranking.new`), so after Find jobs say how many are waiting to be ranked.

## Data
- Snapshot (read-only): candidate, pay targets and thresholds, ranking counts, jobs (each with fit score, pay with a precomputed verdict, strengths, gaps, location and language flags), applications, follow-ups, drafts, closing soon, research and benefits, research alerts, stats, warnings, and `generatedAt`.
- JobSleuth's own data: one SQLite file. The `events` table (type, time) today; release 2 adds run history and, in phase 5, dated copies of profile files. JobSleuth itself writes nowhere else.
- The data folder (`DATA_DIR`, default `data/`) is never committed.

## Boundaries
- No secrets and no API keys. JobSleuth never reads or stores Claude credentials.
- JobSleuth makes no outbound network calls itself; the Claude Code it starts does. Fonts and assets are bundled; nothing loads from a CDN.
- Single user on localhost, so no accounts. Because JobSleuth can start programs, every API request must have a local `Host`, and every request that changes something must also prove it came from JobSleuth's own page. Listening on 127.0.0.1 alone doesn't stop another website in the same browser.
- Snapshot, posting and Claude text is untrusted: rendered as React text only. No `dangerouslySetInnerHTML`, `innerHTML` or `eval` anywhere.
- External links: only `http:` and `https:`, opened with `target="_blank"` and `rel="noopener noreferrer"`.

## Decisions deferred
- Desktop shell (Tauri) and installers: not in release 2.
- Whether the two fit scores are reconciled in the exporter: Phase 3 review.
