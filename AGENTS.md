# JobSleuth

A local web app where one person runs their job search: it shows ranked matches, pay, applications, deadlines and research from an exported snapshot, and (release 2) runs AI Job Search's commands through the user's own installed Claude Code. Release 3 adds installing it, and setting up and changing a profile on screen.

- What we're building now and why: `PRD-release-3.md`, and the rest of `PRD-release-2.md` in the order release 3 sets (release 1, complete: `PRD.md`)
- What's in and out of scope: `direction.md`
- Stack, how it runs, and the shape: `architecture.md`
- Conventions every change follows: `engineering.md`

Quick commands:
- `bun install` then `bun run dev`
- `bun run check` must pass before any pull request.
- `bun run stats` prints the bet's signal.

Only fictional data belongs in this repository. Never render snapshot, posting or Claude text as HTML. Never start the real Claude Code from a test, a script that CI runs, or while building a change: use the stand-in.
