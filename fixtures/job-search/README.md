# A pretend job-search folder

Fictional, like everything in `fixtures/`. `JOB_SEARCH_DIR=fixtures/job-search` with
`CLAUDE_PATH=fixtures/stand-in-claude.ts` lets JobSleuth run without the real ones.
It has no `CLAUDE.md` or `.claude/`, which coding agents working in this repository would load.
`tools/export_snapshot.py` is a placeholder that is never run: JobSleuth only checks that it is there, and the
stand-in exporter (`PYTHON_PATH=fixtures/stand-in-exporter.ts`) runs in its place.
