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

### Final colours

The colours the app uses, light and dark. The app's tokens live in `src/web/jobsleuth.css`; a test keeps this table in step, and every text and background pair the app uses is checked against 4.5:1 in both themes.

| Token | Light | Dark | Note |
|---|---|---|---|
| `--bg` | `#f7f8fb` | `#141722` | as reference |
| `--panel` | `#ffffff` | `#1d2130` | as reference (`white` written as hex) |
| `--ink` | `#1c2030` | `#eef0fa` | as reference |
| `--muted` | `#626b7d` | `#b0b6c8` | as reference |
| `--line` | `#e1e4eb` | `#35394a` | as reference (borders, not text) |
| `--accent` | `#6553c7` | `#b9adff` | as reference |
| `--tint` | `#efedfc` | `#312e48` | as reference |
| `--green` | `#27705a` | `#91dec4` | as reference |
| `--good` | `#e2f3ec` | `#223d36` | as reference |
| `.mark` | `#745ed5`, bars `#ffffff` | `#745ed5`, bars `#ffffff` | as reference (decorative, not text) |

The reference's `header b` separator (`#acafbb`) fails 4.5:1 on the panel; the app does not use it.

## Fonts

Inter 4.1, the upright variable font, is bundled at `src/web/fonts/InterVariable.woff2` with its licence (SIL OFL 1.1) and loaded with `@font-face` from the app itself. Nothing loads from a CDN (see `architecture.md`).
