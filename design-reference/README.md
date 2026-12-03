# Design reference

`jobsleuth.css` holds the styles from the original JobSleuth mockup. It is the source of truth for colours, type, spacing and the light and dark themes. It contains no data.

## Layout

- **Sidebar** (`aside`, 214 px, fixed; stacks on top under the small-screen breakpoint): brand mark and "JobSleuth" name, the screen nav (`nav`, active item marked), and a footer with the theme toggle.
- **Main** (`main`): a header with the current screen name and the snapshot date (`header`, `time`), then the screen.
- **Match list**: a `.grid` of cards (3 columns, 2 and then 1 on smaller screens).
- **Match card** (`.job`, a button): a top row (`.cardtop`) with the company and the fit score (`.score`, for example "79 fit"), then the title (`h3`), the location with a pin icon (`.place`), and a bottom row (`.bottom`) with the pay range in bold and "Details".
- **Chips** (`.paychip`, `.flag`, `.pill`): small rounded labels on the tint colour.
- **Fit bars** (`.track` with an inner `i` sized to the score).
- **Details** open in a `dialog`.

## Colours

Theme tokens are the custom properties on `:root` (light) and `html.dark` (dark): `--bg`, `--panel`, `--ink`, `--muted`, `--line`, `--accent`, `--tint`, `--green`, `--good`. Accent tiles: `.violet`, `.mint`, `.amber`, `.blue`.

The mockup shows pay chips all in the tint colour. Verdict colours are new: optimum uses `--good`/`--green`, target and floor use `.amber`, below floor uses the red-orange of `.bar-bad`, and "not listed" uses `--tint`/`--muted`. Check contrast in both themes.

## Fonts

The mockup names Inter but never loads it. Bundle Inter in the repo; nothing loads from a CDN (see `architecture.md`).
