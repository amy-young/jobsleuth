# JobSleuth release 2: run the whole job search from one screen

> **Release:** second release · **Kind:** local web app · **Owner:** amy-young · **Status:** approved by the owner, 2026-12-10
>
> **Release 3 (`PRD-release-3.md`, approved 2026-12-16) changes parts of this plan:** other people may install their own copy, JobSleuth may write a few named files itself, and Phase 5's profile and search lines move there. It also sets the order for Phases 3 to 5. Where the two differ, release 3 wins.
>
> Release 1 (`PRD.md`) built the screens. Release 2 makes them do the work. All five phases are in scope; the phases only set the build order.

## Problem

JobSleuth shows my job search but can't move it forward. To find jobs, score them, draft an application, record a result or prepare for an interview, I have to leave JobSleuth, open a code editor, start Claude Code in my job-search folder and type a command. Then I export a new snapshot by hand before JobSleuth shows what changed.

## Evidence

- Release 1 was opened on 2 of the first 8 days of its trial. Time was one reason. The other was that the screens weren't connected to anything I could act on (the owner's own account).
- The work itself is already built: AI Job Search, the framework in my job-search folder, has a tested Claude Code command for every step below.
- A trial on 2026-12-10 started Claude Code from outside the editor, in the job-search folder, on the owner's existing sign-in with no API key. It found every command this release needs. Claude asked a question, stopped, and carried on correctly once it was answered.
- Assumption: if the same steps are buttons on screens I already like, I'll use them instead of the editor. Validate with the bet below.

## Users and the job

- **Primary user:** the owner, one person, on their own Windows computer, with AI Job Search set up and Claude Code signed in.
- **Job:** When I sit down to work on my job search, I want to run each step from the screen that shows the results, so I never need a code editor.
- **Not for:** other people, shared or hosted use, or anyone without their own Claude Code sign-in.

## The bet

- **Hypothesis:** If JobSleuth can run my job search, I will run it there instead of in the editor.
- **Signal:** the number of runs finished from JobSleuth in the last 14 days, and how many of those were Apply runs that produced a CV and cover letter.
- **Command:** `bun run stats` keeps its three existing lines and adds two: `runs finished (last 14): <n>` and `applications drafted (last 14): <n>`.
- **Threshold:** at least 6 finished runs, including at least 1 application drafted.
- **Window:** the 14 days after Phase 2 merges and I connect it to my own job-search folder.
- **Wrong if:** fewer than 3 finished runs, or I go back to the editor for most of them.

## Outcome

- I click **Find jobs** and **Rank**, watch the progress, and see the new matches without exporting anything.
- I click **Apply** on a match, read the fit check, decide, answer Claude's questions, and review the finished CV and cover letter.
- I record what happened to an application, get follow-up notes drafted, and have Gmail checked for replies.
- I get an interview prep pack and can practice with a mock interview.
- I see my skill gaps and keep my profile and search preferences current.

## How it works

JobSleuth's local server starts the owner's own installed Claude Code in the job-search folder and gives it the matching AI Job Search command. AI Job Search stays the only place that knows how to search, score and write. JobSleuth starts a run, shows its progress, passes questions and answers back and forth, and refreshes the screens afterward.

- **`JOB_SEARCH_DIR`** names the job-search folder. When it's unset, JobSleuth shows the demo data and every run button is disabled with the reason.
- **Refreshing:** after a run, JobSleuth runs AI Job Search's own snapshot exporter, then reloads the screens. With `JOB_SEARCH_DIR` set, it reads the exporter's usual output file unless `SNAPSHOT_PATH` says otherwise.
- **A run** is one command from start to finish, including any questions it stops to ask.

## What may happen without asking

| Rule | What it covers |
|---|---|
| **No need to ask** (clicking the button is the permission) | Searching, reading and scoring postings, researching companies (never a posting or page at a link to this computer or the home network), saving those results in the job-search folder, writing a skill-gap report or an interview prep pack, and refreshing the snapshot |
| **Ask me first** | Starting to draft an application; changing an application's status, dates or notes; any change suggested by Gmail; any change to my profile or search preferences |
| **Show Allow / Deny** | Anything Claude asks to do that the rows above don't cover. The card shows the exact command, file or address |
| **Never, even if I click Allow** | Submitting an application, sending or drafting email, changing anything in Gmail, deleting my files, editing AI Job Search's own code, or reaching files outside the job-search folder |

Details that would otherwise be ambiguous:

- **Approving a draft covers its own files:** the CV, the cover letter, the saved posting, the new `drafted` tracker row, and cleanup of the temporary files made while building those PDFs. That cleanup isn't "deleting my files."
- **Profile files aren't "code."** The candidate profile, behavioral profile, interview examples and search queries sit beside AI Job Search's instructions. Those four files may change after I approve the exact change. Every other file in its instruction, agent, tool and settings folders may not.

## Invariants

- **Listens only on this computer.** JobSleuth answers only requests from its own page. Another website open in the same browser can't start, answer or stop a run.
- **JobSleuth makes no outside network calls itself.** Claude Code does, as it does today in the editor, and so does AI Job Search's own posting reader when Check for closed jobs starts it.
- **No API key and no sign-in handling.** JobSleuth uses the installed Claude Code as it is. It never reads, stores or asks for Claude credentials. If an API key is set in the environment, JobSleuth doesn't pass it on, so a run can't bill per use.
- **The "never" row is enforced by JobSleuth,** not just requested in a prompt. Job postings are written by strangers and may contain instructions aimed at Claude.
- **A run gets only what it needs.** It doesn't inherit the owner's other connected services or extra folders. Gmail is readable only during a Gmail check.
- **One run at a time.**
- **Everything from a snapshot, a posting or Claude is shown as text.** Markup and scripts never run. Links open only if they are http or https.
- **JobSleuth never edits the job-search files itself.** Changes are made by AI Job Search's commands and exporter.
- **Only fictional data in the repository,** including fixtures, tests, screenshots, issues and pull requests.
- **Tests never start the real Claude Code.** Every test passes with no sign-in, no API key and no network.

## Acceptance (whole release)

- [ ] I can find jobs, rank them, apply to one, record the result, prepare for an interview and review my skill gaps without opening a code editor.
- [ ] Every action in the "never" row is refused in a test that has the stand-in Claude attempt it.
- [ ] A request to start, answer or stop a run from any other website is refused.
- [ ] With `JOB_SEARCH_DIR` unset, every release 1 screen still works on the demo data.
- [ ] One command runs every test, on Windows and Linux.

## Phases

### Phase 1: Find jobs and rank them

- **Proves:** JobSleuth can safely run Claude Code and show the result.
- **Outcome:** I click a button, watch progress, and see new ranked matches.
- **Runs:** `/scrape`, `/rank`
- **Acceptance:**
  - [ ] The matches screen has **Find jobs** (with an optional focus, such as "product manager") and **Rank** buttons. Each starts its command in the job-search folder.
  - [ ] While a run is going, a run panel on every screen shows what's running, how long it has taken, and the latest step in plain English, with a **Stop** button. Other run buttons are disabled and say why.
  - [ ] Moving between screens or reloading the page doesn't interrupt a run or lose the panel.
  - [ ] When a run finishes, the snapshot is refreshed, the screens show the new data without a reload, and the panel shows Claude's closing summary. If Find jobs ends by offering more work, the run still counts as finished.
  - [ ] When Claude asks to do something not already allowed, the panel shows an Allow / Deny card with the exact action. Deny lets Claude continue without it. A request in the "never" row is refused automatically, and the panel says so.
  - [ ] **Stop** ends Claude and everything it started within 10 seconds, and the run shows as stopped. Closing JobSleuth does the same. A run cut off by a crash shows as interrupted the next time JobSleuth starts.
  - [ ] Each of these shows a plain message saying what to do, never a blank screen or endless spinner: Claude Code isn't installed; it isn't signed in; the job-search folder is missing or isn't an AI Job Search folder; the folder hasn't been trusted in Claude Code; the plan's usage limit is reached; the run fails; the exporter fails. If the exporter fails, the previous data stays on screen.
  - [ ] Every finished, stopped or failed run is saved in JobSleuth's own data folder with its type, times, result and closing summary. A run history list shows the last 20, and older ones 20 at a time.
  - [ ] `bun run stats` prints the two new lines.
- **Before Phase 2 is filed:** Phase 1 is merged. On my own data, one Find jobs run and one Rank run finish from JobSleuth and the new matches appear. I've also seen the run panel during a real run and either accepted it or asked for changes.

### Phase 2: Apply

- **Proves:** a run that stops for decisions works as well in JobSleuth as in the editor.
- **Outcome:** I go from a match to a finished CV and cover letter.
- **Runs:** `/apply`
- **Acceptance:**
  - [ ] Each match's details have an **Apply** button, and the applications screen has **Apply to another job** for a pasted link. Only http and https links are accepted.
  - [ ] The fit check appears in full, followed by **Draft it** and **Not this one**. Nothing is drafted before I choose, and Not this one ends the run with no files written.
  - [ ] If AI Job Search's posting check finds a problem, its warning appears first and I choose whether to go on.
  - [ ] When Claude asks anything else, the panel shows the question with any choices as buttons and a box for typing my own answer. My answer reaches the same run.
  - [ ] An unanswered question waits. If I restart JobSleuth, it's still there and I can answer it or end the run.
  - [ ] If Claude wants to add a fact to my profile, I see the exact wording and approve or decline it. Declining doesn't stop the application.
  - [ ] When it finishes, the panel shows Claude's checklist results and key decisions, and the CV and cover letter PDFs open from JobSleuth.
  - [ ] The documents also open later from the applications screen. JobSleuth opens only files inside the job-search folder's CV and cover letter folders.
  - [ ] The finished screen says the application has **not** been submitted and links to the posting.
- **Before Phase 3 is filed:** Phase 2 is merged, and I've drafted one real application from start to finish in JobSleuth.

### Phase 3: Status, follow-ups and Gmail

- **Proves:** JobSleuth can keep the search's records current.
- **Outcome:** I record what happened and never lose track of a reply.
- **Runs:** `/outcome`, `/outcome followup`, `/outcome stale`, `/gmail-sync`
- **Acceptance:**
  - [ ] Each application has an **Update status** button that takes what happened in my own words, shows the change it will make, and saves only after I confirm.
  - [ ] A drafted application has a **Mark as submitted** button that asks for the date, today by default.
  - [ ] Each due follow-up has a **Draft follow-up** button. I can ask for changes and copy the note. It's logged as sent only after I say I sent it.
  - [ ] **Clean up old applications** lists the quiet ones, and I choose which to close.
  - [ ] **Check Gmail** shows every suggested change as a row with the email's subject and date. Each starts unticked, and only the ones I tick are saved.
  - [ ] A Gmail check can search and read mail and nothing else. Tests show that sending, drafting, labeling, archiving and deleting are all refused.
  - [ ] If Gmail isn't connected, the message says how to connect it, and the rest of this phase still works.
- **Before Phase 4 is filed:** Phase 3 is merged, and one real status change and one real Gmail check have been confirmed in JobSleuth.

### Phase 4: Interview prep

- **Proves:** a long back-and-forth conversation works in JobSleuth.
- **Outcome:** I walk into an interview prepared for that company and stage.
- **Runs:** `/interview`
- **Acceptance:**
  - [ ] An application that is applied, at interview or at offer has a **Prepare for interview** button that asks for the stage, date, format and interviewers. Every one can be left blank.
  - [ ] The finished prep pack opens in JobSleuth as a readable page, with headings and lists and with markup shown as text, and stays available from that application. Packs for earlier stages stay too.
  - [ ] **Practice** runs a mock interview as a conversation: one question at a time, I type an answer, I get feedback. I can end it at any point.
  - [ ] New interview examples are saved to my profile only after I approve each one.
- **Before Phase 5 is filed:** Phase 4 is merged, and one prep pack and a three-question practice have been done on a real or test application.

### Phase 5: Skills and profile

- **Proves:** JobSleuth covers the upkeep that makes the next search better.
- **Outcome:** I see what to learn and keep my profile and search current.
- **Runs:** `/upskill`, `/expand`, `/setup --section search`
- **Acceptance:**
  - [ ] A new **Skills** screen shows the latest skill-gap report, with earlier ones listed by date, and a **Refresh** button. A match's details have **What would I need for this job?**
  - [ ] **Add to my profile** looks through my documents and shows what it found. Each item starts unticked, and only the ones I tick are added.
  - [ ] **Search preferences** lets me say what to change in my own words, shows the change, and saves after I confirm. The next Find jobs run uses it.
  - [ ] Before any profile or search-preference change is saved, a dated copy of the old file is kept in JobSleuth's own data folder.
- **Before the release is judged:** Phase 5 is merged and the bet's window has ended.

### Every phase

- [ ] New screens and panels follow `design-reference/`, work at 390 px and 1440 px in light and dark, and can be used with the keyboard alone. Progress and new questions are announced to screen readers.
- [ ] The hostile fixture covers the new text: progress lines, questions, Allow / Deny cards, summaries, prep packs and reports all show markup as text.

## Building it safely in the factory

- **A pretend job-search folder** in `fixtures/` with a fictional person, jobs and applications.
- **A stand-in Claude:** a small test program that answers the way Claude Code does. It can play a normal run, a question, a permission request, a forbidden request, a usage limit, a failure and a hang. `CLAUDE_PATH` chooses which program JobSleuth starts, and tests always set it.
- **A stand-in exporter,** so tests don't need Python.
- **After each phase,** the owner does a short hands-on check with real data. The factory can't see that data, so this is the only proof the real connection works.

## Before the factory starts

1. **Done 2026-12-10. Owner:** trust the job-search folder in Claude Code once.
2. **Update the project's ground rules in one pull request, with this PRD.** `direction.md`, `architecture.md`, `AGENTS.md` and `engineering.md` described release 1 as read-only, so the factory would have turned this release down.
3. **Done 2026-12-10. One real Find jobs run, started outside the editor.** It finished in about 3 minutes on the existing sign-in with no API key, found 19 new jobs and saved them. It didn't need the page-reading tool that was missing from the first trial. Four combined shell commands weren't on its approved list; each was denied, and Claude carried on with simpler ones.
4. **Done 2026-12-10. Prove the Allow / Deny connection with a small test.** In a throwaway folder, Claude Code passed its permission requests to another program. Allow and Deny worked, a deny rule blocked the action without asking, an approved change to a file inside the protected `.claude` folder went through, and a multiple-choice question was answered. The details are in `architecture.md` under "Runs".
5. **File Phase 1 only.** Each later phase is filed after the one before passes its check.

## Non-goals

- **Accounts, sharing, hosting, API keys or other AI agents.** Colleagues were a non-goal here; release 3 reverses that.
- **`/html-report` and `/notion-sync`:** other ways to view the search, which is JobSleuth's job.
- **`/add-portal` and `/add-template`:** rare setup that edits the framework itself.
- **`/reset`:** it erases the profile or documents.
- **First-time `/setup`:** AI Job Search is already set up. Release 3 adds it.
- **Submitting applications or sending messages.** The owner always does these.
- **Scheduled or unattended runs.** Every run starts with a click.
- **Editing the CV or cover letter inside JobSleuth.** The files open in their usual apps.
- **A desktop app or installer.** Release 3 adds an installer.

## Open questions

- [ ] **Do these runs count against the plan's normal limits?** The trial reported the subscription's own limits, which suggests yes, but Anthropic's documentation doesn't say. Compare usage before and after the real Find jobs run.
- [ ] **Is the bet's threshold right** (6 runs, 1 application, 14 days)? It's a proposal. Settle when the owner approves this PRD.
- [ ] **What should a several-minute run feel like?** It can't be settled on paper. Phase 1 ships a simple panel and its gate is the decision.
- [x] **Does JobSleuth fold into the job-search framework?** No. It stays a separate repository so the factory never touches real data. Settled 2026-12-10.
