# Land policy

`land_gate` is `shadow`: the gate asks the maintainer before every merge and records what this policy would have done. Nothing lands by this policy alone until the maintainer switches the gate to `policy`.

## A ready change may land without asking when all of these hold

- CI's `check` job passed on both ubuntu-latest and windows-latest at the change's head commit.
- The pull request merges cleanly into its landing branch.
- It touches none of these: `.github/workflows/`, `schema/`, `.archon/`, `PRD.md`, `design-reference/`, `bun.lock`, or the dependency lists in `package.json`.

Anything else is asked.

## How it is merged

Squash merge, with the branch deleted.

## After landing

CI's `check` job passes on the landing branch at the merge commit.
