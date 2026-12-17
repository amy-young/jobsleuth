import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Profile, ProfileAnswer } from "../shared/profile";
import { readProfile } from "../server/profile";
import { placeProfile, tempDir } from "../server/runTestHelpers";
import { SnapshotScreen } from "./App";
import { ProfileView, type View } from "./Profile";
import { type CardKey, DETAIL_SECTIONS, type SectionKey } from "./profileText";
import { fixture, staleAfter } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
let temp: ReturnType<typeof tempDir>;
const read = (name: string) => {
  const folder = join(temp.dir, name);
  mkdirSync(folder);
  placeProfile(name, folder);
  // Windows allows no `<`, `>` or `"` in a file name.
  const document = ({ full: "resume.pdf", hostile: "x' onerror=alert(1) & y.pdf" } as Record<string, string>)[name];
  if (document) {
    mkdirSync(join(folder, "documents"));
    writeFileSync(join(folder, "documents", document), "fictional");
  }
  return readProfile(folder);
};
let full: Profile;
let hostile: Profile;
beforeAll(() => {
  temp = tempDir();
  full = read("full");
  hostile = read("hostile");
});
afterAll(() => temp.remove());

const answer = (profile: Profile | null, unavailable: string | null = null): ProfileAnswer => ({ unavailable, profile });
const render = (loaded: Parameters<typeof ProfileView>[0]["loaded"], view: View = { at: null }) =>
  renderToStaticMarkup(createElement(ProfileView, { loaded, targets: demo.targets, view, onOpen: () => {}, onBack: () => {} }));
const detail = (profile: Profile, at: SectionKey, from: CardKey = at) =>
  render({ answer: answer(profile) }, { at, from });
const text = (html: string) => html.replace(/<[^>]+>/g, "\n").replace(/&#x27;/g, "'").split("\n").map((s) => s.trim()).filter(Boolean);

test("the My profile screen loads the profile", () => {
  const html = renderToStaticMarkup(createElement(SnapshotScreen, { source: "demo", staleAfter, snapshot: demo, screen: "profile" }));
  expect(html).toContain("<h1>My profile</h1>");
  expect(html).toContain('<p role="status">Loading…</p>');
});

test("the cards: two groups, seven cards, each with what it affects and a button that opens it", () => {
  const html = render({ answer: answer(full) });
  expect([...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1])).toEqual(["Job search preferences", "Professional information"]);
  expect([...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1])).toEqual([
    "Pay",
    "Location and work style",
    "Career areas",
    "Search exclusions",
    "Professional profile",
    "Skills",
    "Resume and sources",
  ]);
  expect([...html.matchAll(/data-card="([^"]+)">([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`)).toEqual([
    "pay: View pay ›",
    "location: Review location rules ›",
    "careerAreas: Review career areas ›",
    "exclusions: View exclusions ›",
    "profile: View profile ›",
    "skills: View skills ›",
    "sources: View sources ›",
  ]);
  expect(html).toContain("<b>Affects</b> pay labels, Top matches and scores");
  expect(text(html)).toContain("$105K");
  expect(html).not.toContain('class="warnb"');
});

test("a section opens beside the six sections, the open one marked, with a way back", () => {
  for (const at of DETAIL_SECTIONS) {
    const html = detail(full, at);
    expect(html).toStartWith('<div class="profile"><button type="button" class="go">‹ Back to my profile</button>');
    expect(html.match(/<button[^>]*class="tab"[^>]*>/g)).toHaveLength(6);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toContain('<h2 id="profile-section" tabindex="-1">');
  }
});

test("each section shows the files' own words", () => {
  expect(text(detail(full, "pay"))).toEqual(expect.arrayContaining(["Minimum", "$85K", "Target", "$105K", "Ideal", "$125K"]));
  const location = detail(full, "location");
  expect(location).toContain('<li><span>Fully remote, anywhere in the country (fits)</span><span class="pill good">Fits</span></li>');
  expect(location).toContain('<li><span>Hybrid in Fernhill, up to 2 office days a week (depends on pay)</span><span class="pill plain">Depends</span></li>');
  expect(location).toContain('<li><span>Relocation (ruled out)</span><span class="pill warn">Ruled out</span></li>');
  expect(location).toContain("<li><span>Hybrid in Ashgrove is borderline for me</span></li>");
  // Its intro sentence is a muted note above the list, with no chip; bold is bold, its words unchanged.
  expect(location).toContain('<p class="m sectionnote">Where Find jobs looks and how Score jobs judges a commute (fits).</p><ul class="ls">');
  expect(location).toContain('<li><span><strong>Fully remote</strong>, other time zones - acceptable</span><span class="pill good">Fits</span></li>');
  expect(detail(full, "careerAreas")).toContain('<ol class="areas"><li>Data journalism</li><li>Museum education</li><li>Grant writing</li></ol><p class="m">Find jobs searches all of them unless you pick one.</p>');
  const exclusions = text(detail(full, "exclusions"));
  expect(exclusions.slice(exclusions.indexOf("Companies to skip"))).toEqual([
    "Companies to skip",
    "Leave these out of search results and never rank them, whatever the role. One company per line, starting with `- `. Empty to start with.",
    "Quillmoor Staffing: staffing agency",
    "Brightwater Recruiting",
    "Roles and pay to avoid",
    "Leave out jobs like these, whatever the company. One rule per line, starting with `- `. Empty to start with.",
    "Commission-only roles",
  ]);
  const profile = detail(full, "profile");
  expect(profile).toContain('<h3 class="m">.claude/skills/job-application-assistant/03-writing-style.md</h3>');
  expect(profile).toContain('<details class="part"><summary><b>Headlines</b><span>Used for applications only</span></summary>');
  expect(profile).toContain('<summary><b>Identity</b><span>Used for scores and applications</span></summary><div class="parttext"><p>- <strong>Robin Vale</strong>, Fernhill\n- English, native</p></div>');
  // A part's `###` lines are headings under the file's h3; the lines between them stay as typed.
  expect(profile).toContain('<div class="parttext"><h4>Data</h4><p>- SQL, Python, spreadsheets</p><h4>Writing</h4><p>- Explainers, grant proposals</p></div>');
  expect(profile).not.toContain("<details class=\"part\" open");
  expect(detail(full, "sources")).toMatch(/<ul class="ls"><li><span>resume\.pdf<\/span><span class="m">changed [A-Z][a-z]{2} \d{1,2}, \d{4}<\/span><\/li><\/ul>/);
});

test("Skills opens the profile with its Skills part open", () => {
  const html = detail(full, "profile", "skills");
  expect(html.match(/<details class="part" open="">/g)).toHaveLength(1);
  expect(html).toContain('<details class="part" open=""><summary><b>Skills</b>');
});

test("a blank folder says what's missing and what still holds template text, and still shows its lines", () => {
  const blank = read("blank");
  const cards = render({ answer: answer(blank) });
  expect(cards).toContain('<p class="warnb">pay_targets.json isn&#x27;t in your job-search folder.</p>');
  expect(cards.match(/Still holds setup&#x27;s template text/g)!.length).toBeGreaterThanOrEqual(4);
  expect(detail(blank, "location")).toContain('<li><span>[YOUR_CITY] and surrounding areas</span></li>');
  // AI Job Search's instruction sentences are notes, not entries.
  expect(detail(blank, "exclusions").match(/None listed/g)).toHaveLength(2);
  expect(detail(blank, "exclusions").match(/class="m sectionnote"/g)).toHaveLength(2);
});

test("one card's problem shows on that card only", () => {
  const broken: Profile = { ...full, skip: { ...full.skip, problem: "noSection", lines: [] } };
  const html = render({ answer: answer(broken) });
  expect(html.match(/class="warnb"/g)).toHaveLength(1);
  expect(html).toContain("has no Companies to skip section (or has it more than once).");
  expect(text(html)).toContain("$105K");
});

test("without JOB_SEARCH_DIR it says what to do, as other screens do; a failed fetch is an alert", () => {
  expect(render({ answer: answer(null, "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.") })).toBe("<p>Set JOB_SEARCH_DIR to your AI Job Search folder to use this.</p>");
  expect(render({ problem: "JobSleuth isn't answering." })).toBe('<p role="alert">Could not load your profile: JobSleuth isn&#x27;t answering.</p>');
});

test("the hostile folder's markup shows as text in every card and section", () => {
  const pages = [render({ answer: answer(hostile) }), ...DETAIL_SECTIONS.map((at) => detail(hostile, at))].join("");
  for (const tag of ["<img", "<script", "<a href", "<b>bold", "<iframe"]) expect(pages).not.toContain(tag);
  expect(pages).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(pages).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(pages).toContain("Skills &lt;b&gt;bold&lt;/b&gt;");
  // Bold is built as an element around the text, and an unmatched `**` stays as typed.
  expect(pages).toContain("<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong> and ** unmatched");
  expect(pages).toContain("x&#x27; onerror=alert(1) &amp; y.pdf");
  expect(pages).toContain("pay_targets.json doesn&#x27;t hold whole-thousand floor");
});
