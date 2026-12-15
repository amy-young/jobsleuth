# A pretend job-search folder

Fictional, like everything in `fixtures/`. `JOB_SEARCH_DIR=fixtures/job-search` with
`CLAUDE_PATH=fixtures/stand-in-claude.ts` lets JobSleuth run without the real ones.
It has no `CLAUDE.md` or `.claude/`, which coding agents working in this repository would load, so it has no job
types; `fixtures/search-queries/README.md` says how to try Find jobs with some.
`tools/export_snapshot.py` is a placeholder that is never run: JobSleuth only checks that it is there, and the
stand-in exporter (`PYTHON_PATH=fixtures/stand-in-exporter.ts`) runs in its place.
`cv/` and `cover_letters/` hold one fictional one-page PDF each, Northwind's CV and cover letter from
`demo-snapshot.json`, so they open from the applications screen. The other applications' documents are left out on
purpose, so opening one shows the message for a missing file.
`tools/posting_guard.py` is a placeholder too: its being there is what makes `python tools/posting_guard.py` AI Job
Search's own to JobSleuth's policy, and the stand-in exporter plays it. `.agents/skills/demo/cli/src/cli.ts` stands in
for a portal's posting reader, for jobs whose `portal` is `demo` (as in `fixtures/closed-check-snapshot.json`): it
answers by the posting link's path (`/closed/`, `/open/`, `/signin/`, `/likely/`, `/missing/`, `/error/`, `/hang/`, `/hostile/` for a line aimed at AI tools that the stand-in guard warns of, `/gated/`, which
waits for the file `STAND_IN_READER_GATE` names, `/nodescription/` for the reader's `(no description)` placeholder, as a
sign-in page reads, or
any link at `slow.example.com` for a slow-down; any other path gives a posting with no Status line, as a site that doesn't say) and never reaches the network. It has no `SKILL.md`, so no coding
agent loads it as a skill. To see Check for closed jobs, add `SNAPSHOT_PATH=fixtures/closed-check-snapshot.json`; for Check them now,
`SNAPSHOT_PATH=fixtures/posting-check-snapshot.json`.
