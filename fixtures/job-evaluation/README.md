# Pretend job evaluation rules

A fictional `04-job-evaluation.md`, like everything in `fixtures/`, with location rules, deal-breakers and one other
section. It lives here, not in `fixtures/job-search/.claude/`, which coding agents working in this repository would
load. Tests copy it into a temporary folder at `.claude/skills/job-application-assistant/04-job-evaluation.md`, beside
`fixtures/search-queries/rules.md` at `.claude/skills/job-scraper/search-queries.md`; to try a Remember run in the
browser, copy `fixtures/job-search` into a temporary folder, put both files there at those paths, and set
`JOB_SEARCH_DIR` to it.
