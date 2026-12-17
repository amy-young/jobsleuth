# Pretend profiles

Fictional job-search folders for My profile, like everything in `fixtures/`. Nothing here belongs to a real person.

- `full/`: a filled-in profile. Its Location Filter has a line labelled for each chip, one with no label, and one that
  says "borderline" mid-sentence, which gets none, one in bold labelled by a closing `- acceptable`, and an intro
  sentence that is no entry. Each exclusion list starts with AI Job Search's instruction sentence. The candidate
  profile has a Headlines part, bold, and `###` headings.
- `blank/`: setup's template text as AI Job Search's kit leaves it (`[YOUR_CITY]`, `[YOUR_PRIMARY_ROLE_TYPE]`, empty
  exclusion sections holding only their instruction sentence), and no `pay_targets.json`, as in the kit.
- `hostile/`: markup and instructions aimed at Claude in every heading, line, part and pay key; its pay isn't a number.
  Its first Location Filter line is bold, so a card's preview shows bold around markup.

Each folder holds the files flat: `pay_targets.json` (not in `blank/`), `search-queries.md`, `01-candidate-profile.md`,
`02-behavioral-profile.md` and `03-writing-style.md`. They live here, not under a `.claude/` folder, which coding agents
working in this repository would load. Tests copy them into a temporary folder at their real places
(`.claude/skills/job-scraper/search-queries.md`, `.claude/skills/job-application-assistant/01-candidate-profile.md`
and so on) and make the `documents/` files themselves. To see one in the browser, copy `fixtures/job-search` into a
temporary folder, put these files there at those places, and set `JOB_SEARCH_DIR` to it.
