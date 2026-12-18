# Pay figures left in the rules

Fictional files, like everything in `fixtures/`, for Pay's offer to update the rules that still write old pay after a
pay save. `pay_targets.json` says 85, 105 and 125 (thousands a year), and each rule file writes those figures as AI Job
Search's files do (`$85K`, `$85,000`, `$125K+`), on lines about the owner's own pay and on lines that only look like pay:

- `claude-instructions.md`, put in place as `CLAUDE.md` (a file by that name here would be loaded by coding agents
  working in this repository): Candidate Profile's Salary line and a Deal-breakers line hold the owner's pay; its Work
  arrangement line holds the target as `$105,000`; a line in How to work, outside Candidate Profile, holds `$85K`.
- `01-candidate-profile.md`: the Salary line, and a budget the owner once managed.
- `04-job-evaluation.md`: the pay rules, and an example posting.
- `search-queries.md`: Roles and pay to avoid, and an employer's range under Notes.

Tests copy them into a temporary job-search folder at their places (`placePayFiles`). To try Pay's offer in the
browser, copy `fixtures/job-search` into a temporary folder, put these files there at those paths, and set
`JOB_SEARCH_DIR` to it.
