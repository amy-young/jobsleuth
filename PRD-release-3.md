# JobSleuth release 3: colleagues install it and set up their job search from the screen

> **Release:** third release · **Kind:** local web app · **Owner:** amy-young · **Status:** approved by the owner, 2026-12-16. Where this and release 2 differ, release 3 wins.
>
> Release 2 (`PRD-release-2.md`) runs the job search from JobSleuth for the owner, whose AI Job Search is already set up. Release 3 lets a colleague get from nothing to a working job search without a terminal after install or a code editor at any point.

## Problem

Colleagues of the owner want to use JobSleuth with AI Job Search for their own job searches, but today only someone who already knows the tools can start. Setting it up means installing developer tools, cloning repositories, opening a terminal, starting Claude Code, typing `/setup`, and putting documents into the right folders by hand. AI Job Search's setup also can't read Word files, and it learns writing style only from past cover letters in LaTeX. Most colleagues have none of those skills or files.

## Evidence

- The first outside tester is due to install it by hand in December 2026, and other colleagues follow once installing works (#137).
- Release 2's run engine already works on the owner's own data: Find jobs, Rank and Apply run from JobSleuth with no editor (Phases 1–2 merged by 2026-12-14).
- Release 2's question cards already take a typed answer ("Or type your own answer", one line, up to 500 characters), so JobSleuth can already carry part of a conversation.
- AI Job Search's `/setup` already reads a documents folder, cross-checks documents against each other, shows every change before writing, and is built to be re-run as documents are added.
- Assumption: colleagues who can't use a terminal will finish setup if it is a checklist plus a conversation on screen. Validate with the first testers.

## Users and the job

- **Primary user:** a colleague of the owner, often non-technical, on a Windows computer or a Mac. Signed in to Claude Code with their own Claude account, on a plan that includes Claude Code.
- **Job:** When I start my job search, I want to hand over my documents and answer questions in my own words, so the tool knows me well enough to find and apply to the right jobs, without learning developer tools.
- **Also:** the owner, who installs it for colleagues and answers their questions.
- **Not for:** hosted or shared use (every install is one person's, on one computer), anyone without a Claude account that includes Claude Code.

## The bet

- **Hypothesis:** If install is one guided step and setup happens on screen, a colleague reaches a finished first Rank run without the owner touching their keyboard.
- **Signal:** of the first testers, how many reach "Ready to find jobs" and finish a first Rank run on their own. Each install is local and JobSleuth makes no outside calls, so this is counted by asking each tester, not by telemetry.
- **Threshold:** 3 of the first 4 testers (owner, 2026-12-16).
- **Wrong if:** the owner has to run a terminal step for most testers after the install step.

## Outcome

- I run one installer, sign in to Claude once, and from then on open JobSleuth from a desktop icon.
- I see a setup checklist that shows what I've given it, what it has read, and what's still missing or out of date.
- I upload my resume, LinkedIn PDF and any writing I think represents me (cover letters, blog posts, reports), in Word or PDF.
- I answer setup's questions in my own words, one at a time, and approve each part of my profile before it's saved.
- With an old or partial resume I can still start, and the checklist tells me what to update.
- I update JobSleuth with one button when a new feature lands.

## How it works

Everything in release 2 stays. JobSleuth's local server also saves uploads into the colleague's own job-search folder, under `documents/<slot>/`, and starts AI Job Search's `/setup` as a new **Setup** run type. AI Job Search stays the only place that knows how to build a profile.

- **The checklist** reads its state from the job-search folder (which files are in `documents/`, which profile files still hold template text) and from JobSleuth's upload log. Nothing is tracked only in the browser.
- **The upload log** in JobSleuth's own data folder records each upload: slot, file name, size, when it was uploaded, and which Setup run read it.
- **Gaps:** a Setup run ends with a closing report that lists each gap or conflict in a fixed format (for example "Your CV ends in 2023; LinkedIn shows a 2024 role"). JobSleuth turns each line into a checklist item marked *Needs update*, shown as text.

## What may happen without asking

Release 2's table stands, with these additions:

| Rule | What it covers |
|---|---|
| **No need to ask** (the upload is the permission) | Saving an uploaded file into its `documents/` slot, making a readable copy of a Word file beside it, recording it in the upload log |
| **No need to ask** (pressing Save is the permission) | Writing the pay targets file, **Companies to skip** and **Roles and pay to avoid** from My profile and preferences |
| **Ask me first** | Each change Claude suggests from **Update** on My profile and preferences (shown exactly), each change Claude suggests from a My profile section's request box (Location and work style, Career areas, Professional profile), or from Pay's offer to update the rules that still use the old pay, shown with every place it changes and approved once for all of them, each profile section a Setup run wants to write (shown in full), replacing an existing upload with a new version, removing an upload |
| **Never, even if I click Allow** | Saving an upload anywhere but its `documents/` slot, opening or running an uploaded file, a form save writing anything but its own file or list, a Setup run or an **Update** on My profile and preferences writing any file outside setup's own list, a My profile change run reading or changing anything but its section's places, any part of `CLAUDE.md` but the Candidate Profile section's location lines and pay-figure lines, each only from its own section's change run (Location and work style, Pay) |


Details that would otherwise be ambiguous:

- **Setup's own list** of files it may write after approval: the seven files in `.claude/skills/job-application-assistant/`, `CLAUDE.md`, `cv/main_example.tex` and `.claude/skills/job-scraper/search-queries.md`. Nothing else in the instruction, agent, tool or settings folders.
- **A new version doesn't erase the old one.** Replacing an upload keeps the previous file with its date, so setup can still compare them.

## Invariants

- Release 2's invariants stand, with one change: **"JobSleuth never edits the job-search files itself"** becomes "JobSleuth writes only uploaded files and their readable copies, only into `documents/<slot>/`, and, when the person presses Save, the pay targets file and the two lists on My profile and preferences, and, when the person approves it, exactly the change Claude suggested on My profile, in every place shown. Every other change is made by AI Job Search's commands, or by Claude once the person approves the exact change."
- **One named exception to "JobSleuth makes no outside network calls itself":** the **Update** button that installs a new version (Phase 1) starts Git and Bun, which download it. Nothing is sent about the person or their search.
- **Uploads stay on this computer.** They go from the page to the local server and nowhere else. The upload endpoint answers only JobSleuth's own page, like every other action.
- **An upload is checked by its content, not its name:** allowed types are PDF, Word (.docx), plain text and Markdown. Anything else is refused with the reason. A size cap applies: 20 MB per file.
- **File names are cleaned** before saving: no folder parts, no hidden or control characters, no names that Windows reserves.
- **Uploaded text is untrusted,** like a job posting: shown as text, never run, and passed to Claude as data.
- **Only fictional data in the repository,** including the test documents used for uploads.

## Acceptance (whole release)

- [ ] A colleague with a clean Windows account, and one with a Mac, goes from the installer to a finished first Rank run without a terminal after install and without a code editor.
- [ ] Every "never" action above is refused in a test, with the stand-in Claude attempting the Setup-run ones.
- [ ] An upload request from any other website is refused.
- [ ] With `JOB_SEARCH_DIR` unset, every earlier screen still works on the demo data.
- [ ] The install guide has no owner-specific paths, names or data.

## Phases

### Profile phase: My profile and preferences (added 2026-12-16; built first, since it needs no uploads)

- **Proves:** people can see and change what their job search runs on.
- **Outcome:** one page shows the information the search uses now, and lets me change it.
- **Design (owner, 2026-12-16):** `design-reference/profile-page.html` in the jobsleuth repository. Summary cards are the landing page, and each opens a detail view that shows one section at a time. Its dashed boxes marked *Later* are not in this phase.
- **Acceptance:**
  - [ ] **My profile** is a screen in the navigation. Its cards are Pay, Location and work style, Career areas, Search exclusions, Professional profile, Skills, and Resume and sources. Each shows what is in the files now and what it affects: searches, scores or applications.
  - [ ] Pay, **Companies to skip** and **Roles and pay to avoid** are form fields, saved by JobSleuth when I press Save, Add or Remove.
  - [ ] Location rules, career areas and the profile are shown part by part, as they are in the files. I say what to change in my own words, see my request, the rule now, what Claude would change and every place it changes, and then approve it, reword my request or decline.
  - [ ] The profile says which parts are used for scores and which only for applications.
  - [ ] Resume and sources lists the documents on file, with dates. Nothing can be added or replaced here until Phase 2.
  - [ ] When a pay change leaves an old figure in the profile, evaluation or location rules (`CLAUDE.md`, `01-candidate-profile.md`, `04-job-evaluation.md`, `search-queries.md`), the page offers to update them, with approval. Scoring reads those, not the pay file.
  - [ ] An approved location change reaches every copy of the rule: `search-queries.md`, `04-job-evaluation.md` and `CLAUDE.md`.
  - [ ] Before any of these files changes, a dated copy is kept in JobSleuth's own data folder.
  - [ ] Find jobs searches every career area unless I choose one.
- **Already in place:** AI Job Search reads pay from `pay_targets.json` at the top of the job-search folder: `floor`, `target` (the form's target) and `optimum` (the form's ideal), whole thousands a year, with 0 < floor <= target <= optimum.
- **Not in this phase:** adding or replacing documents (Phase 2), benefits, choices for pay below the minimum or not listed, pausing a career area, scoring existing jobs again, score weights, several search profiles, a detailed skills list.
- **Before Phase 1 is filed:** this phase is merged, and the owner has changed one form field and approved one Claude change on their own data.

### Phase 1: Install and update

- **Proves:** a non-technical colleague can get JobSleuth and AI Job Search running.
- **Outcome:** one guided install, a desktop icon, and an Update button.
- **Acceptance:**
  - [ ] An install script for Windows installs Git, Bun, Python (with the `python-docx` package for Word copies) and MiKTeX if they're missing, downloads JobSleuth and the colleague install source of AI Job Search, builds JobSleuth, and puts a **JobSleuth** icon on the desktop. Running it again changes nothing that's already in place.
  - [ ] The guided step walks through Claude Code's first sign-in and trusting the job-search folder, and checks both worked.
  - [ ] The icon starts JobSleuth and opens it in the browser. If it's already running, the icon just opens the page. If the port is taken, the message says what to do.
  - [ ] **Update** (in JobSleuth) pulls the latest JobSleuth and AI Job Search, rebuilds and restarts, never touching the colleague's documents or profile. It is disabled while a run is going.
  - [ ] The install guide (#137) covers prerequisites, the Claude plan needed, what to do when a work account or work computer goes away (sign in with another plan; copy the job-search folder first), and how to report a problem.
  - [ ] The same on a Mac (macOS 13 or later): an install script, an icon, and the automated checks, which today run on Windows and Linux only.
- **Before Phase 2 is filed:** Phase 1 is merged, and one tester has installed it on a clean Windows machine and one on a Mac, with every snag fixed or filed.

### Phase 2: Setup checklist and uploads

- **Proves:** colleagues can hand over their documents safely without Claude involved.
- **Outcome:** I see what setup needs, upload it, and see what I've given.
- **Acceptance:**
  - [ ] On first open with an empty profile, JobSleuth shows the **Setup** screen. Afterward it stays reachable from the navigation.
  - [ ] Document slots: **Resume/CV**, **LinkedIn profile (PDF)** with how to export it (Profile → More → Save to PDF), **Writing samples** (cover letters, blog posts, reports: anything the colleague thinks sounds like them), **Reference letters**, **Projects**, **Past applications**.
  - [ ] Each slot lists what was uploaded: file name, date, and *Not read yet* or *Read by setup on <date>*. Each file can be replaced or removed, with a confirmation.
  - [ ] A Word file is kept as uploaded, plus a readable copy that setup uses. A PDF with no readable text (a scan) is accepted but marked "setup can't read this scan; upload a text version if you have one."
  - [ ] Each checklist item shows *Not started · Uploaded · Read · Needs update · Skipped* (optional items only), and **Ready to find jobs** appears once a resume or LinkedIn PDF, job titles and location are in place. Everything else improves results but doesn't block.
  - [ ] Upload works by drag-and-drop and by a file button, with the keyboard alone, at 390 px and 1440 px.
- **Before Phase 3 is filed:** Phase 2 is merged, and a tester has uploaded their real documents.

### Phase 3: Build my profile

- **Proves:** setup's conversation works in JobSleuth.
- **Outcome:** I answer in my own words and approve my profile, section by section.
- **Runs:** `/setup` (Path A, documents folder)
- **Acceptance:**
  - [ ] **Build my profile** on the Setup screen starts a Setup run that reads every uploaded document.
  - [ ] Setup's questions appear one at a time in a conversation view that keeps the earlier questions and answers on screen. Answers can be several lines. Suggestions (such as job titles setup proposes) appear as chips I can tap to add, and I can always type my own.
  - [ ] Before each profile section is saved, I see exactly what will be written and approve or decline it. Declining one section doesn't stop the others.
  - [ ] Before any profile file changes, a dated copy of the old file is kept in JobSleuth's own data folder.
  - [ ] I can stop partway. The checklist shows what's done, and **Continue setup** picks up from what's missing.
  - [ ] Each gap or conflict in the closing report becomes a *Needs update* item with its sentence.
  - [ ] Writing samples feed the writing-style file, labelled with the sample each note came from.
- **Before Phase 4 is filed:** Phase 3 is merged, and a tester has built their profile on screen and finished a first Rank run.

### Phase 4: Keep it current

- **Proves:** the profile improves as the colleague adds material.
- **Outcome:** a new resume or new writing updates my profile, and my search stays current.
- **Runs:** `/setup` again, `/setup --section search`
- **Acceptance:**
  - [ ] Uploading a new or replacement document offers **Update my profile**, which re-runs setup. Only new or conflicting content is proposed, each with approve or decline.
  - [ ] A *Needs update* item clears when a later Setup run no longer reports it.
  - [ ] **Update my search** lets me say what to change in my own words, shows the change, and saves after I confirm. The next Find jobs run uses it.
  - [ ] This phase replaces release 2 Phase 5's **Add to my profile** and **Search preferences** lines. Release 2 Phase 5 keeps its Skills screen.

### Every phase

- [ ] Release 2's "Every phase" lines apply: `design-reference/`, 390 px and 1440 px, light and dark, keyboard alone, screen-reader announcements.
- [ ] The hostile fixture covers the new text: file names, checklist items, setup questions, chips and closing reports all show markup as text.

## Building it safely in the factory

- **A pretend colleague:** fictional resume, LinkedIn PDF, Word file, scanned PDF, blog post and report in `fixtures/`, plus a blank AI Job Search folder.
- **The stand-in Claude** learns a Setup run: questions with suggestions, section approvals, a decline, a stop partway, a closing report with gaps, and a hostile run that tries to write outside setup's list.
- **After each phase,** a tester does the hands-on check on their own computer, not only the owner.

## Before the factory starts

1. **Done. A clean install source of AI Job Search:** the public `amy-young/job-search-kit`, with blank templates and no personal data. Its `documents/writing/` folder holds writing samples.
2. **Done with this PRD. Update the ground rules:** `direction.md`, `architecture.md`, `AGENTS.md`, `engineering.md`, and the release 2 non-goals this release reverses.
3. **Order:** the Profile phase, then Phases 1 to 3 (install, uploads, build my profile), then release 2 Phase 3 (status, follow-ups, Gmail), then release 2 Phase 4 (interview prep, reusing Phase 3's conversation view), then Phase 4 in place of release 2 Phase 5's profile lines, then release 2 Phase 5's Skills screen. The owner may move interview prep up. File one phase at a time, each after the one before passes its check.

## Non-goals

- **Hosting or a shared server.** Every install is one person's, on their own computer.
- **ChatGPT or other AI services.** AI Job Search is built on Claude Code; porting is its own project.
- **Salary benchmarking setup** (optional in AI Job Search).
- **Editing profile text, job titles or location rules directly in a form.** Those changes go through Claude and approval. Pay and the two avoid lists are form fields (owner, 2026-12-16).
- **Central usage stats.** JobSleuth makes no outside calls; testers report.
- **`/add-portal`, `/add-template`, `/reset`.** Same as release 2.
- **Submitting applications or sending messages.** Same as release 2.

## Open questions

- [x] **Which Claude sign-in?** For this test, each person's own paid Claude account, in their own unmodified Claude Code. The free plan doesn't include Claude Code. Check with Anthropic before promoting, selling or hosting JobSleuth. Settled 2026-12-16 (#137).
- [x] **Mac support?** Yes, in Phase 1. Settled 2026-12-16.
- [x] **Is the bet right?** Yes, 3 of the first 4 testers. Settled 2026-12-16.
- [x] **Upload size cap:** 20 MB per file. Settled 2026-12-16.
- [x] **Release order:** see "Before the factory starts". Settled 2026-12-16.
