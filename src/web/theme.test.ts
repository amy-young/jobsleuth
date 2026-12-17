import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Frame } from "./Frame";
import { applyTheme, effectiveDark, nextOverride, systemPrefersDark } from "./theme";

const css = readFileSync(join(import.meta.dir, "jobsleuth.css"), "utf8");
const readme = readFileSync(join(import.meta.dir, "../../design-reference/README.md"), "utf8");

function tokens(selector: string): Record<string, string> {
  const block = css.match(new RegExp(`(?:^|\\n)${selector}\\{([^}]*)\\}`))?.[1];
  if (!block) throw new Error(`no ${selector} block in jobsleuth.css`);
  return Object.fromEntries([...block.matchAll(/--([\w-]+):([^;]+)/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
const THEMES = { light: tokens(":root"), dark: tokens("html\\.dark") };

// Every text colour on every background the app uses: [text, background, where].
const PAIRS: [string, string, string][] = [
  ["ink", "bg", "unchecked postings notice heading on Job matches, match list, problem screen, search, Work style and sort labels, run summary inline code and code blocks"],
  ["muted", "bg", "unchecked postings notice on Job matches, no-matches notice under the controls, Work style counts and note, research gaps notice"],
  ["ink", "panel", "brand name, header screen name and its summary's new-today count, match card title and company, details dialog text, the details' initial and reviewed fit, search and sort field text, application company and role, research cards and benefits table, overview tile numbers, bar labels and scores, ask panel text, run panel and run history text, unchecked postings notice heading in the run panel, match card score hint, Show buttons"],
  ["muted", "panel", "header summary line, why a run button in the header is off, focus box hint, theme toggle, nav items, location line, application reviewed fit and dates, the details' fit note, follow-up details, research age, benefit basis, overview tile labels and captions, run time, run history times, unchecked postings notice in the run panel, search and sort field borders (3:1 needed), search box hint, match card reason line"],
  ["accent", "tint", "Demo data pill; Rank; Target, Floor and Total comp pay chips; active nav item; application stage chip; run status pill and Activity's Waiting for you and Running chips; Not researched pill; overview violet tile; Strong match and Good match fit labels"],
  ["green", "good", "Up to date pill, score chip, Optimum pay chip, fits-your-location-rules location chip, overview mint tile, Activity's Finished, Draft ready and Saved chips"],
  ["amber", "warn", "snapshot age pill; Below floor and Total comp, below floor pay chips; Follow-up due chip; research Stale and Unreadable pills; overview amber tile; run panel Refused pill; Activity's Failed, Interrupted and incomplete Draft ready chips"],
  ["blue", "check", "location flag chip, overview blue tile"],
  ["muted", "tint", "Not scored and Location not checked chips"],
  ["muted", "plain", "No pay listed chip; a run button that is off; Possible match and Stretch fit labels; Activity's Stopped and Nothing saved chips"],
  ["accent", "panel", "posting link in the details dialog, research source and benefit links, overview Open Reports link, run summary links, Top match tag"],
  ["accent", "bg", "Clear search button in the applications no-match notice, overview View all link"],
  ["muted", "bg", "overview subtitle, why a run button above a snapshot problem is off"],
  ["panel", "accent", "Find jobs and its Start, Apply, Stop and Close; the chip of the report shown; Show buttons pressed"],
];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

test("both themes define the same tokens, each a 6-digit hex", () => {
  expect(Object.keys(THEMES.dark).sort()).toEqual(Object.keys(THEMES.light).sort());
  for (const value of [...Object.values(THEMES.light), ...Object.values(THEMES.dark)]) expect(value).toMatch(/^#[0-9a-f]{6}$/i);
});

test("every text and background pair used reaches 4.5:1 in both themes", () => {
  for (const [theme, t] of Object.entries(THEMES)) {
    for (const [text, bg, where] of PAIRS) {
      const ratio = contrast(t[text]!, t[bg]!);
      expect({ theme, text, bg, where, passes: ratio >= 4.5 }).toEqual({ theme, text, bg, where, passes: true });
    }
  }
});

test("the contrast check fails a pair that is too faint", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#acafbb", "#ffffff")).toBeLessThan(4.5);
});

test("a location flag chip uses the blue check pair, never a pay tone", () => {
  expect(css).toContain(".flag.check{background:var(--check);color:var(--blue)}");
  expect(css).not.toMatch(/\.flag\.(warn|plain)/);
});

test("a fit label and the Top match tag use tested pairs, never a warning colour, and the reason line clamps to two lines", () => {
  expect(css).toContain(".fitlabel{white-space:nowrap;padding:4px 8px;border-radius:6px;font-size:13px;font-weight:650;background:var(--tint);color:var(--accent)}");
  expect(css).toContain(".fitlabel.plain{background:var(--plain);color:var(--muted)}");
  expect(css).toMatch(/\.toptag\{[^}]*border:1px solid var\(--accent\);background:var\(--panel\);color:var\(--accent\)\}/);
  expect(css).toMatch(/\.job \.reason\{[^}]*-webkit-line-clamp:2;line-clamp:2;overflow:hidden;color:var\(--muted\)/);
  expect(css).toMatch(/\.scorehint\{[^}]*background:var\(--panel\);color:var\(--ink\)/);
  const fitRules = [...css.matchAll(/\n(\.fitlabel[^{]*|\.toptag[^{]*)\{([^}]*)\}/g)].map((m) => m[2]!);
  expect(fitRules.length).toBe(4);
  for (const rule of fitRules) expect(rule).not.toMatch(/--warn|--amber|red|#/);
});

test("the Show buttons use tested pairs: --ink on --panel, and --panel on --accent pressed, with the count in the button's colour", () => {
  expect(css).toContain(".show button{padding:5px 10px;border-radius:7px;border:1px solid var(--line);background:var(--panel);color:var(--ink);");
  expect(css).toContain(".show button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--panel)}");
  expect(css).toContain(".controls .show .count{color:inherit;");
});

test("a search box hint is --muted at full opacity, the tested pair on --panel", () => {
  expect(css).toContain(".controls input[type=search]::placeholder{color:var(--muted);opacity:1}");
});

test("the score's hint shows on hover of the score and on keyboard focus of the card, in a row of its own that covers no card text", () => {
  expect(css).toContain(".score:hover~.scorehint,.job:focus-visible .scorehint{display:block}");
  expect(css).toMatch(/\.scorehint\{display:none;order:1;flex-basis:100%;/);
  expect(css).not.toMatch(/\.scorehint\{[^}]*position:absolute/);
});

test("the Top match tag's hint opens over the card on hover of the tag and keyboard focus, taking no room and no clicks", () => {
  expect(css).toContain(".toptag:hover .tophint,.job:focus-visible .tophint{display:block}");
  expect(css).toMatch(/\.tophint\{display:none;position:absolute;[^}]*pointer-events:none;[^}]*background:var\(--panel\);color:var\(--ink\)/);
  expect(css).toContain(".cardtop{position:relative;");
});

test("each overview accent tile uses a tested token pair, never a raw colour", () => {
  for (const [tile, bg, text] of [["violet", "tint", "accent"], ["mint", "good", "green"], ["amber", "warn", "amber"], ["blue", "check", "blue"]]) {
    expect(css).toContain(`\n.${tile}{background:var(--${bg});color:var(--${text})}`);
    expect(PAIRS.some(([t, b, where]) => t === text && b === bg && where.includes(`overview ${tile} tile`))).toBe(true);
  }
});

test("a flagged job's name in Check them now's ending keeps its bullet beside its first line when it wraps at 390 px", () => {
  // The name is an inline-block button, which would line up by its last line; the PR records a browser check.
  expect(css).toMatch(/\.unchecked ul\.checked \.clear\{[^}]*vertical-align:top/);
});

test("at 390 px the overview's tiles sit two to a row and each bar's label sits above its bar", () => {
  // bun test has no layout engine, so this reads the rules that make it true; the PR records a browser check.
  const medium = css.match(/@media\(max-width:800px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(medium).toContain(".metrics{grid-template-columns:repeat(2,minmax(0,1fr))}");
  const narrow = css.match(/@media\(max-width:620px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(narrow).toContain(".barrow{grid-template-columns:1fr 30px}");
  expect(narrow).toContain(".barlabel{grid-column:1/-1}");
  expect(css).toContain(".metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))");
});

test("the overview's Top fit scores bars fill with --accent on --tint", () => {
  expect(css).toMatch(/\n\.track\{[^}]*background:var\(--tint\)/);
  expect(css).toMatch(/\n\.track i\{[^}]*background:var\(--accent\)/);
});

test("under 800 px the nav wraps so every screen shows, each item on one line", () => {
  // bun test has no layout engine, so this reads the rules that make it true; the PR records a browser check.
  const medium = css.match(/@media\(max-width:800px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(medium).toMatch(/\nnav\{[^}]*flex-wrap:wrap/);
  expect(medium).not.toMatch(/\nnav\{[^}]*overflow/);
  expect(medium).toContain("nav button{white-space:nowrap");
});

test("at 390 px the cards stack in one column, nothing in them can widen the page, and the rank never breaks", () => {
  // bun test has no layout engine, so this reads the rules that make it true; the PR records a browser check.
  const narrow = css.match(/@media\(max-width:620px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(narrow).toContain(".grid{grid-template-columns:1fr}");
  expect(css).toContain(".grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))");
  expect(css).toMatch(/\.cardtop\{[^}]*flex-wrap:wrap/);
  for (const chip of ["score", "fitlabel", "toptag"]) expect(css).toMatch(new RegExp(`\\n\\.${chip}\\{white-space:nowrap`));
  expect(css).toMatch(/\.rank\{[^}]*flex:none/);
  expect(css).toMatch(/\.place\{[^}]*flex-wrap:wrap/);
  expect(css).not.toMatch(/\.flag[^{]*\{[^}]*nowrap/);
  expect(css).toMatch(/#view\{[^}]*overflow-wrap:anywhere/);
});

test("at 390 px the details dialog fits the screen, scrolls inside itself and never sideways", () => {
  // As above: the rules that make it true; the PR records a browser check.
  expect(css).toMatch(/\ndialog\{[^}]*width:min\(705px,94vw\)[^}]*max-height:85vh[^}]*overflow-y:auto;overflow-wrap:anywhere/);
  const narrow = css.match(/@media\(max-width:620px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(narrow).toContain("dialog{padding:20px}");
});

test("at 390 px the controls wrap, the search and focus boxes take the full width, and the fields can shrink", () => {
  // bun test has no layout engine, so this reads the rules that make it true; the PR records a browser check.
  const narrow = css.match(/@media\(max-width:620px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(narrow).toContain(".controls .search{flex-basis:100%}");
  expect(narrow).toContain(".runbar .focus{flex-basis:100%}");
  expect(css).toMatch(/\.controls\{[^}]*flex-wrap:wrap/);
  expect(css).toMatch(/\.runhead,\.runbar\{[^}]*flex-wrap:wrap/);
  expect(css).toMatch(/\.controls input\[type=search\]\{[^}]*min-width:0/);
  expect(css).toMatch(/\.runbar \.focus input\{[^}]*min-width:0/);
});

test("at 390 px a run's long heading wraps inside its row, in the run panel and in Runs", () => {
  // As above: the rules that make it true; the PR records a browser check.
  expect(css).toMatch(/\.runslot\{[^}]*overflow-wrap:anywhere/);
  expect(css).toMatch(/\.pastruns\{[^}]*overflow-wrap:anywhere/);
  expect(css).toContain(".runhead h2,.pastrun .runhead h3{min-width:0}");
});

test("at 390 px the header wraps: the name and summary first, then the pill and run buttons on a row of their own, and the focus box fits", () => {
  // bun test has no layout engine, so this reads the rules that make it true; the PR records a browser check.
  const narrow = css.match(/@media\(max-width:620px\)\{([\s\S]*?)\n\}/)?.[1];
  expect(css).toMatch(/\nheader\{[^}]*flex-wrap:wrap/);
  expect(css).toMatch(/\.headactions\{[^}]*flex-wrap:wrap/);
  expect(css).toMatch(/\.runbuttons\{[^}]*flex-wrap:wrap/);
  expect(narrow).toContain(".headactions{flex-basis:100%;margin-left:0}");
  expect(narrow).toContain(".focusbox{left:0;right:auto}");
  expect(css).toMatch(/\.focusbox\{[^}]*width:min\(340px,calc\(100vw - 32px\)\)/);
  expect(css).toMatch(/\.focusbox \.focus input\{[^}]*min-width:0/);
  expect(css).not.toMatch(/\.statuspill\{[^}]*nowrap/);
});

test("the header's pill takes its colours from its tone's tested pair, and Rank is the Deny button's pair", () => {
  for (const [tone, bg, text, where] of [["good", "good", "green", "Up to date pill"], ["warn", "warn", "amber", "snapshot age pill"], ["demo", "tint", "accent", "Demo data pill"]]) {
    expect(css).toContain(`\n.statuspill.${tone}{background:var(--${bg});color:var(--${text})}`);
    expect(PAIRS.some(([t, b, w]) => t === text && b === bg && w.includes(where!))).toBe(true);
  }
  expect(css).toContain(".deny,.secondary{");
  expect(css).toContain(".deny:disabled,.secondary:disabled{background:var(--plain);color:var(--muted)");
});

test("at 390 px the benefits table scrolls inside its box, and its cells are not squeezed to wrap anywhere", () => {
  // bun test has no layout engine, so this reads the rules that make it true; the PR records a browser check.
  expect(css).toMatch(/\.tablewrap\{[^}]*overflow(-x)?:auto/);
  expect(css).toMatch(/\.tablewrap th,\.tablewrap td\{[^}]*min-width:[^;}]+;[^}]*overflow-wrap:normal/);
});

test("design-reference/README.md lists every token's light and dark value", () => {
  const lines = readme.split("\n");
  for (const name of Object.keys(THEMES.light)) {
    const { light, dark } = { light: THEMES.light[name]!, dark: THEMES.dark[name]! };
    const listed = lines.some((l) => l.includes(`--${name}`) && l.includes(light) && l.includes(dark));
    expect({ name, light, dark, listed }).toEqual({ name, light, dark, listed: true });
  }
});

test("the system setting picks the theme and the toggle overrides it", () => {
  expect(effectiveDark(null, true)).toBe(true);
  expect(effectiveDark(null, false)).toBe(false);
  expect(effectiveDark(false, true)).toBe(false);
  expect(effectiveDark(true, false)).toBe(true);
});

test("the toggle flips what shows, a second press flips it back, and its choice outlasts a system change", () => {
  const first = nextOverride(null, false);
  expect(effectiveDark(first, false)).toBe(true);
  expect(effectiveDark(first, true)).toBe(true);
  const second = nextOverride(first, false);
  expect(effectiveDark(second, false)).toBe(false);
  expect(effectiveDark(nextOverride(null, true), true)).toBe(false);
});

// bun test has no DOM: these stand in for the two browser globals the theme reads and writes.
const globals = globalThis as { matchMedia?: unknown; document?: unknown };
afterEach(() => {
  delete globals.matchMedia;
  delete globals.document;
});
const systemIs = (dark: boolean) => {
  globals.matchMedia = (query: string) => ({ matches: dark && query === "(prefers-color-scheme: dark)" });
};

test("the system setting is read from prefers-color-scheme, and is light without a browser", () => {
  expect(systemPrefersDark()).toBe(false);
  systemIs(true);
  expect(systemPrefersDark()).toBe(true);
  systemIs(false);
  expect(systemPrefersDark()).toBe(false);
});

test("a dark system shows the toggle pressed", () => {
  systemIs(true);
  expect(renderToStaticMarkup(createElement(Frame, { children: null }))).toContain('aria-pressed="true"');
});

test("the theme is applied as the class the stylesheet switches on: html.dark", () => {
  const calls: [string, boolean][] = [];
  globals.document = { documentElement: { classList: { toggle: (name: string, on: boolean) => calls.push([name, on]) } } };
  applyTheme(true);
  applyTheme(false);
  expect(calls).toEqual([["dark", true], ["dark", false]]);
  expect(css).toContain("html.dark{");
});

test("Activity's chips take their colours from the tested pairs", () => {
  for (const [tone, bg, text] of [["good", "good", "green"], ["warn", "warn", "amber"], ["plain", "plain", "muted"]]) {
    expect(css).toContain(`\n.pill.${tone}{background:var(--${bg});color:var(--${text})}`);
  }
});

test("only the run panel's report and steps list scroll up and down inside themselves; nothing in Activity does", () => {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1]!.trim().split(","), body: m[2]! }));
  const vertical = (body: string) => /max-height|overflow(-y)?:(auto|scroll)/.test(body);
  const scrolling = rules.filter(({ body }) => vertical(body)).flatMap(({ selectors }) => selectors);
  expect(scrolling.filter((selector) => /\.summary|\.refusals/.test(selector)).sort()).toEqual([".runpanel .refusals", ".runpanel .summary"]);
  expect(scrolling.filter((selector) => /\.history|\.runday|\.pastrun|\.rowdetails|\.technical/.test(selector))).toEqual([]);
  // A report's table scrolls sideways only.
  expect(css).toMatch(/\n\.summary \.tablewrap\{[^}]*overflow-x:auto;overflow-y:hidden/);
});

/** The declarations of a rule, by its selector exactly as written in jobsleuth.css. */
function rule(selector: string): Record<string, string> {
  const at = css.indexOf(`\n${selector}{`);
  if (at < 0) throw new Error(`no ${selector} rule in jobsleuth.css`);
  const block = css.slice(at + selector.length + 2, css.indexOf("}", at));
  return Object.fromEntries(block.split(";").filter(Boolean).map((d) => [d.slice(0, d.indexOf(":")), d.slice(d.indexOf(":") + 1)]));
}

test("an open Activity row's turned chevron stays inside its button, so the focus ring is a plain rectangle", () => {
  const chev = rule(".rowtoggle .chev");
  // A square box turns into itself; its glyph's own overflow is clipped to it.
  expect(chev.width).toBe(chev.height!);
  expect(chev.overflow).toBe("hidden");
});

test("a row's Check them now and Score jobs sit at the height of See the N jobs and Review draft: no paragraph margin from .box p", () => {
  expect(rule(".box p").margin).toBe("5px 0");
  expect(rule(".rowcheck>.checknow").margin).toBe("0");
});
