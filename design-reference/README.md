# Design reference

`jobsleuth.css` holds the styles from the original JobSleuth mockup. It is the source of truth for colours, type, spacing and the light and dark themes. It contains no data.

## Layout

- **Sidebar** (`aside`, 214 px, fixed; stacks on top under the small-screen breakpoint): brand mark and "JobSleuth" name, the screen nav (`nav`, active item marked), and a footer with the theme toggle. In the app the nav is `nav aria-label="Screens"` with a button per screen ("Job matches", "Applications", "Research", "Reports"); a button sets the hash route (`#jobs`, `#applications`, `#research`, `#reports`), and the current one carries `aria-current="page"`, styled as the reference's `.active`. Under 800 px the nav is one row that scrolls sideways.
- **Main** (`main`): a header with the current screen name and the snapshot date (`header`, `time`), then the screen.
- **Match list**: a `.grid` of cards (3 columns, 2 and then 1 on smaller screens). A search or the "Location OK only" toggle that leaves nothing says so in the wording from `noMatchesText` in `src/web/filterAndSortJobs.ts` (for example "No matches for “…”." or "No matches with Location OK only.") with a "Clear filters" button, the same `.notice .clear` as the applications screen's Clear search. One button turns off the search and the toggle together, since either can empty the list; it keeps the sort and puts focus back in the search box. It shows only when the search or the toggle is on: a snapshot with no jobs says "No matches in this snapshot." with no button.
- **Match card** (`.job`, a button): a top row (`.cardtop`) with the company and the fit score (`.score`, for example "79 fit"), then the title (`h3`), the location with a pin icon (`.place`), and a bottom row (`.bottom`) with the pay range in bold and "Details". In the app the card is a button inside each list item that opens the job's details: it shows the rank, the company, the score chip, the title (`.title`, a span, since a button holds no heading), the location line (`.place`: pin icon, the location, and a location chip, `.flag`), a fit bar and the pay range as a pay chip.
- **Chips** (`.paychip`, `.flag`, `.pill`): small rounded labels on the tint colour.
- **Fit bars** (`.track` with an inner `i` sized to the score).
- **Details** open in a `dialog` (see "Details dialog").
- **Applications screen**: four sections, each under an `h2`. First the roles closing soon (`section.closing`, headed "Closing within 30 days" with the window from the snapshot's `thresholds.closingWindowDays`, "Closing within 1 day" for a 1-day window): one panel card (`.closing-item` in `ul.closings`) per `closingSoon` item whose days left fall within the window, fewest days first and then earliest deadline, with the company, the title (`.title`), the deadline and the snapshot's own days left ("4 days left", "1 day left", "Closes today"), where it comes from ("Your application · " and its stage, "Ranked match, not applied", or "Application not in this snapshot" for a tracker item whose application is missing), and the posting link worded as in the details dialog. Nothing in the window says "Nothing closes within 30 days of the snapshot's date." This wording comes from `src/web/closingWindow.ts`. Then "All applications": the match list's `.controls` row (a search box over company and role, and a sort: "Most recent", "Deadline soonest" or "Tracker fit"), then one panel card (`.app` in `ul.apps`) per application, most recent first by default, with the company, the role (`.title`), a stage chip (`.pill`, the bucket, followed by the tracker's status when it says more, for example "Active · applied"), the tracker's fit as plain muted text (`.trackerfit`, "Tracker fit 82", so it never reads like a match card's "84 fit" chip), and the dates: "Applied" (or "Drafted" for a draft) and "Deadline" when there is one. No applications says "No applications in this snapshot." The wording comes from `src/web/applicationText.ts`, and the sorts and search from `src/web/filterAndSortApplications.ts`. A search that leaves nothing says "No applications for “…”." with a "Clear search" button (`.notice .clear`, underlined `--accent` text on `--bg`) that empties the search, keeps the sort and puts focus back in the search box. Both list screens render this notice from `src/web/NoMatchNotice.tsx`. Then "Drafts" (`section.drafts`): one `.app.draft` card per entry of `drafts[]` in snapshot order, not filtered by the search, with the application's company and role (joined on `applicationId`; when none matches, "Application not in this snapshot" as the title and the `applicationId` as muted text, `.appid`), its age ("Drafted 7 days ago"), and, when the snapshot marks it `stale`, an amber pill (`.pill.stale`, the warn pair) worded with the snapshot's threshold, "Stale · 7 days or more". No drafts says "No drafts in this snapshot." This wording comes from `src/web/applicationText.ts`. Last, "Follow-ups" (`section.followups`): one `.app.followup` card per entry of `followups[]`, not filtered by the search, due ones first, then the longest quiet, then snapshot order (`src/web/followups.ts`). Each has the "Follow-up due" chip (`.pill.duepill`, the amber warn pair) when the snapshot says it is due, the company and role of the application its `applicationId` names (or "Application not in this snapshot" as the title and the `applicationId` as muted text, `.appid`), then the days quiet ("Quiet 23 days"), the follow-ups sent ("1 follow-up sent") and the action. No follow-ups says "No follow-ups in this snapshot." This wording comes from `src/web/applicationText.ts`. Every card that names an application (closing soon, drafts, follow-ups) joins on `applicationId` through `findApplication` in `src/web/findApplication.ts`: when two applications share an id, the first in the snapshot is named. A missing application is always worded "Application not in this snapshot", `APPLICATION_MISSING` in `src/web/applicationText.ts`.
- **Research screen** (`#research`): no search or sort. First, when the snapshot has `researchAlerts`, a "Research gaps" `.notice` with one line per alert: the company, the reason ("Research is stale", "Research has no date" or "Not researched"), its age ("50 days old") when given, and its open applications by role (or "Application not in this snapshot" with the id). Then "Companies": one collapsible card (`details.research`, its `summary` the company with a `.pills` row) per `research[]` entry, with "Fetched" and the date and age, then each source's name (`h3`), notes and URLs, then the network note. The snapshot's `stale` and `unreadable` verdicts show as "Stale" and "Unreadable" pills (`.pill.stale`, `.pill.unreadable`, the amber warn pair). Each `missing` alert gets a card too, with a "Not researched" pill (`.pill`) and its open applications. Last, "Benefits" (`src/web/BenefitsComparison.tsx`, which takes the whole research list and compares the entries with benefits, so another screen can show the same comparison): a `table` inside `.tablewrap` (focusable, so a keyboard can scroll it) with one row per benefit item (PTO, Health, Retirement, Parental leave, Equity, Other) and one column per company; each cell is the value, or "Not found" when empty, with its basis under it (`.bsrc`: Posting, Company page, Third party or Unknown), a link when the item has a URL. Under the table, `.benefitrows` has one `details` per company with the date checked, the region, the notes and the questions to ask the recruiter (`h4`). The table's cells keep a minimum width, so at 390 px the table scrolls inside `.tablewrap` and the page does not. Every URL is a link only when `safeLink` accepts it (`ExternalLink` in `src/web/chips.tsx`); any other shows as text marked "not a web address". The wording comes from `src/web/researchText.ts`.
- **Reports screen** (`#reports`): no sort. A question box ("Ask a question", the same `.controls .search` as the other screens), then one `.chip` button per built-in report in `.suggestions` (the reference's `.pills button`): "Benefits comparison", "Pay ranking against my targets" and "Upcoming deadlines". Their names and keywords live in `REPORTS` in `src/web/reportText.ts`. The report shown is the first with one of its keywords as a word of the box's text, ignoring case and allowing a plural ending (so "comp" does not match "companies"); a chip puts its report's name in the box, and the chip of the report shown carries `aria-pressed="true"` (`--panel` on `--accent`, the other chips the plain `.chip` tint pair). Benefits comparison is the research screen's `BenefitsComparison`; Upcoming deadlines is the applications screen's closing-soon section (`ClosingSoon`), with its window and wording; Pay ranking (`section.payranking`) shows the targets in muted text ("Your targets: floor $160K, target $200K, optimum $240K", from the snapshot's `targets`), then the jobs as `.app` cards in `ol.ranking`, in the match list's Pay sort order (top of the posted pay first, ties in fit order, no pay last), each with its company, title, pay chip (the exporter's verdict as given) and fit score. When the box is empty or names no report, a `.notice` says so ("Ask a question or choose a report." or "No report matches “…”.") and lists every report with its keywords (`NoReportMatched`). The box's text is kept like the other screens' searches, across screens and in sessionStorage.

## Details dialog

Clicking a match card, or pressing Enter or Space on it, opens one modal `dialog` (`#detail` inside it) for that job. From top to bottom:

1. **Close button** (`#close`, a `×` labelled "Close"), floated right, inside a `<form method="dialog">`. It and Escape close the dialog the same way, and focus goes back to the card that opened it.
2. **Company and title** as the `h2`: "Company — Title".
3. **Score chip and fit verdict**: the same score chip as the card ("84 fit" or "Not scored"), then the fit verdict as given (`job.verdict`, for example "Strong Fit"), when there is one.
4. **Pay** (`h4` "Pay"): the same pay chip as the card (the range or single figure and the verdict in words, or "No pay listed"), then one line each, when they apply: "Total compensation, not base pay" when `pay.totalComp`, "Basis: …" when `pay.basis` has text, and "The low end is below your floor of $…" when `pay.minBelowFloor`, with the floor from the snapshot's targets. The wording comes from `src/web/pay.ts`.
5. **Location** (`h4` "Location"): the place line with the pin icon, the location chip (`.flag`), and for a flagged location its reason; a flag with no reason shows the category in words instead. The wording comes from `src/web/location.ts`.
6. **Language flag**, when there is one: its note, or "Language flagged" when it has none. The wording comes from `src/web/language.ts`.
7. **Strengths and gaps**: two `.sg` blocks, each an `h4` ("Strengths", "Gaps") and a `ul` with one item per entry, or "None listed" when the list is empty.
8. **Posting link**: "View posting", an `<a>` that opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), only when `safeLink` in `src/web/safeLink.ts` accepts the URL (http or https). Any other URL shows as plain text and is never a link; a job with no URL says "No posting link". The markup is `PostingLink` in `src/web/chips.tsx`, which the closing-soon section shares.

Every snapshot string in the dialog is text, never markup. The styles are the reference's `dialog`, `dialog::backdrop`, `#close`, `#detail h2`, `.sg h4` and `.sg ul` rules, with these departures: the dialog scrolls inside itself when long (`overflow-y:auto`), long snapshot strings wrap rather than scroll it sideways (`overflow-wrap:anywhere`), its padding drops to 20 px at 620 px and below so it fits a 390 px screen, and the section headings (`h4`), the score and verdict line (`.fit`) and the posting line get spacing of their own. The posting link is `--accent` on `--panel`.

## Colours

Theme tokens are the custom properties on `:root` (light) and `html.dark` (dark): `--bg`, `--panel`, `--ink`, `--muted`, `--line`, `--accent`, `--tint`, `--green`, `--good`. Accent tiles: `.violet`, `.mint`, `.amber`, `.blue`.

The mockup shows pay chips all in the tint colour. Verdict colours are new and stay in the brand palette, where purple is the primary colour and amber is only an accent: optimum uses `--good`/`--green`, target, floor and total comp keep the default purple chip (`--tint`/`--accent`), below floor and total comp below floor use a new amber pair (`--warn`/`--amber`), and "No pay listed" uses a new neutral grey background (`--plain`/`--muted`), so it does not read like a target. The amber pair is used only by those pay chips, on the applications screen by the stale draft pill and the "Follow-up due" chip, and on the research screen by the "Stale" and "Unreadable" pills; the grey tone only by the No pay listed chip. The location chip uses `--good`/`--green` when the location passes, a blue check pair (`--check`/`--blue`) when it is flagged, whatever the flag's category, and `--tint`/`--muted` when it was not checked. A flag means "check this", not "fails". The table under "Chip colours" lists the final values.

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
| `--amber` | `#7a5a12` | `#f2c97d` | new: below-floor pay chip, stale draft pill, Follow-up due chip and research Stale and Unreadable pills text only (the reference's `.amber` tile text `#916e26` darkened to pass 4.5:1) |
| `--warn` | `#fbefd6` | `#3d3220` | new: below-floor pay chip, stale draft pill, Follow-up due chip and research Stale and Unreadable pills background only (light is the reference's `.amber` tile) |
| `--plain` | `#eceef2` | `#2a2e3c` | new: No pay listed chip background only |
| `--blue` | `#3a5ba8` | `#aecbff` | new: location flag chip text (the reference's `.blue` tile text `#526fb1` darkened to pass 4.5:1) |
| `--check` | `#e5edff` | `#23304a` | new: location flag chip background (the reference's `.blue` tile) |
| `.mark` | `#745ed5`, bars `#ffffff` | `#745ed5`, bars `#ffffff` | as reference (decorative, not text) |

### Chip colours

The pay words come from `src/web/pay.ts` and the location words from `src/web/location.ts`; no verdict or category code is shown. The score chip is listed too, since it sits on the same card.

| Chip | Label | Background / text | Light | Dark |
|---|---|---|---|---|
| pay `optimum` | Optimum | `--good` / `--green` | `#e2f3ec` / `#27705a` | `#223d36` / `#91dec4` |
| pay `target` | Target | `--tint` / `--accent` | `#efedfc` / `#6553c7` | `#312e48` / `#b9adff` |
| pay `floor` | Floor | `--tint` / `--accent` | `#efedfc` / `#6553c7` | `#312e48` / `#b9adff` |
| pay `total_comp` | Total comp | `--tint` / `--accent` | `#efedfc` / `#6553c7` | `#312e48` / `#b9adff` |
| pay `below_floor` | Below floor | `--warn` / `--amber` | `#fbefd6` / `#7a5a12` | `#3d3220` / `#f2c97d` |
| pay `total_comp_below_floor` | Total comp, below floor | `--warn` / `--amber` | `#fbefd6` / `#7a5a12` | `#3d3220` / `#f2c97d` |
| follow-up due | Follow-up due | `--warn` / `--amber` | `#fbefd6` / `#7a5a12` | `#3d3220` / `#f2c97d` |
| research stale, unreadable | Stale, Unreadable | `--warn` / `--amber` | `#fbefd6` / `#7a5a12` | `#3d3220` / `#f2c97d` |
| no pay | No pay listed | `--plain` / `--muted` | `#eceef2` / `#626b7d` | `#2a2e3c` / `#b0b6c8` |
| score | 84 fit | `--good` / `--green` | `#e2f3ec` / `#27705a` | `#223d36` / `#91dec4` |
| no score | Not scored | `--tint` / `--muted` | `#efedfc` / `#626b7d` | `#312e48` / `#b0b6c8` |
| location `PASS` | Location OK | `--good` / `--green` | `#e2f3ec` / `#27705a` | `#223d36` / `#91dec4` |
| location `FLAG` | the category in words, for example Office days unstated | `--check` / `--blue` | `#e5edff` / `#3a5ba8` | `#23304a` / `#aecbff` |
| location not checked | Location not checked | `--tint` / `--muted` | `#efedfc` / `#626b7d` | `#312e48` / `#b0b6c8` |

The fit bar fills with `--accent` on `--tint`. The active nav item and the application stage chip are `--accent` on `--tint`; the other nav items, the tracker fit, the application dates, the follow-up details, the research age and the benefit basis (`.bsrc`) are `--muted` on `--panel`. The "Not researched" pill is `--accent` on `--tint`, and research source and benefit links are `--accent` on `--panel`. The location line and its pin are `--muted` on `--panel`. The reports chip of the report shown is `--panel` on `--accent`; the pay ranking's targets line is `--muted` on `--bg`.

The reference's `header b` separator (`#acafbb`) fails 4.5:1 on the panel; the app does not use it.

## Fonts

Inter 4.1, the upright variable font, is bundled at `src/web/fonts/InterVariable.woff2` with its licence (SIL OFL 1.1) and loaded with `@font-face` from the app itself. Nothing loads from a CDN (see `architecture.md`).
