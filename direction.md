# Direction

JobSleuth is a local, read-only web page that shows one person their AI-assisted job search (ranked matches, pay against their targets, applications, deadlines and company research) from a single exported snapshot file.

## It is
- A viewer for one snapshot file the user exports from their own job-search workspace.
- Ranked job matches with pay verdicts against the user's own floor, target and optimum.
- The reasons behind each ranking and flag, shown plainly.
- Applications, follow-ups and deadlines, soonest first.
- Company research and benefits, side by side.

## It is not
- A desktop app or installer (a later release).
- An editor: it never changes the tracker, the snapshot or the workspace.
- An AI assistant: no "ask" feature, no API keys, no model calls.
- A scraper or exporter: the user produces the snapshot outside the app.
- Online: no hosting, accounts, sharing or telemetry.
- A home for real data: the repository only ever holds fictional demo data.

## Principles
- Safety beats convenience: snapshot text is untrusted (much of it came from job postings), so it is always shown as text, and links open only when they are http or https.
- Every name, number and date comes from the snapshot. A value typed into a component is a bug.
- One question, one glance: each screen answers a question the user asks during a search session.
- Read-only: if a feature needs to write somewhere other than the app's own usage log, it belongs to a later release.

## Current release
See `PRD.md`.
