# Pretend job types

Fictional `search-queries.md` files, like everything in `fixtures/`: four job types (with a heading that isn't one,
numbers out of order and a later section to ignore), three, setup's placeholders only, and hostile names; and
`rules.md`, the four job types with the Companies to skip, Location Filter and Roles and pay to avoid sections a Remember
run may change. They live here, not in `fixtures/job-search/.claude/`, which coding agents working in this repository would load. Tests copy one
into a temporary folder at `.claude/skills/job-scraper/search-queries.md`; to see one in the browser, copy
`fixtures/job-search` into a temporary folder, put the file there at that path, and set `JOB_SEARCH_DIR` to it.
