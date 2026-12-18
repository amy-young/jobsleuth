# Direction

JobSleuth is a local web app where one person runs their AI-assisted job search. It shows the search (ranked matches, pay, applications, deadlines, research) and, from release 2, runs each step by starting the user's own installed Claude Code in their own AI Job Search folder. From release 3, other people can install their own copy and set up their job search on screen.

## It is
- A view of the user's job search, read from one exported snapshot file.
- Buttons that run AI Job Search's existing commands: find, rank, apply, record results, check Gmail, prepare for interviews, review skills and keep the profile current.
- A place to watch a run, answer its questions, approve or decline what it asks to do, and read what it produced.
- A place to see and change what the search runs on: pay, places, job titles, what to avoid, documents and profile (release 3).
- For one person per install, on their own computer, with their own Claude Code sign-in.

## It is not
- A second copy of AI Job Search: searching, scoring and writing rules live in that framework's commands, never here.
- A general editor of job-search files. JobSleuth itself writes only what release 3 names: uploaded documents and their readable copies, the pay targets file, and the two avoid lists, each when the user uploads or presses Save; and, when the user approves it, exactly the change Claude suggested on My profile, in every place shown. AI Job Search's commands and exporter, and other changes by Claude that the user approves, do everything else.
- Something that submits applications, sends or drafts email, or runs on a schedule. The user clicks every run and sends everything themselves.
- Something that handles Claude sign-ins or API keys, or calls a model directly.
- Online or shared: no hosting, accounts or telemetry, and no install used by more than one person.
- A desktop app. Release 3's install scripts and icon open the same local web page.
- A home for real data: the repository only ever holds fictional data.

## Principles
- Safety beats convenience: postings, snapshots and Claude's own output are untrusted, so they are always shown as text, and links open only when they are http or https.
- Hard limits are enforced in code. What a run may never do is refused by JobSleuth, even if the user clicks Allow.
- Anything that changes the user's records is confirmed first. Anything unexpected is asked.
- Every name, number and date on screen comes from the data. A value typed into a component is a bug.
- One question, one glance: each screen answers a question the user asks during a search session.

## Current release
Release 3: see `PRD-release-3.md`, which also sets the order for what's left of release 2 (`PRD-release-2.md`, Phases 3 to 5). Release 1, the screens, is complete: see `PRD.md`. Where they differ, the later release wins.
