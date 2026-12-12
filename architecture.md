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

## Trying a run without the real Claude Code
Set two variables, and the stand-in plays a Rank run in a pretend job-search folder. `STAND_IN_RUN` picks another run; `fixtures/stand-in-claude.ts` lists them. `STAND_IN_RUN=ask` shows an Allow / Deny card and refusals with their reasons.
- PowerShell: `$env:JOB_SEARCH_DIR = "fixtures/job-search"; $env:CLAUDE_PATH = "fixtures/stand-in-claude.ts"; bun run dev`
- Elsewhere: `JOB_SEARCH_DIR=fixtures/job-search CLAUDE_PATH=fixtures/stand-in-claude.ts bun run dev`

## Choosing the snapshot
- `SNAPSHOT_PATH`: absolute path to a snapshot JSON file. When it is unset, the server uses `fixtures/demo-snapshot.json` and the UI says "Demo data".
- `STALE_AFTER_DAYS`: whole days (1 or more) after which the page says the snapshot may be out of date, counted in local calendar days from the snapshot's `today`. Default 14; an invalid value falls back to 14 and the page says so.
- The user's real snapshot lives outside this repository (in their job-search workspace). It is read, never copied in, never written.

## Shape
- Browser UI -> HTTP API -> snapshot file (read-only) and SQLite file (usage log). Release 2 adds runs: HTTP API -> the user's installed Claude Code -> their job-search folder (see "Runs").
- `src/server/snapshot.ts`: reads the snapshot file, checks `schemaVersion` major is 1 and that the whole snapshot fits the shape of `schema/snapshot.schema.json` (through `snapshotSchema.ts`), and returns it with its source (`demo` or `own`) and the out-of-date threshold parsed from `STALE_AFTER_DAYS`. A file that is missing, unreadable, not JSON, a different major version or not fitting the schema's shape is answered as a problem naming why and the path, not a broken screen; a shape problem also names where in the file it is (such as `jobs[0]` or `closingSoon.items[1].deadline`).
- `src/server/snapshotSchema.ts`: the one reader of the schema. It walks a parsed snapshot against it and lists each place it breaks the schema's types, required fields, allowed values, minimums or calendar dates (`format: "date"`). It does not check `pattern` (URL, id and version formats; links are `safeLink`'s to decide) and allows unknown extra fields, so fields a newer 1.x exporter adds still load.
- `src/server/app.ts`: `/health`; `GET /api/snapshot` returns the snapshot, its source and `staleAfter` (the out-of-date threshold in days, and the raw `STALE_AFTER_DAYS` when it fell back), or a 500 with `{ problem, path }` when the snapshot cannot be used; `POST /api/opened` records an `opened` event only when the source is `own`. `GET /api/run`, `POST /api/run` and `POST /api/run/stop` read, start and stop the run, and `POST /api/run/answer` (`{ id, allow }`) answers a waiting request (see "Runs"). `src/server/ownPage.ts` guards every `/api` route.
- `src/server/runs.ts` and the files it uses: the run (see "Runs").
- `src/server/db.ts`: the SQLite file and its tables (additive changes only), and `EVENT_TYPES`, the one list of event names.
- `src/web/`: the React UI. `App.tsx` fetches the snapshot and routes between its screens by the URL's hash, read through `screens.ts` (the one list of screens): `#overview` (first in the nav), `#jobs` (job matches, also what an empty or unknown hash opens, so the app still opens on the match list), `#applications`, `#research` and `#reports`; in-app links take their hash from it (`screenHref`). The match cards and their details dialog are one component, `MatchCards.tsx`, which the match list and the overview both render. `SnapshotScreen` stays mounted across screen changes and holds each screen's search and sort (and the reports screen's question box), so they survive a visit elsewhere; `sessionState.ts` also keeps them in the tab's sessionStorage, so they survive a reload (an invalid stored value falls back to the default). `RunContext.tsx` follows the run for the whole page, `RunPanel.tsx` shows it in the `Frame` every screen renders in, and `RunButton.tsx` starts one.
- `scripts/stats.ts`: the bet's command. It reads `opened` events and prints the PRD's three lines, the same format with no data.
- `schema/snapshot.schema.json`: the contract with the exporter. Types in `src/shared/snapshot.ts` follow it.
- `fixtures/`: fictional snapshots only (`demo-snapshot.json`; tests add a hostile one with markup in every text field), a stand-in for Claude Code (`stand-in-claude.ts`, playing the runs in `runs/`) and a pretend job-search folder (`job-search/`).
- Tests are `*.test.ts` beside the code.

## Runs (release 2, being built)

A run is one AI Job Search command started from JobSleuth. Rank is built: started, watched and stopped, with what it asks for allowed, denied or put to the owner. The rest, under "Still to build", is the design to build to, and each change replaces it with what was built.

### Built

- **Settings:** `JOB_SEARCH_DIR` is the user's AI Job Search folder; unset means demo data and no runs. `CLAUDE_PATH` is the Claude Code program to start, default `claude`. Both are read at each start. A script file (`.cmd`, `.bat`, `.ps1`) is refused, since Windows runs those through a shell. `src/testSetup.ts`, loaded before every test, sets `CLAUDE_PATH` to the stand-in.
- **One run, held by the server** (`src/server/runs.ts`, shape in `src/shared/run.ts`): the page asks for it every second while it goes on, so reloading loses nothing. That includes the requests waiting for the owner (`asks`) and what was refused and why (`refused`). Anything that goes wrong after a start, such as a missing folder or program, is a failed run with a sentence, so the panel is the one place that shows it. It is not saved yet, so restarting JobSleuth forgets it. The page (`src/web/runFollow.ts`) keeps the run it was following: once the server stops answering, or comes back without that run, it shows as stopped.
- **The keeper** (`src/server/runKeeper.ts`): the server starts one small process per run and holds its standard input open; the keeper starts Claude Code. When that input closes, the keeper ends everything under it. Stop closes it, and the operating system closes it however the server ends, so there is no shutdown code anywhere else. What "everything" means is in `src/server/processTree.ts`: a job object on Windows, a child subreaper on Linux, both through `bun:ffi`. A source change under `bun run dev` restarts the server, so it ends a run too.
- **Starting Claude Code** (`src/server/claudeCommand.ts`): the program is started directly with a list of arguments, never through a shell, in print mode with streaming JSON output, in the job-search folder. API-key variables are removed from its environment so it uses the user's own sign-in. Never use bare mode, which ignores that sign-in. The keeper itself starts in JobSleuth's folder, because Bun reads `.env` and `bunfig.toml` from where it starts; whatever Bun starts in the job-search folder (the relay, and the stand-in) gets `--no-env-file` and JobSleuth's own `bunfig.toml` (`BUN_IN_FOLDER` in `permissionPrompt.ts`).
- **What a run may do: three layers.**
  1. **Deny rules** (`src/server/runRules.ts`), passed at start, which Claude Code applies before its allow rules; the tools each run type has; and the little it may do unasked. They are made from the lists in `runPolicy.ts`. Rules on shell commands match text, so they are not a wall alone, and reading or writing outside the folder is blocked as well.
  2. **JobSleuth's policy** (`src/server/runPolicy.ts`): the one owner of which programs, files, script options and tools are refused, allowed or asked about. `decide` answers allow, deny (`never`, `phase` or `question`) or ask, and never allows a shell command (the folder's own settings approve the ones that need no question). Paths are followed as the system would (`..`, links, junctions, `~`, drives, Git Bash `/c/`, `file:stream`, trailing dots and spaces, case on Windows and macOS). A request it doesn't recognize is asked for tools, files and addresses, but not for shell programs: a shell command is read by `shellCommands.ts` only in a plain grammar (words, `&&`, `||`, `;`, `|`, newlines and redirects; no assignments, subshells, groups, background jobs, variables, substitutions or here-documents), and every program in it must be on JobSleuth's list. The list is the readers in `READERS` (cat, head, tail, ls, dir, wc, grep, stat, du, diff, jq, echo, pwd, which, date, cut, basename, dirname, realpath, true, false: none has an option that runs a command or writes a file), `cd` with one folder, and AI Job Search's own scripts run plainly: a `tools/` script as the program or straight after python, node or bun, and `bun run .agents/skills/<portal>/cli/src/cli.ts`, by relative or full path, with nothing in front. Anything else is refused, never asked, even when the folder's settings approve it, because the hook sees it first; the refusal tells Claude what it may use instead. The list grows only by a change to the code. Every file such a command names must be inside the folder, including a long option's value after `=` and any part of a short-option word after its first letter (`-f<path>`, `-uf<path>`); a word too long to be a file name is just text. A program named by a path is never a reader, and writing with `>` to a file a run saves without a question (in `job_scraper/` or `company_research/`) is refused, so a saved file can't become code. Program names match in any version (`python3.12`, `pythonw`). The start-up deny rules still name the programs and options in `REFUSED_PROGRAMS` and `REFUSED_OPTIONS`, as a text-matching first layer. Phase 1 refuses changes to the tracker (`job_search_tracker.csv`), `documents/`, `cv/`, `cover_letters/` and the four profile files under `.claude/skills/` (confirmed by the owner on 2026-12-11); "never" covers submitting, email, Gmail and every other connected service, deleting, AI Job Search's instructions, agents, tools and settings, and anything outside the folder.
  3. **The owner**: whatever the policy asks about waits as an Allow / Deny card in the run panel. Allow is put to the policy again, so it can't turn a refusal into an allow. Deny lets Claude carry on without it. Each run asks Claude to use one plain command at a time; a joined one is asked about, never approved by JobSleuth. Stop, the end of the run, or Claude Code giving up clears the cards.
- **How Claude Code reaches the policy** (`src/server/permissionPrompt.ts`, the only file that knows these formats, and `permissionRelay.ts`): each run opens a listener on 127.0.0.1 with a random token. Claude Code starts the relay for two things: a PreToolUse hook on every tool call, before its own rules, so the policy also sees what the folder's settings approve (it can only refuse, and a hook that fails refuses, `onFailure: "block"`); and the permission prompt tool (`--permission-prompt-tool mcp__jobsleuth__permit`, a stdio MCP server given by `--mcp-config`) for whatever nothing allowed or denied. Its reply is JSON text: `{"behavior":"allow","updatedInput":...}` with the input unchanged, or `{"behavior":"deny","message":...}`. That reply format was confirmed by a trial on Claude Code 2.1.337 but isn't in Anthropic's documentation; the hook's `args` and `onFailure` come from the documentation, untried. The token only lets a caller ask: answers come only from the page, through `POST /api/run/answer`. `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT=0` lets a card wait as long as the owner takes. The connector rule is `mcp__claude_ai_*`, not `mcp__*`, which would also remove the prompt tool; the policy refuses every other MCP call.
- **Questions:** a multiple-choice question (`AskUserQuestion`) isn't among a run's tools, and the policy refuses one with a message to carry on, so the run goes on and the panel says "Question not answered". Answering them is Phase 2.
- **Reading Claude** (`src/server/claudeStream.ts`): the only file that knows the output format. It finds the steps, refusals and result, and words what a request wants (`wanted`), for cards and refusals alike: the exact command, file or address, whole, with control and direction-changing characters shown as escapes. A refusal JobSleuth hears of only from Claude Code is listed with no reason, once per tool use.
- **Who may start one** (`src/server/ownPage.ts`): every API request must have a local `Host`, and one that changes something must have an `Origin` that matches it. Vite's proxy leaves `Host` alone so this holds in development too.
- **The browser never supplies a command.** It names a run type; the server owns the list of commands.
- **Limited reach:** only the job-search project's settings (`--setting-sources project`) and no connected service (`--strict-mcp-config`).
- **Commands** go in through standard input, so no shell can rewrite them.

### Still to build

- **More from the browser:** a job or application id, and the user's answers as plain text. The server looks up the posting link itself. A conversation continues with its session id.
- **Answering questions** (Phase 2): a multiple-choice question arrives through the permission prompt tool as the tool `AskUserQuestion`; the reply allows it with an added `answers` object mapping each question's text to the chosen label (confirmed by the trial). The documentation says that from 2.1.199 an allow from the prompt tool becomes a deny for tools that need user interaction: check this first.
- **Connected services:** only those a run type needs. The Gmail check is the one exception to none, and must deny every other service.
- **Commands:** the job search is listed as `/job-scraper`, its folder's name; the PRD calls it `/scrape`.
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
