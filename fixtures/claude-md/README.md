# Pretend CLAUDE.md

A fictional `CLAUDE.md`, like everything in `fixtures/`: `candidate-profile.md`, laid out as a filled-in one is, with a
Candidate Profile section whose location lines sit apart, among other lines: Identity's Location line, Work style's
Work arrangement line, and three of the four items under Deal-breakers (two without a label), with one other section
after it. It is not named `CLAUDE.md` here, and doesn't live in `fixtures/job-search/`, because coding agents working in
this repository would load a file by that name as instructions. Tests copy it into a temporary folder as `CLAUDE.md`,
beside `fixtures/search-queries/rules.md` and `fixtures/job-evaluation/rules.md` at their places (`placeLocationFiles`);
to try a Location change run in the browser, copy `fixtures/job-search` into a temporary folder, put the three files
there at those paths, and set `JOB_SEARCH_DIR` to it.
