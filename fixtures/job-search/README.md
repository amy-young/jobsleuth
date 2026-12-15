# A pretend job-search folder

Fictional, like everything in `fixtures/`. `JOB_SEARCH_DIR=fixtures/job-search` with
`CLAUDE_PATH=fixtures/stand-in-claude.ts` lets JobSleuth run without the real ones.
It has no `CLAUDE.md` or `.claude/`, which coding agents working in this repository would load, so it has no job
types; `fixtures/search-queries/README.md` says how to try Find jobs with some.
`tools/export_snapshot.py` is a placeholder that is never run: JobSleuth only checks that it is there, and the
stand-in exporter (`PYTHON_PATH=fixtures/stand-in-exporter.ts`) runs in its place.
`.agents/skills/demo/cli/src/cli.ts` stands in for a portal's posting reader, which Check them now pipes into
`tools/posting_guard.py` (played by the stand-in exporter): it makes up a posting from the link's path, reaching no
network. `/hostile` gives a line aimed at AI tools, which is worth a closer look; `/missing` doesn't load; `/gated` and
`/hang` are for the tests. It has no `SKILL.md`, so it is no skill.
`cv/` and `cover_letters/` hold one fictional one-page PDF each, Northwind's CV and cover letter from
`demo-snapshot.json`, so they open from the applications screen. The other applications' documents are left out on
purpose, so opening one shows the message for a missing file.
