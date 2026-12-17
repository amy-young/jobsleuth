# Pretend job evaluation rules

Fictional `04-job-evaluation.md` files, like everything in `fixtures/`: `rules.md`, with location rules, deal-breakers,
a Weighing section holding a Flexibility line in the list under a bold `**Life situation alignment:**` label, as AI Job Search's own file has it, and one other section; and `logistics.md`, laid out as AI Job Search's own file is, with its location rules and
deal-breakers under "### 4. Location & Logistics (Pass/Fail + Notes)" between sections 3 and 5. They live here, not in `fixtures/job-search/.claude/`, which coding agents working in this repository would
load. Tests copy one into a temporary folder at `.claude/skills/job-application-assistant/04-job-evaluation.md`, beside
`fixtures/search-queries/rules.md` at `.claude/skills/job-scraper/search-queries.md`; to try a Remember run in the
browser, copy `fixtures/job-search` into a temporary folder, put both files there at those paths, and set
`JOB_SEARCH_DIR` to it.
