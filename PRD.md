# JobSleuth: answer "what should I do next in my job search?" in one place

> **Release:** first release · **Kind:** web app · **Owner:** amy-young

## Problem

A job seeker running an AI-assisted search ends up with the useful data spread across a tracker spreadsheet, a ranked list of matched roles, per-company research notes and generated reports. Answering everyday questions ("which strong match also meets my pay target?", "who should I follow up with this week?", "which roles have a location problem?") means opening several files or asking a coding agent to dig through them. The cost is minutes every time, and questions that go unasked because the answer is too far away.

## Evidence

- The owner's job-search workspace already produces this data in four places: a tracker CSV, ranked matches, company research files and HTML reports (the owner's own setup).
- The owner built a single-file mockup of a combined view and used it, which is why this release exists (the owner's own account).
- An exporter already turns the workspace into one plain-data snapshot file with a published schema and fictional demo data, so the app reads one file, not four (the owner's own build).
- Assumption: having the answers on one screen means the owner opens it instead of the spreadsheet or a coding agent. Validate with the bet below.

## Why build it, and why now

The switch: one local screen that shows ranked matches, pay against the owner's own targets and the reasons behind each flag, instead of a spreadsheet plus a chat session. Now: the search is live and applications are going out, so the questions come up daily and the value is highest during the next few weeks.

## Users and the job

- **Primary user:** the owner, one person on their own computer, mid job search, with an exported snapshot of their search.
- **Job:** When I sit down to work on my job search, I want to see my best matches and what needs doing, so I can spend my time applying instead of hunting through files.
- **Not for:** recruiters, teams sharing a search, people who want job postings scraped or applications sent for them.

## The bet

- **Hypothesis:** If I ship JobSleuth, I will open it to answer my job-search questions on most days, because it puts ranked matches and pay against my targets on one screen.
- **Signal:** the number of distinct days in the last 14 on which I opened JobSleuth with my own snapshot (opens with the demo data do not count).
- **Command:** `bun run stats` prints, one per line: `days used (last 14): <n> of 14`, `opens (last 14): <n>`, `last opened: <date | none>`. With no data it prints zeros and `none`. Phase 1 builds this command.
- **Threshold:** at least 10 of 14 days.
- **Window:** the 14 days after Phase 2 (the designed match list) merges and I point it at my own snapshot. Moved from Phase 1 on 2026-12-02: the bare Phase 1 list is not a fair test of daily use.
- **Wrong if:** I use it on fewer than 5 of 14 days, or I keep going back to the spreadsheet or a coding agent for questions it is meant to answer.

## Outcome

- I open one local page and see my job matches ranked by fit, each with its pay verdict against my own floor, target and optimum.
- I can open any match and see why it ranked where it did: strengths, gaps and any flags with their reasons.
- I can see which applications need a follow-up and which deadlines are close.
- I can compare research and benefits across the companies I'm looking at.
- Everything on screen comes from my snapshot: swapping in a different snapshot changes every name, number and date.

## Invariants

- My job-search data never leaves my computer: the app only listens on this machine and makes no outbound network calls.
- The app never writes to my job-search workspace or the snapshot. It only reads them.
- Text from the snapshot is always shown as text. Markup or scripts in a posting or research note never run.
- Links open only if they are http or https.
- My real snapshot and anything derived from it are never committed. The repository holds only fictional demo data.
- The app starts and every test passes with no API keys set.

## Acceptance

- [ ] With my own snapshot, the job matches, applications, research and reports screens all show my data, and no name, count or date on any screen is hard-coded.
- [ ] A snapshot whose text fields are full of markup, script tags and `javascript:` links renders every one of them as visible text, and clicking nothing opens or runs anything unexpected.
- [ ] Opening a match shows its strengths, gaps and flags with reasons, and closing it returns me to where I was.
- [ ] Follow-ups (due ones marked) and deadlines within the snapshot's closing window are listed, soonest first.
- [ ] `bun run stats` shows days used and opens for the last 14 days.
- [ ] One command runs every test, and CI runs it on every pull request.

## Phases

### Phase 1: Ranked matches on one screen

- **Proves:** a snapshot goes in and a trustworthy ranked list comes out, and real use can be counted.
- **Outcome:** I start the app and see my job matches ranked by fit, each with title, company, fit score and pay verdict.
- **Acceptance:**
  - [ ] The app starts with one command and shows the job matches from the snapshot, ranked by fit, each with title, company, fit score and the snapshot's precomputed pay verdict (shown as given, never recalculated). Equal fit scores keep snapshot order. With no snapshot set, it shows the demo data and says "Demo data" on screen.
  - [ ] With `SNAPSHOT_PATH` set to my own snapshot file, it shows my matches instead, and a job title containing markup such as `<img src=x onerror=alert(1)>` appears as that literal text.
  - [ ] `bun run stats` exists and prints its three lines, with zeros and `none` on a fresh clone. Each page load with my own snapshot records one open, and a day counts as used if it has at least one open, by local date. Demo opens don't count, and the counts survive a restart.
  - [ ] With `SNAPSHOT_PATH` pointing at a missing or invalid file, the page shows a message naming the problem and the path, not a blank screen.
  - [ ] One command runs every test, and CI runs it on every pull request.
- **Before Phase 2 is filed:** Phase 1 is merged, the app shows my own snapshot's matches, and `bun run stats` shows 1 day used after one open.

### Phase 2: Looks like JobSleuth

- **Proves:** the match list is pleasant and scannable enough to open every day.
- **Outcome:** my matches show as designed cards I can scan for fit, pay and location without opening anything.
- **Acceptance:**
  - [ ] The app uses the colours, type, spacing and light and dark themes in `design-reference/jobsleuth.css`, with the Inter font bundled in the repo so no font request leaves the machine.
  - [ ] Each match is a card showing rank, title, company, a fit bar with its score, and a pay chip with the posted range (for example "$182K–$250K"), coloured by verdict in the brand palette: optimum green (the fit score's green), target or floor the default purple chip, below floor amber, not listed grey.
  - [ ] Pay verdicts and flags read as plain English everywhere ("Below floor", "No pay listed"), never as a raw code such as `total_comp_below_floor`.
  - [ ] Each card shows its location and a location chip: "Location OK" when the location passes, otherwise the flag's short reason (for example "On-site 4+ days", "Office days unstated").
  - [ ] The page is usable at 390 px wide, and text meets WCAG AA contrast in both themes.
- **Before Phase 3 is filed:** Phase 2 is merged and my own snapshot's matches show as cards with pay and location chips.

### Phase 3: Decide on a match

- **Proves:** the list is enough to decide what to apply to.
- **Outcome:** I can find a match and see why it ranked where it did.
- **Acceptance:**
  - [ ] Clicking a match opens its details: strengths and gaps as lists, each flag with its reason, pay details and a posting link. Escape closes it and focus returns to the match.
  - [ ] Typing in a search box narrows the list to matches whose title, company or location contain the text; a "Location OK only" toggle hides matches with a location flag; and I can sort by fit, pay or newest.
  - [ ] A posting link that isn't http or https shows as plain text, not a link.
  - [ ] When the snapshot is older than the out-of-date threshold, a notice says the data may be out of date and shows its date. The threshold is 14 days unless I set `STALE_AFTER_DAYS` to another whole number of days; an invalid value falls back to 14 and the notice says so.
  - [ ] Every control can be reached and used with the keyboard alone.
- **Before Phase 4 is filed:** Phase 3 is merged and I can find and open any demo match using only the keyboard.

### Phase 4: Applications and deadlines

- **Proves:** JobSleuth answers "what do I do today?", not just "what's out there?".
- **Outcome:** I see my applications, follow-ups due and deadlines in one place.
- **Acceptance:**
  - [ ] An applications screen lists each application with company, role, stage and dates. Its fit score is labelled differently from the match list's, so the two are never confused.
  - [ ] Follow-ups are listed with the due ones marked and first, and roles closing within the snapshot's closing window (`thresholds.closingWindowDays`) are listed soonest first, with how many days are left as of the snapshot's date.
  - [ ] Drafts at least as old as the snapshot's stale-draft threshold are marked as stale.
  - [ ] Moving between the matches and applications screens, or reloading the page, keeps each screen's search and sort.
- **Before Phase 5 is filed:** Phase 4 is merged and the demo data's follow-ups and deadlines appear in date order.

### Phase 5: Research and reports

- **Proves:** the research I've gathered is usable when deciding between companies.
- **Outcome:** I can compare companies and ask a few built-in questions.
- **Acceptance:**
  - [ ] A research screen shows one card per company with its sources as links, and a benefits table compares the companies side by side. Missing values say "Not found".
  - [ ] A reports screen answers built-in questions (benefits comparison, pay ranking against my targets, upcoming deadlines, keyword search) from suggestions or typed keywords, and an unmatched question lists the available reports.
- **Before Phase 6 is filed:** Phase 5 is merged and the research and reports screens show the demo data's companies.

### Phase 6: Overview

- **Proves:** one glance at the start of a session says where the search stands.
- **Outcome:** I open an overview and see my numbers, my top fit scores and my top three matches, all from my snapshot.
- **Acceptance:**
  - [ ] An overview screen (`#overview`) has the page heading "Overview" with a one-line subtitle. It is reachable from the sidebar nav, and the match list stays the screen the app opens on.
  - [ ] Four stat tiles in the reference's `.metrics` style, each with a caption under its number: ranked matches (the number of jobs in the snapshot, caption "Passed search criteria"), top fit score (the highest job score, captioned with that match's company, or "Not scored" when no job has a score), drafted applications (the snapshot's `stats.buckets.Drafted`, amber `.amber` tile, caption "Awaiting submission") and researched companies (the number of research entries, caption "Benefits on file"). Tiles use the reference's accent tiles (`.violet`, `.mint`, `.amber`, `.blue`) and pass AA contrast in both themes.
  - [ ] A "Top fit scores" bar chart (the reference's `.bars`/`.barrow`/`.track`) shows the three highest-scoring matches, highest first, each labelled with its company and title and showing its score, on a fixed 0–100 scale. Equal scores keep snapshot order, and unscored matches are left out.
  - [ ] Below it, the top three matches by fit show as the same cards as the match list, with pay and location chips, and a "View all N" link (N is the number of matches in the snapshot) goes to the match list.
  - [ ] A short "Ask your job search" panel links to the Reports screen (Phase 5). It is a link, not a second reports feature, and it uses no AI or API key.
  - [ ] Every number and name comes from the snapshot: swapping the demo snapshot for another changes every tile number, the top fit score's company caption, every bar, every card and the "View all N" count, and a test proves it with two fixtures. The heading, subtitle and the other three captions are fixed text.
  - [ ] With fewer than three matches (or none), the screen shows what there is and says so, never an empty gap or an error.
  - [ ] The screen works at 390 px wide (tiles in two columns, bars and cards stacked) and with the keyboard alone.
- **Before the release is judged:** Phase 6 is merged and the bet's 14-day window is running.

## Non-goals

- A desktop app or installer. This release runs as a local web page.
- Editing anything: tracker status, notes or applications stay read-only.
- An AI "ask your job search" feature or any API key.
- Running the exporter from the app. I refresh the snapshot myself.
- Hosting it online, accounts, or sharing a search with other people.
- A phone layout beyond "usable at 390 px wide".

## Open questions

- [ ] Confirm: the snapshot is chosen by an environment variable holding a file path outside the repository, with the demo file as the default. Settle by trying it on the first day of real use. Agreed 2026-12-01 as the starting assumption.
- [x] "Out of date" means older than 14 days by default, and the owner can change it with `STALE_AFTER_DAYS`. Settled 2026-12-02: the right age depends on the industry, so it is the user's call.
- [ ] Confirm: the two fit scores (match ranking vs tracker) stay separate and are labelled differently rather than reconciled. Settle in Phase 4 review. Agreed 2026-12-01 as the starting assumption.
- [ ] Does this repository later fold back into the job-search framework as its app, or stay separate? Settle after the bet is judged.
