# Engineering

- **One command checks everything:** `bun run check` runs type checks and every test. Every change keeps it green.
- **Tests:** every behavior change comes with a test that fails without it. Tests live beside the code as `*.test.ts`. Server and data tests use `bun test` against in-memory SQLite and fixture files; UI logic (sorting, filtering, formatting, link checks) lives in plain functions with their own tests.
- **Untrusted text:** snapshot, posting and Claude strings are rendered as React text only; Claude's closing summary is Markdown built into React elements by `src/web/summaryMarkdown.ts`, never parsed as HTML. Never use `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML` or `eval`; a test greps `src/` and fails if one appears. Every screen gets a test that renders the hostile fixture and asserts the markup shows as text.
- **Links:** a single helper decides whether a URL may be a link (http and https only). Every link goes through it.
- **No hard-coded data:** no company names, counts, dates or currency amounts in components. Pay verdicts and wording come from the snapshot's targets and each job's pay.
- **Fixtures are fictional:** never add real job-search data to the repository, in fixtures, tests, screenshots or pull request text.
- **Runs everywhere:** commands and scripts work on Windows, macOS and Linux, and CI runs the checks on Linux and Windows (and on macOS from release 3 Phase 1). No bash-only scripts, no hard-coded paths or separators. Tests close every file and database handle before deleting temporary folders.
- **Dependencies:** add one only when it removes real work. Say why in the pull request.
- **Data:** never commit the data folder or a real snapshot. Schema changes to the usage log are additive.
- **Failures are never silent:** any snapshot that does not load (missing, unreadable, not JSON, the wrong schema version, or not matching its schema anywhere in the file) shows a clear message naming the problem, where in the file it is, and the path; a value a load-failure message quotes from the snapshot (such as the found schema version or a value outside its allowed list), and a key from the snapshot that the schema does not name (such as a sector name in an issue's location), is shown as escaped text, capped. A failed `opened` write is logged and never breaks the page.
- **UI state follows the server:** screens render from what the API returned, never from a copy taken before the request.
- **Event names live in one list:** `EVENT_TYPES` in `src/server/db.ts`; code imports it rather than typing the strings.
- **Runs:** tests use the stand-in Claude and the pretend job-search folder, never the real ones, and need no sign-in or network. Every rule in the "What may happen without asking" tables of `PRD-release-2.md` and `PRD-release-3.md` has a test. Start programs with an argument list, never a shell string. Stopping a run stops everything it started, on Windows too. Every run ends in a recorded state: finished, stopped, failed or interrupted.
- **Writing job-search files (release 3):** JobSleuth writes only the files `PRD-release-3.md` names, each from one function that checks the real path first, keeps a dated copy in JobSleuth's own data folder, and leaves the rest of the file exactly as it was. Tests write only to temporary copies of the fixtures.
- **Secrets:** none. If one is ever added, it comes from the environment and `.env.example` lists it with a fake value.
- **UI:** every screen works at 390 px wide; every control is keyboard-reachable with a visible focus ring; text contrast is at least 4.5:1; motion respects `prefers-reduced-motion`.
- **Small changes:** one outcome per pull request.
