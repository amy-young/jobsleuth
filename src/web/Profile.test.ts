import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PayBehind, Profile, ProfileAnswer } from "../shared/profile";

import { readProfile } from "../server/profile";
import { placeProfile, tempDir } from "../server/runTestHelpers";
import { SnapshotScreen } from "./App";
import type { ChangeSet, Run } from "../shared/run";
import { type ChangeBoxes, type ChangeControls, type ListControls, payDraft, ProfileView, type SaveMessage, saveProfile, type View } from "./Profile";
import { type CardKey, DETAIL_SECTIONS, ENTRY_ADDED, PAY_SAVED, type SectionKey } from "./profileText";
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
let blank: Profile;
beforeAll(() => {
  temp = tempDir();
  full = read("full");
  hostile = read("hostile");
  blank = read("blank");
});
afterAll(() => temp.remove());

const answer = (profile: Profile | null, unavailable: string | null = null, payBehind: PayBehind | null = null): ProfileAnswer => ({ unavailable, profile, payBehind });
const controls = (message: SaveMessage = null) => ({ message, onSave: async () => true, onEdit: () => {}, onNotNow: async () => null });
const NO_CHANGE: ChangeControls = { run: null, off: null, onAsk: async () => null, onAnswer: async () => null };
const render = (loaded: Parameters<typeof ProfileView>[0]["loaded"], view: View = { at: null }, message: SaveMessage = null, lists: ListControls = { skip: controls(), rolesAndPay: controls() }, boxes: Partial<ChangeBoxes> = {}) =>
  renderToStaticMarkup(
    createElement(ProfileView, { loaded, targets: demo.targets, view, onOpen: () => {}, onBack: () => {}, pay: controls(message), lists, changes: { location: NO_CHANGE, careerAreas: NO_CHANGE, profile: NO_CHANGE, pay: NO_CHANGE, ...boxes } }),
  );
const detail = (profile: Profile, at: SectionKey, from: CardKey = at, message: SaveMessage = null) =>
  render({ answer: answer(profile) }, { at, from }, message);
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
    "Remove",
    "Brightwater Recruiting",
    "Remove",
    "Add",
    "Roles and pay to avoid",
    "Leave out jobs like these, whatever the company. One rule per line, starting with `- `. Empty to start with.",
    "Commission-only roles",
    "Remove",
    "Add",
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

test("Pay is a form: three labelled fields holding the file's figures, and Save pay, off until one changes", () => {
  const html = detail(full, "pay");
  expect(html).toContain('<form class="payform"><p class="m">Base salary, a year</p>');
  for (const [key, label, value, hint] of [
    ["floor", "Minimum", "85", "The least you&#x27;d accept"],
    ["target", "Target", "105", "What you&#x27;re aiming for"],
    ["optimum", "Ideal", "125", "The top of your range"],
  ]) {
    expect(html).toContain(
      `<label>${label}<span class="money"><span aria-hidden="true">$</span><input id="pay-${key}" inputMode="numeric" autoComplete="off" aria-describedby="pay-${key}-hint" value="${value}"/><span aria-hidden="true">K</span></span><small id="pay-${key}-hint">${hint}</small></label>`,
    );
  }
  expect(html).toContain('<div class="row"><button type="submit" class="primary" disabled="">Save pay</button><span role="status"></span></div></form>');
});

test("what a save says is in the status line, in its tone", () => {
  expect(detail(full, "pay", "pay", { tone: "saved", text: PAY_SAVED })).toContain(`<span role="status" class="saved">${PAY_SAVED}</span>`);
  expect(detail(full, "pay", "pay", { tone: "err", text: "Use whole thousands, such as 90." })).toContain('<span role="status" class="err">Use whole thousands, such as 90.</span>');
});

test("a file changed under the page: the fields show its figures now, Save pay is off, and the refusal asks to type the change again", () => {
  const typed = { floor: "95", target: "105", optimum: "125", version: full.pay.version };
  // A refused value, with the file as it was, stays as typed.
  expect(payDraft(typed, full.pay)).toBe(typed);
  const changed = { ...full.pay, floor: 78, target: 100, optimum: 120, version: "another" };
  expect(payDraft(typed, changed)).toEqual({ floor: "78", target: "100", optimum: "120", version: "another" });
  const stale = "pay_targets.json changed since you opened this page. Type your change again and press Save pay if you still want it.";
  const html = detail({ ...full, pay: changed }, "pay", "pay", { tone: "err", text: stale });
  expect(html).toContain('id="pay-floor" inputMode="numeric" autoComplete="off" aria-describedby="pay-floor-hint" value="78"');
  expect(html).toContain(`<button type="submit" class="primary" disabled="">Save pay</button><span role="status" class="err">${stale}</span>`);
});

test("saving sends the form's body to its path, and gives back the profile the server read, saved or not", async () => {
  const sent: RequestInit[] = [];
  const answering = (status: number, body: unknown) => (async (_url: string, init: RequestInit) => (sent.push(init), Response.json(body, { status }))) as unknown as typeof fetch;
  const body = { floor: "90", target: "110", optimum: "130", version: full.pay.version! };
  const savePay = (sent: typeof body, fetchFn: typeof fetch) => saveProfile("pay", sent, fetchFn);
  expect(await savePay(body, answering(200, { unavailable: null, profile: full, saved: true, problem: null }))).toEqual({ saved: true, problem: null, answer: { unavailable: null, profile: full, payBehind: null } });
  expect(sent[0]).toMatchObject({ method: "PUT", body: JSON.stringify(body) });
  expect(await savePay(body, answering(409, { unavailable: null, profile: full, saved: false, problem: "It changed." }))).toEqual({ saved: false, problem: "It changed.", answer: { unavailable: null, profile: full, payBehind: null } });
  expect(await savePay(body, answering(400, { problem: "No folder." }))).toEqual({ saved: false, problem: "No folder.", answer: null });
  const down = (async () => {
    throw new Error("down");
  }) as unknown as typeof fetch;
  expect((await savePay(body, down)).problem).toContain("JobSleuth isn't answering");
  const urls: string[] = [];
  const avoid = { list: "skip" as const, version: "v", remove: 0 };
  const at = (async (url: string) => (urls.push(url), Response.json({ unavailable: null, profile: full, saved: true, problem: null }))) as unknown as typeof fetch;
  expect((await saveProfile("avoid", avoid, at)).saved).toBe(true);
  expect(urls).toEqual(["/api/profile/avoid"]);
});

test("Search exclusions: each entry has a Remove named by its text, the instruction sentence none, and each list an Add field and status line", () => {
  const html = detail(full, "exclusions");
  expect(html.match(/>Remove<\/button>/g)).toHaveLength(3);
  expect(html).toContain('<li><span>Quillmoor Staffing: staffing agency</span><button type="button" class="remove" aria-label="Remove Quillmoor Staffing: staffing agency">Remove</button></li>');
  expect(html).toContain('<li><span>Commission-only roles</span><button type="button" class="remove" aria-label="Remove Commission-only roles">Remove</button></li>');
  expect(html).toContain('<p class="m sectionnote">Leave these out of search results and never rank them, whatever the role. One company per line, starting with `- `. Empty to start with.</p><ul class="ls">');
  for (const [list, heading, placeholder] of [
    ["skip", "Companies to skip", "Company name, and why if you like"],
    ["rolesAndPay", "Roles and pay to avoid", "For example: commission-only roles"],
  ]) {
    expect(html).toContain(
      `<form class="add"><input id="add-${list}" aria-label="Add to ${heading}" maxLength="200" autoComplete="off" placeholder="${placeholder}" value=""/><button type="submit" class="secondary">Add</button></form><div class="row"><span role="status"></span></div>`,
    );
  }
  const said = render({ answer: answer(full) }, { at: "exclusions", from: "exclusions" }, null, { skip: controls({ tone: "saved", text: ENTRY_ADDED }), rolesAndPay: controls({ tone: "err", text: "An entry can't start with #." }) });
  expect(said).toContain(`<span role="status" class="saved">${ENTRY_ADDED}</span>`);
  expect(said).toContain('<span role="status" class="err">An entry can&#x27;t start with #.</span>');
  // A list with only the instruction sentence: an Add field, nothing to remove.
  const blankLists = detail(blank, "exclusions");
  expect(blankLists).not.toContain(">Remove<");
  expect(blankLists.match(/<form class="add">/g)).toHaveLength(2);
});

test("a list that isn't there, or is there twice, says why and has no Add or Remove", () => {
  const broken: Profile = { ...full, skip: { ...full.skip, problem: "noSection", lines: [], notes: [], version: null } };
  const html = detail(broken, "exclusions");
  expect(html).toContain("has no Companies to skip section (or has it more than once).");
  expect(html).not.toContain('id="add-skip"');
  expect(html).toContain('id="add-rolesAndPay"');
  expect(html.match(/>Remove<\/button>/g)).toHaveLength(1);
});

test("Skills opens the profile with its Skills part open", () => {
  const html = detail(full, "profile", "skills");
  expect(html.match(/<details class="part" open="">/g)).toHaveLength(1);
  expect(html).toContain('<details class="part" open=""><summary><b>Skills</b>');
});

test("a blank folder says what's missing and what still holds template text, and still shows its lines", () => {
  const cards = render({ answer: answer(blank) });
  expect(cards).toContain('<p class="warnb">pay_targets.json isn&#x27;t in your job-search folder.</p>');
  // No file, no form: JobSleuth never creates one.
  expect(detail(blank, "pay")).not.toContain("<form");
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
  // Pay that isn't pay gets no form; the avoid lists' Remove names its entry as text.
  expect(pages).not.toContain('<form class="payform"');
  expect(pages).toContain('aria-label="Remove &lt;script&gt;alert(1)&lt;/script&gt;"');
  expect(pages).toContain('aria-label="Remove &lt;a href=&quot;javascript:alert(1)&quot;&gt;click&lt;/a&gt;"');
  // A card's preview shows a line's bold as bold, around the markup as text.
  expect(render({ answer: answer(hostile) })).toContain("<p class=\"l2\"><strong>&lt;img src=x onerror=alert(1)&gt;</strong> (fits)</p>");
});

/** A My profile change run for Location, ended, with this change set. */
const changeRun = (change: Partial<ChangeSet>, status: Run["status"] = "finished"): ChangeControls["run"] => ({
  id: "c1", type: "change", focus: "location", drafting: null, status, startedAt: "2026-12-17T10:00:00.000Z", endedAt: null, step: null, asks: [], refused: [], question: null,
  summary: null, problem: null, refresh: null, documents: null, suggestions: [], changes: null, waited: { ms: 0, since: null },
  change: { section: "location", request: "Up to 3 office days.", missing: [], edits: [], outcome: "waiting", problem: null, ...change },
});
const location = (run: ChangeControls["run"], profile = full) =>
  render({ answer: answer(profile) }, { at: "location", from: "location" }, null, undefined, { location: { ...NO_CHANGE, run } });
/** A held edit whose old and new strings are its whole lines. */
const held = (place: ChangeSet["edits"][number]["place"], file: string, old: string, next: string) => ({ place, file, old, new: next, version: "v", lines: { old, new: next } });
const EDITS: ChangeSet["edits"] = [
  held("locationFilter", ".claude/skills/job-scraper/search-queries.md", "- Remote or hybrid, at most 2 office days", "- Remote or hybrid, at most 3 office days"),
  held("locationRules", ".claude/skills/job-application-assistant/04-job-evaluation.md", "- Remote, within a day's travel", "- Remote, at most 3 office days"),
  held("candidateLocation", "CLAUDE.md", "- **Work arrangement:** at most 2 office days", "- **Work arrangement:** at most 3 office days"),
];

test("Location and work style has a request box under its rules, with a status line", () => {
  const html = location(null);
  expect(html).toContain('<label for="change-location">Change a rule or add an exception</label>');
  expect(html).toContain("Say it in your own words. You see the exact change before anything is saved.");
  expect(html).toContain('<textarea id="change-location" rows="2" maxLength="1000" aria-describedby="change-location-hint"');
  expect(html).toContain(">Ask Claude</button>");
  expect(html).toContain('<p role="status" id="change-status-location" tabindex="-1" class="changestatus ">');
  expect(html.indexOf("change-location")).toBeGreaterThan(html.indexOf('class="ls"'));
  // While a run can't start, the button is off and says why.
  expect(render({ answer: answer(full) }, { at: "location", from: "location" }, null, undefined, { location: { ...NO_CHANGE, off: "Score jobs is running." } })).toContain('<span id="change-location-off" class="m">Score jobs is running.</span>');
});

test("once Claude has finished, the review card shows the request, the whole lines of every place now and as they would become, and the three choices", () => {
  const fragment = held("candidateLocation", "CLAUDE.md", "5 office days a week", "4 or more office days a week");
  const html = location(changeRun({ edits: [...EDITS, { ...fragment, lines: { old: "- 5 office days a week, at any pay", new: "- 4 or more office days a week, at any pay" } }] }));
  expect(html).not.toContain("<textarea");
  // The heading takes focus when the review appears; it is the review's label.
  expect(html).toContain('<div class="rev" role="group" aria-labelledby="change-review-location"><h3 id="change-review-location" tabindex="-1">Review the change</h3><h4>You asked</h4><p class="said">Up to 3 office days.</p>');
  expect(text(html)).toEqual(expect.arrayContaining(["Search rules (Location Filter)", "Scoring rules (location rules)", "Your main profile file (CLAUDE.md, Candidate Profile)", "Now", "Would become"]));
  // Whole lines, the changed words marked.
  expect(html).toContain('<p class="was">- Remote or hybrid, at most <del>2</del> office days</p>');
  expect(html).toContain('<p class="now">- Remote or hybrid, at most <ins>3</ins> office days</p>');
  expect(html).toContain('<p class="was">- <del>5</del> office days a week, at any pay</p>');
  expect(html).toContain('<p class="now">- <ins>4 or more</ins> office days a week, at any pay</p>');
  expect(html).toContain('<p class="m">Changes 4 places: search rules, scoring rules and your main profile file. Everything else stays the same.</p>');
  expect(text(html)).toEqual(expect.arrayContaining(["Approve", "Change my request", "Decline", "Claude&#x27;s suggested change is ready to review.".replace("&#x27;", "'")]));
});

test("the review card says which of the section's places weren't found, by file, in place of everything else staying the same", () => {
  const html = location(changeRun({ edits: EDITS.slice(0, 1), missing: [{ place: "candidateLocation", file: "CLAUDE.md" }] }));
  expect(html).toContain('<p class="m">Changes 1 place: search rules.</p><p class="m">CLAUDE.md: no location lines found in Candidate Profile, so it won&#x27;t change.</p>');
  expect(html).not.toContain("Everything else stays the same");
});

test("what became of the latest change run shows in the status line", () => {
  expect(location(changeRun({ outcome: "suggesting" }, "running"))).toContain("Claude is working out the exact change. Nothing is saved yet.");
  expect(location(changeRun({ outcome: "saved" }))).toContain('<p role="status" id="change-status-location" tabindex="-1" class="changestatus saved">Approved and saved. Find jobs and Score jobs follow the new rule from now on.</p>');
  expect(location(changeRun({ outcome: "stale", problem: "CLAUDE.md changed since Claude suggested this. Nothing was saved. Ask Claude again." }))).toContain("CLAUDE.md changed since Claude suggested this.");
  expect(location(changeRun({ outcome: "declined" }))).toContain("Declined. Nothing was changed.");
});

test("markup in the request and in Claude's change shows as text", () => {
  const html = location(changeRun({ request: "<img src=x onerror=alert(1)>", edits: [{ ...EDITS[0]!, lines: { old: "<script>alert(1)</script>", new: "<b>bold</b>‮" } }] }), hostile);
  expect(html).not.toContain("<img src=x");
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("<b>bold");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  // The changed words are marked inside the text; without the marks, it is the text as given.
  const text = html.replaceAll(/<\/?(?:del|ins)>/g, "");
  expect(text).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(text).toContain("&lt;b&gt;bold&lt;/b&gt;\\u{202e}");
});

test("Career areas and Professional profile each have their own request box, after what they show, with their own words", () => {
  const areas = detail(full, "careerAreas");
  expect(areas).toContain('<label for="change-careerAreas">Add, change or reorder career areas</label>');
  expect(areas).toContain('placeholder="For example: Add customer success roles at AI companies."');
  expect(areas).toContain('<p role="status" id="change-status-careerAreas" tabindex="-1" class="changestatus ">');
  expect(areas.indexOf("change-careerAreas")).toBeGreaterThan(areas.indexOf("Find jobs searches all of them unless you pick one."));
  const profile = detail(full, "profile");
  expect(profile).toContain('<label for="change-profile">Change something in your profile</label>');
  expect(profile).toContain('placeholder="For example: Add the product management certificate I finished this month."');
  expect(profile.indexOf("change-profile")).toBeGreaterThan(profile.lastIndexOf('class="partfile"'));
  // Each section shows its own box's run, and only that.
  const run = (section: "careerAreas" | "profile", edits: ChangeSet["edits"]) => ({ ...changeRun({ section, edits })!, focus: section });
  const waiting = render({ answer: answer(full) }, { at: "profile", from: "profile" }, null, undefined, { careerAreas: { ...NO_CHANGE, run: run("careerAreas", []) } });
  expect(waiting).toContain('<textarea id="change-profile"');
  expect(waiting).not.toContain("Review the change");
});

test("a Career areas or Professional profile change waiting for review names each place, and shows markup as text", () => {
  const areas = held("careerAreas", ".claude/skills/job-scraper/search-queries.md", "### Priority 3: <img src=x onerror=alert(1)>", "### Priority 3: <b>Grant</b> writing");
  const profile = [
    held("candidateProfile", ".claude/skills/job-application-assistant/01-candidate-profile.md", "- <script>alert(1)</script>", "- Led a team of four"),
    held("writingStyle", ".claude/skills/job-application-assistant/03-writing-style.md", "- Warm but direct", "- Warm but direct, and brief"),
  ];
  const review = (section: "careerAreas" | "profile", edits: ChangeSet["edits"]) =>
    render({ answer: answer(hostile) }, { at: section, from: section }, null, undefined, {
      [section]: { ...NO_CHANGE, run: { ...changeRun({ section, request: "<img src=x onerror=alert(2)>", edits })!, focus: section } },
    });
  const areasHtml = review("careerAreas", [areas]);
  expect(areasHtml).toContain('<div class="rev" role="group" aria-labelledby="change-review-careerAreas"><h3 id="change-review-careerAreas" tabindex="-1">Review the change</h3>');
  expect(text(areasHtml)).toEqual(expect.arrayContaining(["Search rules (career areas)", "Approve", "Change my request", "Decline"]));
  expect(areasHtml).toContain('<p class="m">Changes 1 place: search rules. Everything else stays the same.</p>');
  const profileHtml = review("profile", profile);
  expect(text(profileHtml)).toEqual(expect.arrayContaining(["Your profile (01-candidate-profile.md)", "Your profile (03-writing-style.md)"]));
  expect(profileHtml).toContain('<p class="m">Changes 2 places: your profile. Everything else stays the same.</p>');
  for (const html of [areasHtml, profileHtml]) {
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Grant");
    expect(html).toContain("&lt;img src=x onerror=alert(2)&gt;");
  }
  expect(areasHtml.replaceAll(/<\/?(?:del|ins)>/g, "")).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(profileHtml.replaceAll(/<\/?(?:del|ins)>/g, "")).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
});

const BEHIND: PayBehind = {
  figures: [
    { key: "floor", was: 85, now: 90 },
    { key: "optimum", was: 125, now: 140 },
  ],
  lines: [
    { place: "payCandidate", file: "CLAUDE.md", line: 11, text: "- **Salary:** $85K minimum, $125K+ ideal" },
    { place: "payEvaluation", file: ".claude/skills/job-application-assistant/04-job-evaluation.md", line: 7, text: "- Below $85K base: <img src=x onerror=alert(1)>" },
    { place: "payEvaluation", file: ".claude/skills/job-application-assistant/04-job-evaluation.md", line: 9, text: "- $125K+ is ideal" },
  ],
  // Before changeRun's start, so a run shown is one for this save.
  savedAt: "2026-12-17T09:00:00.000Z",
  quiet: false,
};
const pay = (behind: PayBehind | null, box: ChangeControls = NO_CHANGE) =>
  render({ answer: answer(full, null, behind) }, { at: "pay", from: "pay" }, null, undefined, { pay: box });

test("after a pay save that leaves old pay in the rules, Pay offers to update them: each figure, each line as text, Update with Claude and Not now", () => {
  const html = pay(BEHIND);
  expect(html).toContain('<div class="rev" role="group" aria-labelledby="pay-behind"><h3 id="pay-behind" tabindex="-1">Your rules still use your old pay</h3>');
  expect(html.indexOf("pay-behind")).toBeGreaterThan(html.indexOf("</form>"));
  expect(text(html)).toEqual(expect.arrayContaining(["Minimum: $85K, now $90K", "Ideal: $125K, now $140K", "Your main profile file (CLAUDE.md, Candidate Profile)", "- $125K+ is ideal", "Update with Claude", "Not now"]));
  // Each place once, its lines under it, bold as bold.
  expect(text(html).filter((line) => line === "Scoring rules (04-job-evaluation.md)")).toHaveLength(1);
  expect(html).toContain('<p class="was">- <strong>Salary:</strong> $85K minimum, $125K+ ideal</p>');
  expect(html).not.toContain("<img src=x");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  // While a run can't start, Update with Claude is off and says why.
  const off = pay(BEHIND, { ...NO_CHANGE, off: "Score jobs is running." });
  expect(off).toContain('<button type="button" class="primary" disabled="" aria-describedby="pay-behind-off">Update with Claude</button>');
  expect(off).toContain('<span id="pay-behind-off" class="m">Score jobs is running.</span>');
});

test("after Not now, Pay says quietly that the rules still use the old pay; with none left, nothing", () => {
  const quiet = pay({ ...BEHIND, quiet: true });
  expect(quiet).toContain('<p class="m" id="pay-behind-quiet" tabindex="-1">Your rules still use your old pay.</p>');
  expect(quiet).toContain(">Update with Claude</button>");
  expect(quiet).not.toContain("Your rules still use your old pay</h3>");
  for (const html of [pay(null), detail(full, "pay")]) {
    expect(html).not.toContain("old pay");
    expect(html).not.toContain("Update with Claude");
  }
});

test("Pay's change, while Claude works and once it is ready: the status, then the review with Approve and Not now", () => {
  const request = "My minimum pay is now $90K, not $85K.";
  const edit = held("payEvaluation", ".claude/skills/job-application-assistant/04-job-evaluation.md", "- Below $85K base: fail", "- Below $90K base: fail");
  const run = (status: Run["status"], outcome: ChangeSet["outcome"]) => ({ ...changeRun({ section: "pay", request, edits: [edit], outcome }, status)!, focus: "pay" });
  const going = pay(BEHIND, { ...NO_CHANGE, run: run("running", "suggesting") });
  expect(going).not.toContain("pay-behind");
  expect(going).toContain('id="change-status-pay" tabindex="-1" class="changestatus ">Claude is working out the exact change. Nothing is saved yet.</p>');
  const waiting = pay(BEHIND, { ...NO_CHANGE, run: run("finished", "waiting") });
  expect(waiting).toContain('<div class="rev" role="group" aria-labelledby="change-review-pay"><h3 id="change-review-pay" tabindex="-1">Review the change</h3><h4>You asked</h4><p class="said">My minimum pay is now $90K, not $85K.</p>');
  expect(waiting).toContain('<p class="was">- Below $<del>85K</del> base: fail</p>');
  expect(text(waiting)).toEqual(expect.arrayContaining(["Scoring rules (04-job-evaluation.md)", "Approve", "Not now"]));
  expect(text(waiting)).not.toContain("Change my request");
  expect(waiting).not.toContain('id="pay-behind"');
});

test("a Pay run from before the latest pay save says nothing under the offer that save left", () => {
  const approved = { ...changeRun({ section: "pay", request: "x", outcome: "saved" })!, focus: "pay" };
  const html = pay({ ...BEHIND, savedAt: "2026-12-17T11:00:00.000Z" }, { ...NO_CHANGE, run: approved });
  expect(html).toContain('id="pay-behind"');
  expect(html).not.toContain("Approved and saved");
  expect(pay({ ...BEHIND, quiet: true, savedAt: "2026-12-17T11:00:00.000Z" }, { ...NO_CHANGE, run: approved })).not.toContain("Approved and saved");
  // With nothing left, that run's status still says what became of it.
  expect(pay(null, { ...NO_CHANGE, run: approved })).toContain("Approved and saved");
});
